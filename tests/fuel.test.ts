/**
 * Carburant : repartition au kilometre, et detection des postes de cout absents.
 *
 * Contexte (diagnostic du 20/12/2026 sur les donnees reelles) :
 *  - le carburant est enregistre au PLEIN, donc impute a la tournee du passage a la
 *    pompe : exact sur un total de periode, faux sur une tournee isolee ;
 *  - les 18 vehicules actifs avaient un cout kilometrique a 0,000 EUR/km pour
 *    315 923 km parcourus — l'usure n'etait comptee nulle part.
 *
 * Lancer : npx tsx tests/fuel.test.ts
 */
import { allocateFuelPerKm, detectCostModelGaps, WEAR_COST_PER_KM_RANGE } from "../src/lib/fuel";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}
const near = (a: number, b: number, eps = 0.011) => Math.abs(a - b) < eps;

// Cas typique : un plein de 180 EUR sur la tournee du mardi, rien les autres jours.
const semaine = [
  { id: "lun", km_total: 200, cost_fuel: 0 },
  { id: "mar", km_total: 200, cost_fuel: 180 },
  { id: "mer", km_total: 200, cost_fuel: 0 },
  { id: "jeu", km_total: 200, cost_fuel: 0 },
  { id: "ven", km_total: 200, cost_fuel: 0 },
];

const a = allocateFuelPerKm(semaine);
check("La repartition a bien eu lieu", a.applied === true);
check("Le TOTAL est conserve au centime", near([...a.byRun.values()].reduce((s, v) => s + v, 0), 180), String([...a.byRun.values()].reduce((s, v) => s + v, 0)));
check("Chaque tournee porte sa part (180 / 5)", near(a.byRun.get("lun")!, 36) && near(a.byRun.get("mar")!, 36));
check("La tournee du plein n'est plus penalisee", a.byRun.get("mar")! < 180);
check("Les tournees sans plein ne sont plus gratuites", a.byRun.get("ven")! > 0);
check("Cout au km coherent (180 / 1000 km)", near(a.costPerKm, 0.18, 0.001), String(a.costPerKm));

// Kilometrages inegaux : la part doit suivre les km, pas le nombre de tournees.
const inegal = [
  { id: "courte", km_total: 100, cost_fuel: 0 },
  { id: "longue", km_total: 300, cost_fuel: 120 },
];
const b = allocateFuelPerKm(inegal);
check("Repartition au prorata des km, pas a parts egales", near(b.byRun.get("courte")!, 30) && near(b.byRun.get("longue")!, 90),
  `${b.byRun.get("courte")} / ${b.byRun.get("longue")}`);
check("Total conserve sur kilometrages inegaux", near([...b.byRun.values()].reduce((s, v) => s + v, 0), 120));

// Arrondis : le residu doit etre rattrape, pas perdu.
const arrondi = [
  { id: "a", km_total: 33, cost_fuel: 100 },
  { id: "b", km_total: 33, cost_fuel: 0 },
  { id: "c", km_total: 34, cost_fuel: 0 },
];
const c = allocateFuelPerKm(arrondi);
check("Aucun centime perdu dans les arrondis", near([...c.byRun.values()].reduce((s, v) => s + v, 0), 100),
  String([...c.byRun.values()].reduce((s, v) => s + v, 0)));

// Replis : jamais inventer une imputation.
const sansKm = [{ id: "x", km_total: 0, cost_fuel: 90 }];
const d = allocateFuelPerKm(sansKm);
check("Sans kilometres, on garde l'imputation d'origine", d.applied === false && d.byRun.get("x") === 90);
const sansGasoil = allocateFuelPerKm([{ id: "y", km_total: 150, cost_fuel: 0 }]);
check("Sans carburant, rien n'est invente", sansGasoil.applied === false && sansGasoil.byRun.get("y") === 0);
check("Liste vide geree", allocateFuelPerKm([]).total === 0);

// ───────────── Postes de cout absents ─────────────
console.log("");

const flotte = Array.from({ length: 18 }, (_, i) => ({ id: "v" + i, plate_number: "AA-000-B" + i, internal_cost_per_km: 0 }));
const g = detectCostModelGaps({ vehicles: flotte, totalKm: 315923, totalFuel: 72002 });
const usure = g.gaps.find((x) => x.key === "wear_per_km");
check("Usure a zero sur toute la flotte : detectee", !!usure);
check("Le manque est chiffre dans la bonne fourchette",
  !!usure && usure.lowEuro === Math.round(315923 * WEAR_COST_PER_KM_RANGE.low) && usure.highEuro === Math.round(315923 * WEAR_COST_PER_KM_RANGE.high),
  usure ? `${usure.lowEuro} - ${usure.highEuro}` : "");
check("Le carburant, lui, n'est PAS signale comme manquant", !g.gaps.find((x) => x.key === "fuel"));

const flotteOk = flotte.map((v) => ({ ...v, internal_cost_per_km: 0.08 }));
check("Flotte renseignee : aucun poste manquant",
  detectCostModelGaps({ vehicles: flotteOk, totalKm: 315923, totalFuel: 72002 }).gaps.length === 0);

const partiel = flotteOk.map((v, i) => (i < 5 ? { ...v, internal_cost_per_km: 0 } : v));
const gp = detectCostModelGaps({ vehicles: partiel, totalKm: 18000, totalFuel: 4000 });
check("Flotte partiellement renseignee : manque proratise", gp.gaps.length === 1 && gp.gaps[0].lowEuro === Math.round(18000 * (5 / 18) * 0.05),
  gp.gaps[0] ? String(gp.gaps[0].lowEuro) : "");

check("Carburant absent : detecte et chiffre", !!detectCostModelGaps({ vehicles: flotteOk, totalKm: 10000, totalFuel: 0 }).gaps.find((x) => x.key === "fuel"));
check("Sans kilometre, aucune alerte", detectCostModelGaps({ vehicles: flotte, totalKm: 0, totalFuel: 0 }).gaps.length === 0);

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
