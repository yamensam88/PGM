/**
 * Le plafond de flotte.
 *
 * ── Ce qui etait faux ───────────────────────────────────────────────────────
 *
 * Seul l'essai avait un plafond. Un compte PAYANT pouvait declarer autant de
 * vehicules qu'il voulait : il payait pour deux, il en exploitait dix, et la
 * seule reaction du produit etait une banniere invitant a mettre a jour le
 * paiement. Une banniere se ferme et s'ignore.
 *
 * ── Les deux proprietes qui comptent ────────────────────────────────────────
 *
 * 1. Un compte payant est plafonne a ce qu'il paie.
 * 2. On ne bloque JAMAIS sur une donnee manquante. Enfermer dehors un client
 *    qui paie, a cause d'un champ vide, serait un defaut pire que celui qu'on
 *    corrige. Ce test existe surtout pour cette seconde propriete : la
 *    premiere se verifie a l'oeil, la seconde s'oublie.
 */
import { etatFlotte, cibleApresAjout } from "../src/lib/quota-flotte";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const ESSAI = 1;

console.log("\n--- Un compte payant est plafonne a ce qu'il paie ------------------\n");
{
  const sousLePlafond = etatFlotte({ subscriptionStatus: "active", billedVehicles: 2, actifs: 1, limiteEssai: ESSAI });
  check("1 vehicule sur 2 couverts : on peut ajouter", sousLePlafond.bloque === false);
  check("il reste une place", sousLePlafond.reste === 1, String(sousLePlafond.reste));

  const auPlafond = etatFlotte({ subscriptionStatus: "active", billedVehicles: 2, actifs: 2, limiteEssai: ESSAI });
  check("2 sur 2 : refus", auPlafond.bloque === true);
  check("le message dit ce qui est couvert et ce qui existe",
    auPlafond.message.includes("2") && /déjà 2/.test(auPlafond.message), auPlafond.message);

  // L'ancien comportement : dix vehicules pour deux payes. On refuse d'en
  // ajouter un onzieme, mais on n'efface pas les dix — ce n'est pas au produit
  // de defaire ce qu'il a laisse faire.
  const audela = etatFlotte({ subscriptionStatus: "active", billedVehicles: 2, actifs: 10, limiteEssai: ESSAI });
  check("10 pour 2 payes : refus", audela.bloque === true);
  check("reste plafonne a 0, jamais negatif", audela.reste === 0, String(audela.reste));
}

console.log("\n--- Jamais de blocage sur une donnee manquante ---------------------\n");
{
  for (const valeur of [undefined, null, 0, "", "abc", -3]) {
    const e = etatFlotte({ subscriptionStatus: "active", billedVehicles: valeur, actifs: 7, limiteEssai: ESSAI });
    check(`quantite facturee ${JSON.stringify(valeur)} : on laisse passer`, e.bloque === false, e.statut);
    check(`  et on le dit clairement`, e.statut === "inconnu" && e.message.includes("n'est pas connu"));
  }
}

console.log("\n--- Le delai de grace d'un impaye ----------------------------------\n");
{
  // past_due = paiement en retard, abonnement encore actif. On ne coupe pas
  // l'exploitation d'un client pour une carte expiree.
  const e = etatFlotte({ subscriptionStatus: "past_due", billedVehicles: 5, actifs: 3, limiteEssai: ESSAI });
  check("past_due reste traite comme payant", e.statut === "payant" && e.bloque === false);
}

console.log("\n--- L'essai ---------------------------------------------------------\n");
{
  const vide = etatFlotte({ subscriptionStatus: "trialing", billedVehicles: null, actifs: 0, limiteEssai: ESSAI });
  check("aucun vehicule : on peut en ajouter un", vide.bloque === false);
  check("statut essai", vide.statut === "essai");

  const plein = etatFlotte({ subscriptionStatus: "trialing", billedVehicles: null, actifs: 1, limiteEssai: ESSAI });
  check("plafond de l'essai atteint : refus", plein.bloque === true);
  check("le message invite a choisir une couverture",
    plein.message.includes("Choisissez"), plein.message);
}

console.log("\n--- Ni essai ni abonnement ------------------------------------------\n");
{
  for (const statut of ["canceled", "unpaid", "", null, undefined, "expired"]) {
    const e = etatFlotte({ subscriptionStatus: statut, billedVehicles: 10, actifs: 0, limiteEssai: ESSAI });
    check(`statut ${JSON.stringify(statut)} : refus`, e.bloque === true && e.statut === "ferme");
  }
}

console.log("\n--- Combien couvrir apres ajout -------------------------------------\n");
{
  const normal = etatFlotte({ subscriptionStatus: "active", billedVehicles: 2, actifs: 2, limiteEssai: ESSAI });
  check("2 couverts + 3 demandes = 5", cibleApresAjout(normal, 3) === 5, String(cibleApresAjout(normal, 3)));

  // Si la flotte depasse deja ce qui est paye, l'extension REGULARISE l'ecart
  // au lieu de l'ignorer : 10 exploites, 2 payes, +1 demande -> 11 couverts.
  const ecart = etatFlotte({ subscriptionStatus: "active", billedVehicles: 2, actifs: 10, limiteEssai: ESSAI });
  check("10 exploites pour 2 payes, +1 : couvre 11", cibleApresAjout(ecart, 1) === 11, String(cibleApresAjout(ecart, 1)));

  check("une demande absurde compte pour un", cibleApresAjout(normal, 0) === 3, String(cibleApresAjout(normal, 0)));
  check("une demande negative compte pour un", cibleApresAjout(normal, -5) === 3, String(cibleApresAjout(normal, -5)));
  check("jamais moins d'un vehicule couvert",
    cibleApresAjout(etatFlotte({ subscriptionStatus: "trialing", actifs: 0, limiteEssai: ESSAI }), 1) >= 1);
}

console.log("\n--- Entrees aberrantes ----------------------------------------------\n");
{
  const e = etatFlotte({ subscriptionStatus: "ACTIVE", billedVehicles: "4", actifs: "2", limiteEssai: ESSAI });
  check("le statut est lu sans tenir compte de la casse", e.statut === "payant", e.statut);
  check("les chaines sont lues comme des nombres", e.couverts === 4 && e.actifs === 2);

  const negatif = etatFlotte({ subscriptionStatus: "active", billedVehicles: 3, actifs: -8, limiteEssai: ESSAI });
  check("un compte de vehicules negatif est ramene a 0", negatif.actifs === 0, String(negatif.actifs));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
