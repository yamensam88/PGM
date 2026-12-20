/**
 * Test de non-regression : la fin d'essai doit etre opposable cote SERVEUR.
 *
 * Bug d'origine : la date de fin d'essai n'etait calculee que dans le layout
 * (app/dispatch/layout.tsx). Les server actions passaient par orgCan(), qui ne
 * recevait que le plan et le statut : l'ecran etait verrouille, l'API repondait
 * toujours. Un essai expire restait donc pleinement exploitable.
 *
 * Lancer : npx tsx tests/plans.test.ts
 */
import {
  orgCan,
  allowedFeatures,
  isTrialing,
  isTrialExpired,
  trialDaysLeft,
  trialEndsAt,
  normalizePlan,
  TRIAL_DURATION_DAYS,
  ALL_FEATURES,
  TRIAL_LIMITS,
} from "../src/lib/plans";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const days = (n: number) => new Date(Date.now() + n * 86400000);

const essaiEnCours = { subscription_plan: "starter", subscription_status: "trialing", settings_json: { trial_ends_at: days(3).toISOString() }, created_at: days(-4) };
const essaiExpire  = { subscription_plan: "starter", subscription_status: "trialing", settings_json: { trial_ends_at: days(-1).toISOString() }, created_at: days(-8) };
const essaiSansDate= { subscription_plan: "starter", subscription_status: "trialing", settings_json: {}, created_at: days(-30) };
const essaiRecentSansDate = { subscription_plan: "starter", subscription_status: "trialing", settings_json: {}, created_at: days(-2) };
const payePro      = { subscription_plan: "pro-annual", subscription_status: "active", settings_json: {}, created_at: days(-400) };
const impaye       = { subscription_plan: "pro", subscription_status: "canceled", settings_json: {}, created_at: days(-400) };

// --- Le coeur du correctif ---
check("Essai en cours : acces au tableau de bord", orgCan(essaiEnCours, "dashboard") === true);
check("Essai EXPIRE : acces refuse cote serveur", orgCan(essaiExpire, "dashboard") === false);
check("Essai EXPIRE : aucune fonctionnalite listee", allowedFeatures(essaiExpire).length === 0);
check("Essai expire : isTrialing() renvoie false", isTrialing(essaiExpire) === false);
check("Essai en cours : isTrialing() renvoie true", isTrialing(essaiEnCours) === true);

// --- Fail-closed : un essai sans terme ne doit pas etre un abonnement gratuit a vie ---
check("Essai ancien sans date de fin : considere expire (repli created_at)", isTrialExpired(essaiSansDate) === true);
check("Essai recent sans date de fin : encore valide via created_at", isTrialExpired(essaiRecentSansDate) === false);
check(
  "Le repli applique bien la duree annoncee",
  Math.round(((trialEndsAt(essaiRecentSansDate)!.getTime() - new Date(essaiRecentSansDate.created_at).getTime()) / 86400000)) === TRIAL_DURATION_DAYS
);

// --- Jours restants ---
check("Jours restants coherents pour un essai en cours", (trialDaysLeft(essaiEnCours) ?? -1) === 3, String(trialDaysLeft(essaiEnCours)));
check("Jours restants = 0 pour un essai expire", trialDaysLeft(essaiExpire) === 0);

// --- Comptes payants et impayes, inchanges ---
check("Compte paye : acces au module RH", orgCan(payePro, "hr") === true);
// Offre unique au vehicule : plus aucune fonction n'est reservee a un palier.
check(
  "Compte paye : TOUTES les fonctions sont incluses",
  ALL_FEATURES.every((f) => orgCan(payePro, f)),
  ALL_FEATURES.filter((f) => !orgCan(payePro, f)).join(", ")
);
check("Compte resilie : aucun acces (fail-closed)", orgCan(impaye, "dashboard") === false);
// L'essai montre tout : le garde-fou est le VOLUME (TRIAL_LIMITS), pas la fonction.
check("Essai valide : tout est visible, simulateur et RH compris", orgCan(essaiEnCours, "hr") === true && orgCan(essaiEnCours, "simulator") === true);
check("Essai valide : le plafond de volume reste en place", TRIAL_LIMITS.vehicles === 1 && TRIAL_LIMITS.runs === 15);
check("Essai EXPIRE : rien n'est accessible, meme les fonctions de base", ALL_FEATURES.every((f) => orgCan(essaiExpire, f) === false));

// --- Normalisation des plans venant du webhook Stripe ---
check("normalizePlan('pro-annual') = pro", normalizePlan("pro-annual") === "pro");
check("normalizePlan(valeur inconnue) = starter (fail-closed)", normalizePlan("platine") === "starter");

// --- Organisation absente ---
check("Organisation absente : aucun acces", orgCan(null, "dashboard") === false);

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
