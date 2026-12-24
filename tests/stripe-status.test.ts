/**
 * La traduction des statuts Stripe.
 *
 * ── Ce qui etait faux ───────────────────────────────────────────────────────
 *
 * Le 24 decembre 2026 a 21h58, un client a paye un abonnement de deux
 * vehicules. Une seconde plus tard son compte etait marque "resilie", et le
 * plafond de flotte — qui venait d'etre pose et faisait correctement son
 * travail — lui refusait son tout premier vehicule.
 *
 * Stripe a livre trois evenements a l'application :
 *
 *     21:58:36  checkout.session.completed      -> actif, 2 vehicules
 *     21:58:37  customer.subscription.updated   -> actif
 *     21:58:37  customer.subscription.created   -> "incomplete"
 *
 * Le dernier transporte une PHOTO de l'abonnement prise au moment de sa
 * creation, donc AVANT l'encaissement : a cet instant Stripe le dit
 * "incomplete". L'ancien code traduisait "tout ce qui n'est pas actif" par
 * "canceled". Stripe ne garantissant aucun ordre de livraison, cette photo
 * perimee arrivait en dernier et ecrasait le paiement.
 *
 * ── La regle ────────────────────────────────────────────────────────────────
 *
 * On ne degrade JAMAIS un compte sur une information incertaine. "incomplete"
 * n'est pas une resiliation, c'est une absence de reponse : on ne touche pas
 * au statut. Une vraie fin d'abonnement, elle, arrive par "canceled" ou par
 * customer.subscription.deleted, et celle-la s'applique.
 */
import { mapStatus, statutPourEvenement, STATUTS_PAYANTS } from "../src/lib/stripe-status";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

console.log("\n--- Les statuts qui ouvrent le service -----------------------------\n");
{
  check("active -> actif", mapStatus("active") === "active");
  check("trialing -> actif", mapStatus("trialing") === "active");
  check("past_due -> impaye, mais le service reste ouvert", mapStatus("past_due") === "past_due");
  check("unpaid -> impaye", mapStatus("unpaid") === "past_due");
  check("la casse n'a pas d'importance", mapStatus("ACTIVE") === "active");
}

console.log("\n--- LE BUG DU 24/12 : l'incertitude ne resilie personne -------------\n");
{
  check("incomplete ne touche pas au statut", mapStatus("incomplete") === null, String(mapStatus("incomplete")));
  check("Incomplete non plus, quelle que soit la casse", mapStatus("Incomplete") === null);
  check("un statut absent ne touche a rien", mapStatus(undefined) === null);
  check("un statut null ne touche a rien", mapStatus(null) === null);
  check("un statut vide ne touche a rien", mapStatus("") === null);
}

console.log("\n--- Les vraies fins d'abonnement s'appliquent -----------------------\n");
{
  check("canceled -> resilie", mapStatus("canceled") === "canceled");
  check("incomplete_expired -> resilie (le paiement n'est jamais venu)", mapStatus("incomplete_expired") === "canceled");
  check("paused -> resilie", mapStatus("paused") === "canceled");
  check("un statut inconnu de Stripe ferme, par prudence", mapStatus("zzz") === "canceled");
}

console.log("\n--- Le type d'evenement prime sur le statut porte -------------------\n");
{
  check(
    "subscription.deleted resilie meme si la photo dit actif",
    statutPourEvenement("customer.subscription.deleted", "active") === "canceled",
  );
  check(
    "subscription.deleted resilie meme sans statut",
    statutPourEvenement("customer.subscription.deleted", undefined) === "canceled",
  );
  check(
    "subscription.created d'un abonnement en attente ne touche a rien",
    statutPourEvenement("customer.subscription.created", "incomplete") === null,
  );
  check(
    "subscription.updated d'un abonnement paye l'active",
    statutPourEvenement("customer.subscription.updated", "active") === "active",
  );
}

console.log("\n--- Le scenario reel du 24/12, rejoue dans le pire ordre ------------\n");
{
  // applyToOrg n'ecrit le statut que si la valeur est non nulle : on rejoue
  // exactement ce comportement.
  let enBase = "trialing";
  const appliquer = (type: string, statutPorte: string | null | undefined) => {
    const s = statutPourEvenement(type, statutPorte);
    if (s) enBase = s;
  };

  enBase = "active"; // 21:58:36 checkout.session.completed
  appliquer("customer.subscription.updated", "active"); // 21:58:37
  appliquer("customer.subscription.created", "incomplete"); // 21:58:37, la photo perimee

  check("le client qui vient de payer reste actif", enBase === "active", enBase);
}

{
  // Et l'ordre inverse, qui peut arriver tout autant.
  let enBase = "trialing";
  const appliquer = (type: string, statutPorte: string | null | undefined) => {
    const s = statutPourEvenement(type, statutPorte);
    if (s) enBase = s;
  };

  appliquer("customer.subscription.created", "incomplete");
  enBase = "active"; // checkout.session.completed arrive apres
  appliquer("customer.subscription.updated", "active");

  check("l'ordre inverse donne le meme resultat", enBase === "active", enBase);
}

{
  // Une resiliation reelle, plus tard, doit bien fermer le compte.
  let enBase = "active";
  const s = statutPourEvenement("customer.subscription.deleted", "canceled");
  if (s) enBase = s;
  check("une resiliation reelle ferme bien le compte", enBase === "canceled", enBase);
}

{
  // Et un impaye doit bien se voir, sans fermer le service.
  let enBase = "active";
  const s = statutPourEvenement("customer.subscription.updated", "past_due");
  if (s) enBase = s;
  check("un impaye passe le compte en past_due", enBase === "past_due", enBase);
  check("past_due fait toujours partie des statuts payants", STATUTS_PAYANTS.includes("past_due" as never));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
