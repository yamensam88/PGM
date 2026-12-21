/**
 * payroll.ts — Retenues pour absence et prime d'assiduite.
 *
 * PROBLEME CORRIGE. L'ecran RH affichait une retenue calculee ainsi :
 *
 *     retenue = jours d'absence injustifiee x daily_base_cost
 *
 * Deux erreurs superposees :
 *
 * 1. `daily_base_cost` est le COUT EMPLOYEUR journalier (salaire + charges patronales).
 *    Le retenir au salarie revient a lui faire supporter les cotisations de l'employeur.
 *    La retenue depassait donc systematiquement le montant licite.
 *
 * 2. Aucune base de calcul n'etait affichee. Or une retenue pour absence n'est licite
 *    que si elle est STRICTEMENT PROPORTIONNELLE a la duree d'absence reelle, rapportee
 *    a l'horaire de reference. Des qu'elle excede ce prorata, elle constitue une
 *    SANCTION PECUNIAIRE, interdite par l'article L1331-2 du Code du travail :
 *    nullite de la retenue, remboursement, et 3 750 EUR d'amende (art. L1334-1).
 *    Sans base affichee, ni l'employeur ni le salarie ne peuvent verifier le prorata.
 *
 * Ce module calcule un montant strictement proportionnel, expose la formule employee,
 * et plafonne le resultat au salaire de reference. Il produit une PROPOSITION destinee
 * a etre transmise au gestionnaire de paie : PGM n'etablit pas de bulletin de salaire.
 */

import type { HrSettings } from "@/lib/hr-settings";
import { deductionMethodLabel } from "@/lib/hr-settings";

export type AbsenceDeduction = {
  /** Montant retenu, en euros. 0 si non applicable. */
  amount: number;
  /** Formule litterale, affichable telle quelle a cote du montant. */
  formula: string;
  /** Salaire mensuel de reference utilise. */
  monthlyBase: number;
  /** Nombre de jours d'absence pris en compte. */
  days: number;
  /** Methode appliquee, en clair. */
  method: string;
  /** Raison d'un montant nul, quand il y en a une. */
  blockedReason: string | null;
};

/** Jours ouvres (lundi-vendredi) du mois contenant la date donnee. */
export function workingDaysInMonth(ref: Date): number {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= last; d++) {
    const day = new Date(Date.UTC(y, m, d)).getUTCDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Calcule la retenue pour absence.
 *
 * @param driver          la fiche salarie (monthly_gross_salary attendu : le BRUT)
 * @param absenceDays     jours d'absence sur la periode
 * @param settings        parametres sociaux de l'organisation
 * @param isSalarie       false pour un independant : aucune retenue possible
 * @param referenceDate   mois de reference, pour la methode "jours ouvres"
 */
export function computeAbsenceDeduction(params: {
  /**
   * Salaire mensuel BRUT, et rien d'autre. Nomme ainsi pour qu'on ne puisse pas
   * y glisser le net par megarde : c'est exactement ce qui s'etait produit, la
   * page RH passant monthly_net_salary a un calcul qui annonce du brut.
   */
  monthlyGrossSalary: number | null | undefined;
  absenceDays: number;
  settings: HrSettings;
  isSalarie: boolean;
  referenceDate?: Date;
}): AbsenceDeduction {
  const { absenceDays, settings, isSalarie } = params;
  const monthlyBase = Number(params.monthlyGrossSalary || 0);
  const days = Math.max(0, Number(absenceDays) || 0);
  const ref = params.referenceDate || new Date();

  const base: AbsenceDeduction = {
    amount: 0,
    formula: "",
    monthlyBase,
    days,
    method: deductionMethodLabel(settings.deductionMethod),
    blockedReason: null,
  };

  if (!isSalarie) {
    return {
      ...base,
      blockedReason:
        "Prestataire indépendant : aucune retenue sur salaire possible. Une absence se traite par la facturation, pas par une retenue.",
    };
  }
  if (days <= 0) return base;
  if (monthlyBase <= 0) {
    return {
      ...base,
      blockedReason:
        "Salaire mensuel BRUT non renseigné sur la fiche. Une retenue se calcule sur le brut, jamais sur le net : sans lui, aucun montant ne peut être justifié en paie.",
    };
  }

  let amount = 0;
  let formula = "";

  if (settings.deductionMethod === "heures") {
    const hours = days * settings.dailyReferenceHours;
    const hourly = monthlyBase / settings.monthlyReferenceHours;
    amount = hourly * hours;
    formula =
      `${monthlyBase.toLocaleString("fr-FR")} € ÷ ${settings.monthlyReferenceHours} h ` +
      `× ${round2(hours)} h (${days} j × ${settings.dailyReferenceHours} h)`;
  } else if (settings.deductionMethod === "jours_ouvres") {
    const wd = workingDaysInMonth(ref);
    amount = (monthlyBase / wd) * days;
    formula = `${monthlyBase.toLocaleString("fr-FR")} € ÷ ${wd} jours ouvrés × ${days} j`;
  } else {
    amount = (monthlyBase / 30) * days;
    formula = `${monthlyBase.toLocaleString("fr-FR")} € ÷ 30 × ${days} j`;
  }

  // Garde-fou : une retenue ne peut jamais exceder le salaire du mois. Au-dela, ce
  // n'est plus un prorata mais une sanction pecuniaire.
  const capped = Math.min(amount, monthlyBase);
  const wasCapped = capped < amount - 0.001;

  return {
    ...base,
    amount: round2(capped),
    formula: wasCapped ? `${formula} (plafonné au salaire mensuel)` : formula,
  };
}

export type BonusEvaluation = {
  granted: boolean;
  /** Raison lisible de l'octroi ou du refus. */
  reason: string;
  /** true si le calcul n'a pas pu etre applique faute de fondement juridique declare. */
  unavailable: boolean;
  /** Avertissement de conformite a afficher a l'employeur, le cas echeant. */
  warning: string | null;
};

/**
 * Evalue le droit a la prime d'assiduite.
 *
 * L'ancienne regle etait codee en dur : `sickDays === 0 && aucune sanction && presence >= 10`.
 * Deux problemes :
 *   - aucun fondement contractuel ou conventionnel n'etait exige, alors qu'une prime
 *     supprimee sans fondement est une sanction pecuniaire (art. L1331-2) ;
 *   - la prime etait perdue des le premier jour d'ARRET MALADIE. Viser specifiquement
 *     la maladie, sans traiter de la meme maniere les autres absences, constitue une
 *     discrimination fondee sur l'etat de sante (art. L1132-1), sanctionnee par la
 *     nullite de la mesure.
 *
 * La prime est donc desactivee par defaut et n'est evaluee que si l'employeur a declare
 * le contrat ou l'accord qui la prevoit.
 */
export function evaluateAttendanceBonus(params: {
  settings: HrSettings;
  isSalarie: boolean;
  presenceDays: number;
  sickDays: number;
  unjustifiedAbsenceDays: number;
  sanctions: number;
}): BonusEvaluation {
  const { settings, isSalarie, presenceDays, sickDays, unjustifiedAbsenceDays, sanctions } = params;

  if (!isSalarie) {
    return {
      granted: false,
      reason: "Prestataire indépendant — une prime d'assiduité serait un indice de subordination.",
      unavailable: true,
      warning: null,
    };
  }

  if (!settings.bonusEnabled) {
    return {
      granted: false,
      reason: "Prime d'assiduité non activée pour cette organisation.",
      unavailable: true,
      warning: null,
    };
  }

  if (!settings.bonusLegalBasis.trim()) {
    return {
      granted: false,
      reason: "Aucun contrat ou accord déclaré comme fondement de la prime.",
      unavailable: true,
      warning:
        "Une prime supprimée en fonction de l'assiduité sans fondement contractuel ou conventionnel est une sanction pécuniaire, interdite (art. L1331-2 du Code du travail). Renseignez le contrat ou l'accord applicable dans les paramètres RH.",
    };
  }

  const warning = settings.bonusLostOnSickLeave
    ? "Cette organisation a paramétré la perte de la prime en cas d'arrêt maladie. Viser spécifiquement la maladie sans traiter les autres absences de la même manière constitue une discrimination fondée sur l'état de santé (art. L1132-1). À faire valider par votre conseil."
    : null;

  if (sanctions > 0) {
    return { granted: false, reason: "Sanction disciplinaire sur la période.", unavailable: false, warning };
  }
  if (settings.bonusLostOnUnjustifiedAbsence && unjustifiedAbsenceDays > 0) {
    return {
      granted: false,
      reason: `${unjustifiedAbsenceDays} jour(s) d'absence injustifiée.`,
      unavailable: false,
      warning,
    };
  }
  if (settings.bonusLostOnSickLeave && sickDays > 0) {
    return { granted: false, reason: `${sickDays} jour(s) d'arrêt maladie.`, unavailable: false, warning };
  }
  if (presenceDays < settings.bonusMinPresenceDays) {
    return {
      granted: false,
      reason: `${presenceDays} jour(s) de présence, minimum requis : ${settings.bonusMinPresenceDays}.`,
      unavailable: false,
      warning,
    };
  }

  return { granted: true, reason: `Conditions remplies (${settings.bonusLegalBasis}).`, unavailable: false, warning };
}
