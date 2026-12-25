/**
 * Le carburant reparti au kilometre, et l'ecart qui en sort.
 *
 * Ce qui est verifie ici n'est pas d'abord l'arithmetique — une multiplication
 * tombe juste toute seule — mais la RETENUE. Un outil qui accuse un chauffeur a
 * tort, ou qui invente un cout quand il ne sait pas, fait cesser la saisie des
 * pleins. Et toute la mecanique repose sur cette saisie.
 */
import {
  resolveFuelRate,
  allocateFuelCost,
  reconcileFuel,
  MAX_KM_PER_RUN,
  NOISE_THRESHOLD,
  EXPLAIN_THRESHOLD,
  MIN_FILL_UPS_FOR_GAP,
} from "../src/lib/fuel-allocation";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log("✅ " + label);
  } else {
    failures.push(label + (detail ? ` (${detail})` : ""));
    console.log("❌ " + label + (detail ? ` (${detail})` : ""));
  }
}

// La flotte reelle : 843 pleins, 31 895 L, 72 048,76 EUR, 523 642 km.
// Soit 2,259 EUR/L, 0,138 EUR/km, 6,09 L/100.
const FLOTTE = { fillUps: 843, litres: 31895, cost: 72048.76, km: 523642 };
const plat = (s: string) => s.replace(/\s/g, " ");

/* --- Le taux : mesure, jamais invente ----------------------------------- */
{
  const r = resolveFuelRate(null, FLOTTE);
  check("sans historique du vehicule, la flotte sert de reference", r.source === "flotte");
  check("le taux vaut 0,138 EUR/km", Math.abs(r.costPerKm - 0.138) < 0.001, String(r.costPerKm));
}

{
  // Un vehicule gourmand, avec assez de donnees pour avoir sa propre norme.
  const gourmand = { fillUps: 40, litres: 2000, cost: 4600, km: 20000 }; // 0,23 EUR/km
  const r = resolveFuelRate(gourmand, FLOTTE);
  check("le vehicule prime sur la flotte quand il a assez de donnees", r.source === "vehicule");
  check("et porte SA consommation, pas celle de la moyenne", Math.abs(r.costPerKm - 0.23) < 0.001);
}

{
  // Trop peu de pleins : on ne batit pas une norme sur trois releves.
  const neuf = { fillUps: 3, litres: 150, cost: 340, km: 900 };
  const r = resolveFuelRate(neuf, FLOTTE);
  check("un vehicule trop recent retombe sur la flotte", r.source === "flotte");
}

{
  const r = resolveFuelRate(null, null);
  check("sans aucune donnee, aucun taux", r.source === "aucune" && r.costPerKm === 0);
}

/* --- La repartition : null plutot qu'un chiffre invente ------------------ */
{
  const r = resolveFuelRate(null, FLOTTE);
  check("200 km coutent 27,60 EUR", allocateFuelCost(200, r) === 27.6, String(allocateFuelCost(200, r)));
  check("sans taux, aucun cout n'est ecrit", allocateFuelCost(200, resolveFuelRate(null, null)) === null);
  check("un kilometrage nul ne produit rien", allocateFuelCost(0, r) === null);
  check("un kilometrage negatif ne produit rien", allocateFuelCost(-50, r) === null);
  check(
    `un kilometrage aberrant (> ${MAX_KM_PER_RUN}) est refuse`,
    allocateFuelCost(15129, r) === null
  );
  check("500 km exactement reste accepte", allocateFuelCost(500, r) !== null);
  check("501 km est refuse", allocateFuelCost(501, r) === null);
}

/* --- L'ecart : du bruit a la question ------------------------------------ */
{
  const r = resolveFuelRate(null, FLOTTE);

  // Un mois conforme : 4 000 km, 552 EUR reparti, 560 EUR payes.
  const ok = reconcileFuel({ km: 4000, litres: 248, cost: 560, fillUps: 8, rate: r });
  check("un ecart dans le bruit est declare conforme", ok.verdict === "conforme", String(ok.gapRate));
  check("et le message ne parle de rien d'autre", ok.message.includes("conforme"));

  // 4 000 km reparti 552 EUR, 700 EUR payes : +27 %.
  const gros = reconcileFuel({ km: 4000, litres: 310, cost: 700, fillUps: 8, rate: r });
  check("un ecart soutenu demande une explication", gros.verdict === "a-expliquer", String(gros.gapRate));
  check("le message dit 'a expliquer'", plat(gros.message).includes("Écart à expliquer"));
  check("le message n'accuse jamais", !/vol|fraude|détourn/i.test(gros.message));
  check("le message cite une cause mecanique avant toute autre", gros.message.indexOf("entretien") < gros.message.indexOf("ne sert pas"));

  // +15 % : notable, mais on ne conclut pas.
  const moyen = reconcileFuel({ km: 4000, litres: 280, cost: 635, fillUps: 8, rate: r });
  check("un ecart intermediaire est seulement a surveiller", moyen.verdict === "surveiller", String(moyen.gapRate));
  check("et le message le dit explicitement", moyen.message.includes("surveiller"));
}

{
  const r = resolveFuelRate(null, FLOTTE);
  const peu = reconcileFuel({ km: 4000, litres: 310, cost: 700, fillUps: 2, rate: r });
  check(
    `moins de ${MIN_FILL_UPS_FOR_GAP} pleins : aucun verdict`,
    peu.verdict === "insuffisant",
    peu.verdict
  );
  check("et le message dit pourquoi", peu.message.includes("Trop peu de pleins"));
}

{
  const sansTaux = resolveFuelRate(null, null);
  const rien = reconcileFuel({ km: 4000, litres: 310, cost: 700, fillUps: 10, rate: sansTaux });
  check("sans reference, aucun verdict", rien.verdict === "insuffisant");
  check("et le message explique ce qu'il manque", rien.message.includes("référence"));
}

{
  // Un ecart NEGATIF n'est pas une bonne nouvelle : souvent un plein non saisi.
  const r = resolveFuelRate(null, FLOTTE);
  const moins = reconcileFuel({ km: 4000, litres: 150, cost: 340, fillUps: 6, rate: r });
  check("un ecart negatif est aussi signale", moins.verdict === "a-expliquer", String(moins.gapRate));
  check("et oriente vers les pleins non saisis", moins.message.includes("non saisis"));
}

{
  const r = resolveFuelRate(null, FLOTTE);
  const x = reconcileFuel({ km: 4000, litres: 248, cost: 560, fillUps: 8, rate: r });
  check("le reparti est km x taux", Math.abs(x.allocated - 552) < 0.01, String(x.allocated));
  check("l'ecart est reel moins reparti", Math.abs(x.gap - 8) < 0.01, String(x.gap));
  check("la consommation constatee est calculee", Math.abs((x.consumption ?? 0) - 6.2) < 0.01, String(x.consumption));
  check("la reference est celle de la flotte", Math.abs((x.reference ?? 0) - 6.09) < 0.01, String(x.reference));
}

{
  check("le seuil de bruit vaut 10 %", NOISE_THRESHOLD === 0.1);
  check("le seuil d'explication vaut 20 %", EXPLAIN_THRESHOLD === 0.2);
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
