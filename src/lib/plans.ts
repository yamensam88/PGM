/**
 * plans.ts — Acces aux fonctionnalites PGM.
 *
 * Depuis le passage a la tarification au vehicule (cf. lib/pricing.ts), il n'y a
 * plus qu'UNE offre : toutes les fonctions sont incluses, seul le nombre de
 * vehicules fait varier le prix. Ce fichier ne porte donc plus de matrice de
 * fonctionnalites par palier ; il ne porte plus que la logique d'ESSAI.
 *
 * Les valeurs "starter" / "pro" / "business" subsistent uniquement parce
 * qu'elles sont deja stockees en base (organization.subscription_plan) et dans
 * les metadonnees Stripe des abonnements existants. Elles donnent toutes acces
 * a la meme chose. Le prix, lui, ne se lit plus ici : il se calcule a partir de
 * la flotte dans lib/pricing.ts.
 */

export type Plan = "starter" | "pro" | "business";

export type Feature =
  | "dashboard" // Tableau de bord Direction + coût de revient & marge nette
  | "runs" // Exploitation & Flotte : saisie tournées, chauffeurs, véhicules
  | "simulator" // Simulateur de contrat (appels d'offres)
  | "retroactive" // Reprise rétroactive de l'historique
  | "margin_diagnostic" // Diagnostic de marge poste par poste (waterfall)
  | "recommendations" // Recommandations stratégiques chiffrées
  | "hr" // Module RH (congés, absences, calendrier)
  | "multi_user" // Multi-utilisateurs & gestion des rôles
  | "support_priority" // Support prioritaire
  | "tracking"; // (interne) Suivi temps reel des livraisons — reserve au compte maitre, non vendu

/** Toutes les fonctions vendues (le suivi livraisons reste interne, non vendu). */
export const ALL_FEATURES: Feature[] = [
  "dashboard",
  "runs",
  "simulator",
  "retroactive",
  "margin_diagnostic",
  "recommendations",
  "hr",
  "multi_user",
  "support_priority",
];

/**
 * Une seule offre : les trois valeurs heritees donnent acces au meme perimetre.
 * Conserve sous forme de table pour que les anciennes valeurs en base restent
 * valides sans migration.
 */
const MATRIX: Record<Plan, Feature[]> = {
  starter: ALL_FEATURES,
  pro: ALL_FEATURES,
  business: ALL_FEATURES,
};

// Essai gratuit : TOUT est visible pendant l'essai, le garde-fou est le VOLUME
// (TRIAL_LIMITS ci-dessous), pas la fonctionnalite. Avec une offre unique, cacher
// le simulateur pendant l'essai reviendrait a cacher le produit a qui doit l'acheter.
const TRIAL_FEATURES: Feature[] = ALL_FEATURES;

/**
 * fix P0-02 : statuts considérés comme payants/donnant accès au palier.
 * "past_due" = délai de grâce (paiement en retard mais abonnement encore actif).
 * Tout autre statut (canceled, unpaid, expired, vide…) → AUCUN accès (fail-closed).
 */
const PAID_STATUSES = ["active", "past_due"] as const;

/**
 * Plafonds de l'essai gratuit (decouverte) : assez pour vivre le declic "marge reelle"
 * sur un vehicule, pas assez pour exploiter sa flotte gratuitement au quotidien.
 */
export const TRIAL_LIMITS = { vehicles: 1, runs: 15 } as const;

/** Duree de l'essai gratuit, alignee sur la promesse commerciale et les CGV. */
export const TRIAL_DURATION_DAYS = 7;

/**
 * Date de fin d'essai.
 * Source prioritaire : settings_json.trial_ends_at, pose a l'inscription.
 * Repli pour les organisations creees avant cette regle : created_at + 7 jours.
 */
export function trialEndsAt(org: OrgLike): Date | null {
  if (!org) return null;
  const raw = org.settings_json;
  const settings: any = typeof raw === "string" ? safeParse(raw) : raw || {};
  if (settings?.trial_ends_at) {
    const d = new Date(settings.trial_ends_at);
    if (!isNaN(d.getTime())) return d;
  }
  if (org.created_at) {
    const created = new Date(org.created_at);
    if (!isNaN(created.getTime())) {
      return new Date(created.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000);
    }
  }
  return null;
}

function safeParse(v: string): any {
  try { return JSON.parse(v); } catch { return {}; }
}

/** Jours restants d'essai (0 si termine, null si non applicable). */
export function trialDaysLeft(org: OrgLike): number | null {
  const end = trialEndsAt(org);
  if (!end) return null;
  return Math.max(0, Math.ceil((end.getTime() - Date.now()) / (1000 * 3600 * 24)));
}

/**
 * L'essai est-il termine ?
 * Sans date de fin exploitable, on considere l'essai comme EXPIRE (fail-closed) :
 * un essai sans terme est un abonnement gratuit a vie.
 */
export function isTrialExpired(org: OrgLike): boolean {
  if (!org) return true;
  if ((org.subscription_status || "").toLowerCase() !== "trialing") return false;
  const end = trialEndsAt(org);
  if (!end) return true;
  return end.getTime() <= Date.now();
}

/** L'organisation est-elle en periode d'essai ENCORE VALIDE ? */
export function isTrialing(org: OrgLike): boolean {
  if (!org) return false;
  if ((org.subscription_status || "").toLowerCase() !== "trialing") return false;
  return !isTrialExpired(org);
}

export const PLAN_LABELS: Record<Plan, string> = {
  starter: "PGM",
  pro: "PGM",
  business: "PGM",
};

/**
 * Le prix ne depend plus du palier mais de la flotte.
 * Reexporte depuis lib/pricing.ts pour que les appelants historiques
 * (super-admin, facturation) aient un point d'entree unique.
 */
export { monthlyPriceForVehicles, annualPriceForVehicles, priceBreakdown } from "./pricing";

/**
 * Normalise une valeur de plan en provenance de la base.
 * Reconnait les valeurs exactes ET les valeurs préfixées par tier ("starter-monthly",
 * "pro-annual", "business-*") stockées par le webhook Stripe.
 * fix P0-01 : en cas de valeur vraiment inconnue, retombe sur le palier le PLUS RESTRICTIF
 * ("starter") au lieu de "pro" (fail-closed, pas fail-open).
 */
export function normalizePlan(plan?: string | null): Plan {
  const v = (plan || "").toLowerCase();
  // Valeur courante depuis le passage au vehicule : "fleet-monthly" / "fleet-annual".
  // Les trois valeurs ci-dessous sont historiques et donnent acces au meme perimetre.
  if (v === "business" || v.startsWith("business-")) return "business";
  if (v === "pro" || v.startsWith("pro-")) return "pro";
  return "starter";
}

/** Le palier donné inclut-il la fonctionnalité (hors logique d'essai) ? */
export function planAllows(plan: string | null | undefined, feature: Feature): boolean {
  return MATRIX[normalizePlan(plan)].includes(feature);
}

/**
 * Les appelants DOIVENT selectionner created_at et settings_json en plus du plan et du
 * statut : sans eux, la fin d'essai ne peut pas etre evaluee et l'essai devient illimite.
 */
type OrgLike =
  | {
      subscription_plan?: string | null;
      subscription_status?: string | null;
      settings_json?: any;
      created_at?: Date | string | null;
    }
  | null
  | undefined;

/**
 * L'organisation peut-elle utiliser la fonctionnalité, en tenant compte de l'essai ?
 * Pendant l'essai → Direction + Exploitation uniquement. Sinon → selon le palier payé.
 */
export function orgCan(org: OrgLike, feature: Feature): boolean {
  if (!org) return false;
  const status = (org.subscription_status || "").toLowerCase();
  // fix P0-02 : accès du palier UNIQUEMENT si le statut est payant (active/past_due).
  if ((PAID_STATUSES as readonly string[]).includes(status)) {
    return planAllows(org.subscription_plan, feature);
  }
  if (status === "trialing") {
    // TROU DE SECURITE CORRIGE : la fin d'essai n'etait verifiee que dans le layout.
    // Les server actions passaient par orgCan() sans connaitre la date de fin, donc
    // continuaient de repondre apres expiration : l'ecran etait bloque, pas l'API.
    if (isTrialExpired(org)) return false;
    return TRIAL_FEATURES.includes(feature);
  }
  // canceled / unpaid / expired / vide → aucun accès (fail-closed).
  return false;
}

/** Liste des fonctionnalités effectivement accessibles (pour le menu, etc.). */
export function allowedFeatures(org: OrgLike): Feature[] {
  if (!org) return [];
  const status = (org.subscription_status || "").toLowerCase();
  // fix P0-02 : aligné sur orgCan — palier payant uniquement si statut payant.
  if ((PAID_STATUSES as readonly string[]).includes(status)) {
    return [...MATRIX[normalizePlan(org.subscription_plan)]];
  }
  if (status === "trialing") return isTrialExpired(org) ? [] : [...TRIAL_FEATURES];
  return [];
}
