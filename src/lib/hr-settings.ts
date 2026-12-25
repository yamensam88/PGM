/**
 * hr-settings.ts — Parametres sociaux de l'organisation.
 *
 * Ces valeurs ne peuvent PAS etre codees en dur : elles dependent de la convention
 * collective applicable (pour le transport routier de marchandises, IDCC 0016), de
 * l'horaire de reference contractuel et des accords d'entreprise. Un SaaS qui les
 * fige impose un calcul faux a la majorite de ses clients.
 *
 * Stockage : organization.settings_json.hr — aucune migration necessaire.
 */

export type DeductionMethod = "heures" | "jours_ouvres" | "trentiemes";

export type HrSettings = {
  /** Horaire mensuel de reference (151,67 h pour 35 h hebdomadaires). */
  monthlyReferenceHours: number;
  /** Heures travaillees par jour, pour convertir une journee d'absence en heures. */
  dailyReferenceHours: number;
  /**
   * Methode de calcul de la retenue pour absence.
   *  - "heures"        : salaire / heures de reference x heures d'absence (la plus protectrice)
   *  - "jours_ouvres"  : salaire / jours ouvres du mois x jours d'absence
   *  - "trentiemes"    : salaire / 30 x jours calendaires d'absence
   * La jurisprudence admet ces methodes des lors qu'elles sont strictement
   * proportionnelles ; la retenue ne doit jamais exceder la plus favorable au salarie.
   */
  deductionMethod: DeductionMethod;
  /** Convention collective applicable, affichee a cote de chaque calcul. */
  collectiveAgreement: string;

  /** Conges payes : debut de la periode de reference (1 = janvier). */
  leavePeriodStartMonth: number;
  leavePeriodStartDay: number;
  /** Acquisition mensuelle, en jours ouvres (2,08) ou ouvrables (2,5). */
  leaveAccrualPerMonth: number;
  leaveUnit: "ouvres" | "ouvrables";
  /**
   * Jours habituellement travailles (0 = dimanche, 6 = samedi), pour savoir quels
   * jours d'une absence consomment un conge en jours ouvres. Tout le monde ne
   * travaille pas du lundi au vendredi : en livraison, mardi-samedi est courant.
   */
  leaveWorkingDays: number[];
  /** Plafond annuel d'acquisition. */
  leaveAnnualCap: number;
  /** Les conges de la periode N-1 non pris sont-ils reportables ? */
  leaveCarryOverAllowed: boolean;
  /** Plafond de report, en jours. */
  leaveCarryOverCap: number;

  /**
   * Prime d'assiduite. Desactivee par defaut : une prime supprimee en fonction de
   * l'assiduite sans fondement contractuel ou conventionnel est une sanction
   * pecuniaire, interdite par l'article L1331-2 du Code du travail.
   */
  bonusEnabled: boolean;
  /** Reference du contrat ou de l'accord qui fonde la prime. Obligatoire si activee. */
  bonusLegalBasis: string;
  /**
   * L'arret maladie fait-il perdre la prime ? FAUX par defaut, et a manier avec
   * precaution : viser specifiquement la maladie sans traiter de la meme maniere les
   * autres absences constitue une discrimination fondee sur l'etat de sante
   * (art. L1132-1 du Code du travail).
   */
  bonusLostOnSickLeave: boolean;
  /** L'absence injustifiee fait-elle perdre la prime ? */
  bonusLostOnUnjustifiedAbsence: boolean;
  /** Nombre minimal de jours de presence pour ouvrir le droit. */
  bonusMinPresenceDays: number;
};

export const DEFAULT_HR_SETTINGS: HrSettings = {
  monthlyReferenceHours: 151.67,
  dailyReferenceHours: 7,
  deductionMethod: "heures",
  collectiveAgreement: "",

  leavePeriodStartMonth: 6, // 1er juin — periode de reference legale par defaut
  leavePeriodStartDay: 1,
  leaveAccrualPerMonth: 2.08,
  leaveUnit: "ouvres",
  leaveWorkingDays: [1, 2, 3, 4, 5],
  leaveAnnualCap: 25,
  leaveCarryOverAllowed: true,
  leaveCarryOverCap: 25,

  bonusEnabled: false,
  bonusLegalBasis: "",
  bonusLostOnSickLeave: false,
  bonusLostOnUnjustifiedAbsence: true,
  bonusMinPresenceDays: 10,
};

type OrgLike = { settings_json?: any } | null | undefined;

/** Lit les parametres sociaux d'une organisation, completes par les defauts. */
export function hrSettingsFor(org: OrgLike): HrSettings {
  const raw = org?.settings_json;
  const settings: any = typeof raw === "string" ? safeParse(raw) : raw || {};
  const hr: any = settings?.hr || {};
  return {
    ...DEFAULT_HR_SETTINGS,
    ...Object.fromEntries(Object.entries(hr).filter(([, v]) => v !== null && v !== undefined)),
  } as HrSettings;
}

function safeParse(v: string): any {
  try { return JSON.parse(v); } catch { return {}; }
}

/** Libelle de la methode de retenue, affiche a l'utilisateur. */
export function deductionMethodLabel(m: DeductionMethod): string {
  switch (m) {
    case "heures": return "au prorata des heures de référence";
    case "jours_ouvres": return "au prorata des jours ouvrés du mois";
    case "trentiemes": return "en trentièmes";
  }
}
