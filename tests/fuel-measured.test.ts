/**
 * Carburant mesure contre carburant estime — chiffres reels du 21/12/2026.
 * Lancer : npx tsx tests/fuel-measured.test.ts
 */
import { measureFuel, fuelGap, MIN_FILL_UPS } from "../src/lib/fuel-measured";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

// Donnees reelles : 843 pleins, 31 895 L, 72 048,76 EUR, 523 642 km.
const reel = measureFuel({ fillUps: 843, litres: 31895, cost: 72048.76, km: 523642 });
check("prix au litre mesure = 2,259 EUR", reel.pricePerLitre === 2.259, String(reel.pricePerLitre));
check("cout au km mesure = 0,138 EUR", reel.costPerKm === 0.138, String(reel.costPerKm));
check("consommation mesuree = 6,09 L/100", reel.consumption === 6.09, String(reel.consumption));
check("la mesure est jugee fiable", reel.reliable === true);

// La valeur saisie en Parametres est 0,23 EUR/km.
const ecart = fuelGap(0.23, reel.costPerKm);
check("l'ecart est detecte comme significatif", ecart.significant === true);
check("l'ecart est une SURESTIMATION", ecart.overestimates === true);
check("la surestimation depasse 60 %", (ecart.gap ?? 0) > 0.6, String(ecart.gap));

// Prix au litre saisi : 2,30 contre 2,259 mesure -> ecart negligeable.
const ecartL = fuelGap(2.3, reel.pricePerLitre);
check("le prix au litre saisi est juge coherent", ecartL.significant === false, String(ecartL.gap));

// --- Donnees insuffisantes -----------------------------------------------
const peu = measureFuel({ fillUps: 3, litres: 200, cost: 450, km: 1200 });
check("trop peu de pleins : la mesure n'est pas opposable", peu.reliable === false);
check("mais les valeurs restent calculees", peu.costPerKm !== null);

const vide = measureFuel({ fillUps: 0, litres: 0, cost: 0, km: 0 });
check("aucune donnee : aucune valeur, aucune fiabilite", vide.costPerKm === null && vide.reliable === false);
check("aucun ecart calculable sans mesure", fuelGap(0.23, null).gap === null);
check("aucun ecart calculable sans saisie", fuelGap(0, 0.138).gap === null);
check("le seuil de fiabilite est bien de 20 pleins", MIN_FILL_UPS === 20);

// --- Sous-estimation -----------------------------------------------------
const sous = fuelGap(0.08, 0.138);
check("une sous-estimation est detectee", sous.significant === true && sous.overestimates === false);

// --- Robustesse ----------------------------------------------------------
const sale = measureFuel({ fillUps: NaN as any, litres: -5 as any, cost: "abc" as any, km: 1000 });
check("des valeurs invalides ne cassent rien", Number.isFinite(sale.km) && sale.reliable === false);

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
