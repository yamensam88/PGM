/**
 * Garde-fous de saisie — cas tires des donnees reelles du 21/12/2026.
 *
 * Lancer : npx tsx tests/run-validation.test.ts
 */
import { validateRunEntry, blockingMessage, kmAConfirmer, kmNonConfirmes, KM_IMPOSSIBLE } from "../src/lib/run-validation";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

// --- Le cas qui a coute 3 288,87 EUR --------------------------------------
// HJ-361-WC, 14/09/2026 : 15 129 km sur une journee, penalite de depassement
// kilometrique declenchee, 3 288,87 EUR de cout vehicule sur une tournee.
const typoKm = validateRunEntry({ km_start: 100000, km_end: 115129 });
check("15 129 km en une journee est refuse", typoKm.some((a) => a.severity === "bloquant"));
// toLocaleString("fr-FR") separe les milliers par une espace fine insecable :
// on compare sans tenir compte du type d'espace.
check(
  "le message cite le nombre de km",
  (blockingMessage({ km_start: 100000, km_end: 115129 }) || "").replace(/\s/g, " ").includes("15 129")
);
check("le message previent du risque de penalite",
  (blockingMessage({ km_start: 100000, km_end: 115129 }) || "").toLowerCase().includes("pénalité"));

// --- Compteur qui recule (33 cas en base) ---------------------------------
const recule = validateRunEntry({ km_start: 120000, km_end: 119500 });
check("un compteur qui recule est refuse", recule.some((a) => a.severity === "bloquant" && a.field === "km_end"));

// --- Colis incoherents (38 cas en base) -----------------------------------
const colis = validateRunEntry({ packages_loaded: 100, packages_delivered: 94, packages_advised: 8, packages_returned: 3 });
check("plus de colis sortis que charges est refuse", colis.some((a) => a.severity === "bloquant" && a.field === "packages_delivered"));

const colisOk = validateRunEntry({ packages_loaded: 100, packages_delivered: 94, packages_advised: 4, packages_returned: 2 });
check("un compte de colis exact passe", colisOk.length === 0, JSON.stringify(colisOk));

// --- Chauffeur salarie sans cout (367 cas, 33 535 EUR de CA) --------------
const sansCout = validateRunEntry({ cost_driver: 0, driverIsSalarie: true });
check("un salarie sans cout declenche un avertissement",
  sansCout.some((a) => a.severity === "avertissement" && a.field === "cost_driver"));
check("l'avertissement ne bloque pas la saisie", blockingMessage({ cost_driver: 0, driverIsSalarie: true }) === null);
check("un independant sans cout ne declenche rien",
  validateRunEntry({ cost_driver: 0, driverIsSalarie: false }).length === 0);

// --- Journees normales ----------------------------------------------------
const normale = validateRunEntry({
  km_start: 120000, km_end: 120180,
  packages_loaded: 120, packages_delivered: 112, packages_advised: 6, packages_returned: 2,
  cost_driver: 118.44, driverIsSalarie: true,
});
check("une journee normale ne declenche rien", normale.length === 0, JSON.stringify(normale));

const longue = validateRunEntry({ km_start: 0, km_end: 450 });
check("450 km avertit sans bloquer",
  longue.some((a) => a.severity === "avertissement") && longue.every((a) => a.severity !== "bloquant"));

check("622 km n'est plus refuse", blockingMessage({ km_start: 0, km_end: 622 }) === null);
check("mais il faut le confirmer", kmNonConfirmes(14270, 14892, null) !== null);
check("confirme, il passe", kmNonConfirmes(14270, 14892, "622") === null);
check("une confirmation ne vaut que pour ce kilometrage", kmNonConfirmes(14270, 14900, "622") !== null);
check("300 km demande confirmation", kmAConfirmer(1000, 1300) === 300);
check("299 km ne demande rien", kmAConfirmer(1000, 1299) === null);
check("compteur absent : rien a confirmer", kmAConfirmer(null, 1299) === null);
check("les decimales n'empechent pas de confirmer", kmNonConfirmes(1000.1, 1320.3, "320.2") === null);
check("299 km n'affiche rien", validateRunEntry({ km_start: 0, km_end: 299 }).length === 0);

// --- Bornes ---------------------------------------------------------------
check("exactement le plafond passe", validateRunEntry({ km_start: 0, km_end: KM_IMPOSSIBLE }).every((a) => a.severity !== "bloquant"));
check("un km au-dessus du plafond bloque", validateRunEntry({ km_start: 0, km_end: KM_IMPOSSIBLE + 1 }).some((a) => a.severity === "bloquant"));
check("des compteurs vides ne declenchent rien", validateRunEntry({ km_start: 0, km_end: 0 }).length === 0);
check("une valeur non numerique ne casse pas", validateRunEntry({ km_end: "abc" as any, km_start: "x" as any }).length === 0);

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
