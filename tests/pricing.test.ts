/**
 * Tarification au vehicule, degressive par tranche (29 / 22 / 16 EUR).
 *
 * Ce que ces tests protegent :
 *  - l'absence de MARCHE : ajouter un vehicule ne doit jamais faire bondir la
 *    facture. L'ancienne grille passait de 99 a 249 EUR entre 5 et 6 vehicules,
 *    soit +151 % pour une camionnette de plus ;
 *  - la MONOTONIE : la facture croit, le prix moyen par vehicule decroit ;
 *  - les reperes commerciaux annonces sur la landing.
 *
 * Lancer : npx tsx tests/pricing.test.ts
 */
import { readFileSync } from "node:fs";
import {
  monthlyPriceForVehicles,
  annualPriceForVehicles,
  annualMonthlyEquivalent,
  priceBreakdown,
  nextVehiclePrice,
  billedVehicles,
  priceFor,
  vatOf,
  withVat,
  PRICING_BANDS,
  ANNUAL_DISCOUNT,
  ANNUAL_MONTHS_BILLED,
} from "../src/lib/pricing";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

// --- Reperes annonces publiquement -----------------------------------------
const REFERENCES: Array<[number, number]> = [
  [1, 29],
  [3, 87],
  [5, 145],
  [6, 167],
  [10, 255],
  [15, 365],
  [16, 381],
  [20, 445],
  [50, 925],
];
for (const [n, expected] of REFERENCES) {
  const got = monthlyPriceForVehicles(n);
  check(`${n} vehicule(s) = ${expected} EUR/mois`, got === expected, `obtenu ${got}`);
}

// --- Aucune marche ----------------------------------------------------------
let maxStep = 0;
let maxStepAt = 0;
for (let n = 1; n <= 200; n++) {
  const step = monthlyPriceForVehicles(n + 1) - monthlyPriceForVehicles(n);
  if (step > maxStep) { maxStep = step; maxStepAt = n; }
}
const highestUnit = Math.max(...PRICING_BANDS.map((b) => b.unitPrice));
check(
  "un vehicule de plus ne coute jamais plus que le tarif unitaire le plus haut",
  maxStep <= highestUnit,
  `pire saut ${maxStep} EUR au passage de ${maxStepAt} a ${maxStepAt + 1}`
);
check(
  "le saut aux frontieres de tranche (5->6 et 15->16) reste le prix d'UN vehicule",
  monthlyPriceForVehicles(6) - monthlyPriceForVehicles(5) === 22 &&
    monthlyPriceForVehicles(16) - monthlyPriceForVehicles(15) === 16
);

// --- Monotonie et degressivite ---------------------------------------------
let croissant = true;
let degressif = true;
for (let n = 1; n <= 200; n++) {
  if (monthlyPriceForVehicles(n + 1) <= monthlyPriceForVehicles(n)) croissant = false;
  const u1 = priceBreakdown(n).effectiveUnitPrice;
  const u2 = priceBreakdown(n + 1).effectiveUnitPrice;
  if (u2 > u1 + 1e-9) degressif = false;
}
check("la facture croit avec la flotte", croissant);
check("le prix moyen par vehicule decroit avec la flotte", degressif);

// --- Detail du calcul -------------------------------------------------------
const b20 = priceBreakdown(20);
check("20 vehicules se decomposent en 3 tranches", b20.lines.length === 3);
check(
  "les tranches de 20 vehicules totalisent bien 20 unites",
  b20.lines.reduce((s, l) => s + l.count, 0) === 20
);
check(
  "la somme des tranches egale le total",
  b20.lines.reduce((s, l) => s + l.subtotal, 0) === b20.monthlyTotal
);
check("prix moyen a 20 vehicules = 22,25 EUR", b20.effectiveUnitPrice === 22.25, `obtenu ${b20.effectiveUnitPrice}`);

const b5 = priceBreakdown(5);
check("5 vehicules tiennent dans une seule tranche", b5.lines.length === 1 && b5.lines[0].unitPrice === 29);

// --- Prix du vehicule suivant ----------------------------------------------
check("le 6e vehicule coute 22 EUR", nextVehiclePrice(5) === 22);
check("le 16e vehicule coute 16 EUR", nextVehiclePrice(15) === 16);
check("le 2e vehicule coute 29 EUR", nextVehiclePrice(1) === 29);

// --- Bornes et entrees invalides -------------------------------------------
check("0 vehicule est facture comme 1 (minimum)", monthlyPriceForVehicles(0) === 29);
check("une valeur negative retombe sur le minimum", billedVehicles(-4) === 1);
check("une valeur non numerique retombe sur le minimum", billedVehicles(NaN as any) === 1);
check("les decimales sont tronquees", billedVehicles(7.9) === 7);

// --- Annuel -----------------------------------------------------------------
// L'annuel vaut DIX mensualites : deux mois offerts. C'est ce que disent les CGV
// (article 3) et c'est le barome pose dans Stripe (290 / 220 / 160 EUR par an).
// Ces trois sources doivent rester d'accord : si l'une bouge, ce test tombe.
check("l'annee est facturee dix mois", ANNUAL_MONTHS_BILLED === 10);
check(
  "la remise affichee decoule des dix mois (16,67 %)",
  Math.abs(ANNUAL_DISCOUNT - 1 / 6) < 1e-9,
  `obtenu ${ANNUAL_DISCOUNT}`
);
check(
  "10 vehicules en annuel = 2 550 EUR",
  annualPriceForVehicles(10) === 255 * 10,
  `obtenu ${annualPriceForVehicles(10)}`
);
check("l'annuel est toujours moins cher que 12 mensualites", annualPriceForVehicles(10) < 255 * 12);
check("equivalent mensuel de l'annuel a 10 vehicules = 213 EUR", annualMonthlyEquivalent(10) === 213);

// --- Accord exact avec le barome Stripe ------------------------------------
// Stripe facture par tranches : 29/22/16 par mois, 290/220/160 par an.
// On recalcule ici ce que Stripe prelevera, a la main, et on exige l'egalite.
const stripeMensuel = (v: number) =>
  Math.min(v, 5) * 29 + Math.max(0, Math.min(v, 15) - 5) * 22 + Math.max(0, v - 15) * 16;
const stripeAnnuel = (v: number) =>
  Math.min(v, 5) * 290 + Math.max(0, Math.min(v, 15) - 5) * 220 + Math.max(0, v - 15) * 160;

for (const v of [1, 5, 6, 10, 15, 16, 18, 20, 50]) {
  check(
    `mensuel: l'application et Stripe disent la meme chose a ${v} vehicules`,
    monthlyPriceForVehicles(v) === stripeMensuel(v),
    `app ${monthlyPriceForVehicles(v)} vs stripe ${stripeMensuel(v)}`
  );
  check(
    `annuel: l'application et Stripe disent la meme chose a ${v} vehicules`,
    annualPriceForVehicles(v) === stripeAnnuel(v),
    `app ${annualPriceForVehicles(v)} vs stripe ${stripeAnnuel(v)}`
  );
}

// Le cas reel de NGBA : 18 vehicules actifs.
check("18 vehicules = 413 EUR par mois", monthlyPriceForVehicles(18) === 413);
check("18 vehicules = 4 130 EUR par an", annualPriceForVehicles(18) === 4130);
check("priceFor suit la periodicite", priceFor(10, "monthly") === 255 && priceFor(10, "annual") === annualPriceForVehicles(10));

// --- TVA -------------------------------------------------------------------
check("413 EUR HT = 82,60 EUR de TVA", vatOf(413) === 82.6, String(vatOf(413)));
check("413 EUR HT = 495,60 EUR TTC", withVat(413) === 495.6, String(withVat(413)));
check("29 EUR HT = 34,80 EUR TTC", withVat(29) === 34.8, String(withVat(29)));
check("4 130 EUR HT = 4 956 EUR TTC", withVat(4130) === 4956, String(withVat(4130)));
{
  // Un seul appel Stripe oublie, et un client serait preleve hors taxes.
  const src = readFileSync("src/lib/actions.ts", "utf8");
  const lignes = src.split("\n").filter((l) => /\bquantity\b.*\}\]/.test(l) && /items:/.test(l));
  check("les trois appels Stripe portent la TVA", lignes.length === 3 && lignes.every((l) => l.includes("tax_rates")), `${lignes.length} appel(s)`);
}

// --- Comparaison avec l'ancienne grille ------------------------------------
// L'ancienne grille : 99 EUR de 1 a 5, 249 EUR de 6 a 15, devis au-dela.
check(
  "le sous-traitant a 6 vehicules paie moins qu'avant (167 EUR contre 249 EUR)",
  monthlyPriceForVehicles(6) < 249
);
check(
  "l'artisan a 1 vehicule paie moins qu'avant (29 EUR contre 99 EUR)",
  monthlyPriceForVehicles(1) < 99
);

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
