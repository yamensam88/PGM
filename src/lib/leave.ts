/**
 * leave.ts — Source unique du solde de conges payes.
 *
 * PROBLEME CORRIGE. L'ancien calcul etait :
 *
 *     solde = base + (mois ecoules depuis la date de reference x 2,08) - jours pris
 *
 * sans periode de reference, sans plafond, sans regle de report et sans arrondi.
 * Les soldes observes montaient a 50,87 j, 41,87 j, 36,87 j — la ou le droit annuel est
 * de 25 jours ouvres — et s'affichaient en centiemes de jour (8,62 j, 0,02 j).
 *
 * Trois consequences concretes pour un transporteur :
 *   - la provision pour conges payes au bilan est fausse ;
 *   - un solde de tout compte calcule sur cette base est faux ;
 *   - le salarie voit un droit qui n'existe pas, ce qui se termine aux prud'hommes.
 *
 * Ce module applique une periode de reference (1er juin - 31 mai par defaut, parametrable),
 * une acquisition mensuelle plafonnee, une regle de report explicite et un arrondi a la
 * demi-journee. Il expose le detail du calcul, pas seulement le resultat.
 *
 * Un independant n'acquiert pas de conges payes : son solde est nul par construction.
 */

import type { HrSettings } from "@/lib/hr-settings";
import { DEFAULT_HR_SETTINGS } from "@/lib/hr-settings";
import { accruesPaidLeave } from "@/lib/worker";
import { getFrenchHolidays } from "@/lib/calendar";

export type LeaveBreakdown = {
  /** Solde utilisable aujourd'hui, arrondi a la demi-journee. */
  balance: number;
  /** Droits acquis sur la periode de reference en cours. */
  accruedCurrent: number;
  /** Droits reportes de la periode precedente, apres application du plafond. */
  carriedOver: number;
  /** Jours perdus faute de report autorise ou par depassement du plafond. */
  lost: number;
  /** Jours pris sur la periode en cours. */
  taken: number;
  /** Bornes de la periode de reference en cours. */
  periodStart: Date;
  periodEnd: Date;
  /** Unite : jours ouvres ou ouvrables. */
  unit: "ouvres" | "ouvrables";
  /** Raison d'un solde nul, quand elle existe. */
  note: string | null;
};

/** Debut de la periode de reference contenant la date donnee. */
export function leavePeriodStart(on: Date, s: HrSettings): Date {
  const y = on.getUTCFullYear();
  const candidate = new Date(Date.UTC(y, s.leavePeriodStartMonth - 1, s.leavePeriodStartDay));
  return on >= candidate ? candidate : new Date(Date.UTC(y - 1, s.leavePeriodStartMonth - 1, s.leavePeriodStartDay));
}

/** Fin de la periode de reference : la veille du debut suivant. */
export function leavePeriodEnd(start: Date): Date {
  const end = new Date(start);
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  end.setUTCDate(end.getUTCDate() - 1);
  return end;
}

/**
 * Filtre Prisma des conges a charger pour calculer un solde : ceux de TOUTE la
 * periode de reference, jamais ceux de la periode affichee a l'ecran.
 *
 * Constate le 25/12/2026 : la page RH passait au calcul les evenements filtres
 * par le selecteur de dates. En vue << Aujourd'hui >>, un conge pris la semaine
 * d'avant n'etait pas deduit, et le solde changeait quand on changeait de vue.
 */
export function leaveEventsFilter(s: HrSettings, on: Date = new Date()) {
  const debut = leavePeriodStart(on, s);
  const fin = leavePeriodEnd(debut);
  return {
    event_type: "vacation",
    start_date: { lte: fin },
    OR: [{ end_date: { gte: debut } }, { end_date: null, start_date: { gte: debut } }],
  };
}

/** Arrondi a la demi-journee : un droit a conges ne se compte pas en centiemes. */
export function roundHalfDay(n: number): number {
  return Math.round(n * 2) / 2;
}

function toDate(v: any): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Jours de la semaine qui consomment un conge (0 = dimanche).
 * En jours ouvrables, la loi compte du lundi au samedi quel que soit le planning.
 * En jours ouvres, ce sont les jours habituellement travailles dans l'entreprise.
 */
export function joursDecomptes(s: HrSettings): number[] {
  if (s.leaveUnit === "ouvrables") return [1, 2, 3, 4, 5, 6];
  return s.leaveWorkingDays?.length ? s.leaveWorkingDays : [1, 2, 3, 4, 5];
}

/**
 * Nombre de jours de conges pris entre deux dates (bornes incluses).
 *
 * L'ancien calcul comptait tous les jours du calendrier, dimanches et jours de
 * repos compris, alors que l'acquisition se fait en jours ouvres : un droit gagne
 * sur 5 jours par semaine etait consomme sur 7. Un meme jour couvert par deux
 * lignes n'est compte qu'une fois.
 */
function daysTaken(events: any[], from: Date, to: Date, settings: HrSettings): number {
  const semaine = new Set(joursDecomptes(settings));
  const pris = new Set<string>();
  for (const e of events) {
    if (e.event_type !== "vacation") continue;
    const s = toDate(e.start_date);
    if (!s) continue;
    const en = toDate(e.end_date) || s;
    const fin = en > to ? to : en;
    const jour = new Date(s < from ? from : s);
    jour.setUTCHours(0, 0, 0, 0);
    for (; jour <= fin; jour.setUTCDate(jour.getUTCDate() + 1)) {
      const iso = jour.toISOString().slice(0, 10);
      if (!semaine.has(jour.getUTCDay())) continue;
      if (getFrenchHolidays(jour.getUTCFullYear()).has(iso)) continue;
      pris.add(iso);
    }
  }
  return pris.size;
}

/** Mois entiers ecoules entre deux dates (acquisition mensuelle). */
function monthsBetween(from: Date, to: Date): number {
  if (to <= from) return 0;
  return Math.max(0, (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24 * 30.436875));
}

/**
 * Calcul detaille du solde de conges.
 * @param driver   fiche salarie (hr_events inclus)
 * @param settings parametres sociaux de l'organisation
 * @param on       date d'evaluation (aujourd'hui par defaut)
 */
export function computeLeaveBalance(
  driver: any,
  settings: HrSettings = DEFAULT_HR_SETTINGS,
  on: Date = new Date()
): LeaveBreakdown {
  const periodStart = leavePeriodStart(on, settings);
  const periodEnd = leavePeriodEnd(periodStart);
  const events = driver?.hr_events || [];

  const empty: LeaveBreakdown = {
    balance: 0,
    accruedCurrent: 0,
    carriedOver: 0,
    lost: 0,
    taken: 0,
    periodStart,
    periodEnd,
    unit: settings.leaveUnit,
    note: null,
  };

  if (!accruesPaidLeave(driver)) {
    return { ...empty, note: "Prestataire indépendant : pas d'acquisition de congés payés." };
  }

  const hire = toDate(driver?.hire_date);
  const refDate = toDate(driver?.paid_leave_reference_date);

  // Point de depart de l'acquisition sur la periode en cours.
  const accrualStart = [periodStart, hire, refDate]
    .filter((d): d is Date => !!d)
    .reduce((a, b) => (a > b ? a : b), periodStart);

  const months = monthsBetween(accrualStart, on > periodEnd ? periodEnd : on);
  const accruedRaw = months * settings.leaveAccrualPerMonth;
  const accruedCurrent = Math.min(accruedRaw, settings.leaveAnnualCap);

  // Reliquat de la periode precedente : le solde saisi manuellement est interprete
  // comme un report, soumis au plafond et a l'autorisation de report.
  const previousBalance = Math.max(0, Number(driver?.paid_leave_balance || 0));
  let carriedOver = 0;
  let lost = 0;
  if (settings.leaveCarryOverAllowed) {
    carriedOver = Math.min(previousBalance, settings.leaveCarryOverCap);
    lost = previousBalance - carriedOver;
  } else {
    carriedOver = 0;
    lost = previousBalance;
  }

  const taken = daysTaken(events, periodStart, periodEnd, settings);
  const balance = Math.max(0, roundHalfDay(accruedCurrent + carriedOver - taken));

  return {
    balance,
    accruedCurrent: roundHalfDay(accruedCurrent),
    carriedOver: roundHalfDay(carriedOver),
    lost: roundHalfDay(lost),
    taken,
    periodStart,
    periodEnd,
    unit: settings.leaveUnit,
    note:
      accruedRaw > settings.leaveAnnualCap
        ? `Acquisition plafonnée à ${settings.leaveAnnualCap} jours ${settings.leaveUnit} par période.`
        : null,
  };
}

/**
 * Compatibilite : ancienne signature, conservee pour les appelants existants.
 * Preferer computeLeaveBalance(), qui expose le detail du calcul.
 */
export function calculateLeaveBalance(driver: any, settings: HrSettings = DEFAULT_HR_SETTINGS): number {
  return computeLeaveBalance(driver, settings).balance;
}

/**
 * Provision pour conges payes, a transmettre a l'expert-comptable.
 * Base : solde en jours x cout journalier employeur, majore des charges patronales
 * si le taux est fourni.
 */
export function leaveProvision(params: {
  balanceDays: number;
  dailyEmployerCost: number;
  employerChargesRate?: number;
}): number {
  const { balanceDays, dailyEmployerCost } = params;
  const rate = params.employerChargesRate ?? 0;
  return Math.round(balanceDays * dailyEmployerCost * (1 + rate) * 100) / 100;
}
