/**
 * Le prix au kilometre, et les relais avises.
 *
 * Deux manques signales par l'exploitation, le 24/12/2026 :
 *
 * 1. Certains donneurs d'ordre paient la DISTANCE, pas le colis. Leur grille
 *    tarifaire n'avait aucune ligne pour ca : leur chiffre d'affaires valait
 *    zero et toutes leurs tournees paraissaient deficitaires.
 *
 * 2. Les colis relais n'avaient pas d'avises. Un colis confie a un point relais
 *    mais jamais retire par le destinataire etait facture comme livre.
 *
 * Ces tests verrouillent les deux, et surtout l'invariant qui les relie : une
 * grille sans prix au kilometre doit donner EXACTEMENT le meme CA qu'avant.
 * Une evolution de la facturation qui change les montants existants n'est pas
 * une evolution, c'est une erreur.
 */
import { computeRunRevenue, explainRunRevenue, deriveDeliveredPackages } from "../src/lib/finance";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const colis = { base_daily_flat: 0, unit_price_stop: 0.5, unit_price_package: 1.5, bonus_relay_point: 0.3 };

console.log("\n--- Une grille sans prix au km ne change pas d'un centime --------\n");
{
  const run = { rate_card: colis, packages_delivered: 76, packages_relay: 16, packages_advised_relay: 0, stops_completed: 10, km_total: 240 };
  check("le CA reste 123,80 EUR malgre 240 km", Math.abs(computeRunRevenue(run) - 123.8) < 0.001, String(computeRunRevenue(run)));

  const absente = { ...run, rate_card: { ...colis, unit_price_km: undefined } };
  const nulle = { ...run, rate_card: { ...colis, unit_price_km: 0 } };
  check("absent ou nul : meme resultat", computeRunRevenue(absente) === computeRunRevenue(nulle));
  check("aucune ligne « kilometres » affichee",
    !explainRunRevenue(nulle).lines.some((l) => l.label.includes("Kilomètres")));
}

console.log("\n--- Un client qui paie au kilometre ------------------------------\n");
{
  const auKm = { base_daily_flat: 0, unit_price_stop: 0, unit_price_package: 0, bonus_relay_point: 0, unit_price_km: 1.2 };
  const run = { rate_card: auKm, packages_delivered: 76, packages_relay: 16, packages_advised_relay: 0, stops_completed: 10, km_total: 240 };
  check("240 km x 1,20 EUR = 288 EUR", Math.abs(computeRunRevenue(run) - 288) < 0.001, String(computeRunRevenue(run)));
  check("les colis ne rapportent rien chez lui", computeRunRevenue({ ...run, packages_delivered: 0 }) === 288);

  const e = explainRunRevenue({ ...run, revenue_calculated: 288 });
  check("la ligne kilometres apparait", e.lines.some((l) => l.label.includes("Kilomètres")));
  check("elle montre le calcul", e.lines.some((l) => l.detail.includes("240") && l.detail.includes("1,20")));
  check("aucun ecart avec le CA enregistre", e.drift === 0, String(e.drift));
}

console.log("\n--- Les deux modes se cumulent -----------------------------------\n");
{
  const mixte = { ...colis, unit_price_km: 0.5 };
  const run = { rate_card: mixte, packages_delivered: 76, packages_relay: 16, packages_advised_relay: 0, stops_completed: 10, km_total: 240 };
  // 123,80 (colis + collectes) + 120 (240 x 0,50)
  check("123,80 + 120 = 243,80 EUR", Math.abs(computeRunRevenue(run) - 243.8) < 0.001, String(computeRunRevenue(run)));
  const e = explainRunRevenue(run);
  check("la somme des lignes egale le total", Math.abs(e.total - computeRunRevenue(run)) < 0.001);
}

console.log("\n--- Kilometrage absent, nul ou aberrant --------------------------\n");
{
  const auKm = { ...colis, unit_price_km: 1.2 };
  for (const km of [undefined, null, 0, -50]) {
    const run = { rate_card: auKm, packages_delivered: 0, packages_relay: 0, packages_advised_relay: 0, stops_completed: 0, km_total: km };
    check(`km = ${String(km)} : aucun CA kilometrique`, computeRunRevenue(run) === 0, String(computeRunRevenue(run)));
  }
  const chaine = { rate_card: auKm, packages_delivered: 0, packages_relay: 0, packages_advised_relay: 0, stops_completed: 0, km_total: "240" as unknown as number };
  check("une chaine est lue comme un nombre", Math.abs(computeRunRevenue(chaine) - 288) < 0.001, String(computeRunRevenue(chaine)));
}

console.log("\n--- Les relais ont desormais leurs avises -------------------------\n");
{
  // 81 charges, 5 directs avises, 16 relais charges, 3 relais avises.
  const d = deriveDeliveredPackages({ loaded: 81, advisedDirect: 5, relayPlanned: 16, advisedRelay: 3 });
  check("76 directs livres", d.directDelivered === 76, String(d.directDelivered));
  check("13 relais livres", d.relayDelivered === 13, String(d.relayDelivered));

  const ca = computeRunRevenue({ rate_card: colis, packages_delivered: 76, packages_relay: 16, packages_advised_relay: 3, stops_completed: 0 });
  check("76 x 1,50 + 13 x 0,30 = 117,90 EUR", Math.abs(ca - 117.9) < 0.001, String(ca));

  const sansAvis = computeRunRevenue({ rate_card: colis, packages_delivered: 76, packages_relay: 16, packages_advised_relay: 0, stops_completed: 0 });
  check("trois relais avises coutent 0,90 EUR de CA", Math.abs(sansAvis - ca - 0.9) < 0.001, String(sansAvis - ca));
}
{
  // Plus d'avises que de relais : on ne facture jamais negativement.
  const d = deriveDeliveredPackages({ loaded: 50, advisedDirect: 0, relayPlanned: 4, advisedRelay: 40 });
  check("relais livres plancher a 0", d.relayDelivered === 0, String(d.relayDelivered));
  const ca = computeRunRevenue({ rate_card: colis, packages_delivered: 50, packages_relay: 4, packages_advised_relay: 40, stops_completed: 0 });
  check("le CA ne descend pas sous les directs", Math.abs(ca - 75) < 0.001, String(ca));
}

console.log("\n--- Les deux flux restent independants ---------------------------\n");
{
  // Un avis relais ne doit jamais retirer un colis direct, ni l'inverse.
  const base = deriveDeliveredPackages({ loaded: 100, advisedDirect: 0, relayPlanned: 20, advisedRelay: 0 });
  const avecAvisRelais = deriveDeliveredPackages({ loaded: 100, advisedDirect: 0, relayPlanned: 20, advisedRelay: 7 });
  check("les directs ne bougent pas", base.directDelivered === avecAvisRelais.directDelivered);
  check("seuls les relais baissent", base.relayDelivered - avecAvisRelais.relayDelivered === 7);

  const avecAvisDirects = deriveDeliveredPackages({ loaded: 100, advisedDirect: 7, relayPlanned: 20, advisedRelay: 0 });
  check("les relais ne bougent pas", base.relayDelivered === avecAvisDirects.relayDelivered);
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
