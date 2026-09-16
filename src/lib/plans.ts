/**
 * plans.ts — Matrice des offres PGM et contrôle d'accès par fonctionnalité.
 *
 * Tarification (alignée sur la landing, par nombre de véhicules) :
 *   - Starter  (99 €/mois)  : 1 à 5 véhicules
 *   - Pro      (249 €/mois) : 6 à 15 véhicules
 *   - Business (sur devis)  : 16 véhicules et plus (sans limite)
 *
 * Règle d'essai : pendant la période d'essai (subscription_status === "trialing"),
 * l'utilisateur a accès uniquement à la Direction et à l'Exploitation & Flotte (découverte).
 * À la fin de l'essai, l'accès est restreint au palier payé (ou débloqué selon l'offre choisie).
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

const MATRIX: Record<Plan, Feature[]> = {
  starter: ["dashboard", "runs", "simulator"],
  pro: [
    "dashboard",
    "runs",
    "simulator",
    "retroactive",
    "margin_diagnostic",
    "recommendations",
    "hr",
    "multi_user",
  ],
  business: [
    "dashboard",
    "runs",
    "simulator",
    "retroactive",
    "margin_diagnostic",
    "recommendations",
    "hr",
    "multi_user",
    "support_priority",
  ],
};

// Essai gratuit : acces limite a la Direction (tableau de bord) et a l'Exploitation & Flotte.
const TRIAL_FEATURES: Feature[] = ["dashboard", "runs"];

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
  starter: "Starter",
  pro: "Pro",
  business: "Business",
};

/**
 * Prix mensuels réels (€), alignés sur la landing et plans.ts.
 * Business = 0 = "sur devis" : non compté dans le MRR (cf. monthlyPriceFor / super-admin).
 */
export const PLAN_PRICES: Record<Plan, number> = { starter: 99, pro: 249, business: 0 };

/** Prix mensuel réel pour un plan (normalisé). Business → 0 (sur devis). */
export function monthlyPriceFor(plan?: string | null): number {
  return PLAN_PRICES[normalizePlan(plan)];
}


/**
 * Normalise une valeur de plan en provenance de la base.
 * Reconnait les valeurs exactes ET les valeurs préfixées par tier ("starter-monthly",
 * "pro-annual", "business-*") stockées par le webhook Stripe.
 * fix P0-01 : en cas de valeur vraiment inconnue, retombe sur le palier le PLUS RESTRICTIF
 * ("starter") au lieu de "pro" (fail-closed, pas fail-open).
 */
export function normalizePlan(plan?: string | null): Plan {
  const v = (plan || "").toLowerCase();
  if (v === "business" || v.startsWith("business-")) return "business";
  if (v === "pro" || v.startsWith("pro-")) return "pro";
  if (v === "starter" || v.startsWith("starter-")) return "starter";
  return "starter"; // fix P0-01 : fail-closed sur le palier le plus restrictif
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
