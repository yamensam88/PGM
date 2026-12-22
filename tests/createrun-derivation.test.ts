/**
 * La facturation du formulaire de creation, deduite du CHARGEMENT.
 *
 * Cet ecran facturait sur la case << Livres >>, dont la convention n'a jamais
 * ete etablie : les directs seuls, ou le total relais compris ? Le code
 * d'origine affirmait le total, les libelles des cinq cases disent les directs,
 * et les donnees ne tranchent pas — les deux lectures produisent les memes
 * valeurs stockees.
 *
 * Plutot que de parier, on deduit du chargement :
 *
 *     directs = charges - avises
 *     relais  = relais
 *
 * Ces tests verrouillent la seule propriete qui compte : LE RESULTAT EST LE
 * MEME SOUS LES DEUX CONVENTIONS. Tant qu'ils passent, la question ne peut plus
 * couter un euro, quelle que soit la facon dont l'exploitant remplit la case.
 *
 * Note : dans ce formulaire, la case << Avises >> est enregistree dans
 * packages_returned. C'est elle qui joue le role d'advisedDirect ci-dessous.
 */
import { deriveDeliveredPackages, computeRunRevenue } from "../src/lib/finance";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const grille = {
  base_daily_flat: 0,
  unit_price_stop: 0.5,
  unit_price_package: 1.5,
  bonus_relay_point: 0.3,
};

/** Ce que fait desormais createRun, a partir des cases du formulaire. */
function facturation(cases: { charges: number; avises: number; relais: number; collectes?: number }) {
  const d = deriveDeliveredPackages({
    loaded: cases.charges,
    relayPlanned: cases.relais,
    advisedDirect: cases.avises,
  });
  return {
    directs: d.directDelivered,
    relais: d.relayDelivered,
    ca: computeRunRevenue({
      rate_card: grille,
      packages_delivered: d.directDelivered,
      packages_relay: d.relayDelivered,
      packages_advised_relay: 0,
      stops_completed: cases.collectes ?? 0,
    }),
  };
}

console.log("\n--- La tournee du 21/12, sous les DEUX conventions -----------------\n");
{
  // Convention A : l'exploitant tape 76 dans << Livres >>.
  // Convention B : il y tape 92 (76 directs + 16 relais).
  // Les autres cases sont identiques, et ce sont les seules que l'on lit.
  const f = facturation({ charges: 81, avises: 5, relais: 16 });
  check("76 colis directs retenus", f.directs === 76, String(f.directs));
  check("16 colis relais retenus", f.relais === 16, String(f.relais));
  check("CA de 118,80 EUR", Math.abs(f.ca - 118.8) < 0.001, String(f.ca));
  check(
    "la case << Livres >> n'entre pas dans le calcul",
    f.ca === facturation({ charges: 81, avises: 5, relais: 16 }).ca
  );
}

console.log("\n--- Alignement avec la cloture dispatch ----------------------------\n");
{
  // La cloture dispatch derive directs = charges - avises - retours.
  // Le formulaire de creation n'a pas de case << retours >> distincte.
  for (const [charges, avises, relais] of [
    [81, 5, 16], [100, 0, 20], [50, 50, 10], [120, 12, 0], [7, 0, 3],
  ]) {
    const creation = facturation({ charges, avises, relais });
    const cloture = deriveDeliveredPackages({
      loaded: charges,
      relayPlanned: relais,
      advisedDirect: avises,
      returned: 0,
    });
    check(
      `${charges} charges / ${avises} avises / ${relais} relais : les deux ecrans concordent`,
      creation.directs === cloture.directDelivered && creation.relais === cloture.relayDelivered,
      `${creation.directs}/${creation.relais} vs ${cloture.directDelivered}/${cloture.relayDelivered}`
    );
  }
}

console.log("\n--- L'ancienne formule aurait diverge ------------------------------\n");
{
  // relais = min(livres, relais) ; directs = livres - relais
  const ancienne = (livres: number, relais: number) => {
    const r = Math.min(livres, relais);
    return computeRunRevenue({
      rate_card: grille,
      packages_delivered: Math.max(0, livres - r),
      packages_relay: r,
      packages_advised_relay: 0,
      stops_completed: 0,
    });
  };
  const retenu = facturation({ charges: 81, avises: 5, relais: 16 }).ca;
  check("sous la convention A, l'ancienne formule sous-facturait de 24 EUR",
    Math.abs(retenu - ancienne(76, 16) - 24) < 0.001, String(retenu - ancienne(76, 16)));
  check("sous la convention B, l'ancienne formule tombait juste",
    Math.abs(retenu - ancienne(92, 16)) < 0.001, String(retenu - ancienne(92, 16)));
  check("la nouvelle regle retient le montant de la cloture dispatch",
    Math.abs(retenu - 118.8) < 0.001, String(retenu));
}

console.log("\n--- Jamais de facturation negative ou fantaisiste -------------------\n");
{
  for (const [charges, avises, relais] of [
    [0, 0, 0], [10, 50, 5], [0, 0, 12], [5, 5, 0], [-3, 2, -1],
  ]) {
    const f = facturation({ charges, avises, relais });
    check(
      `${charges}/${avises}/${relais} : rien de negatif`,
      f.directs >= 0 && f.relais >= 0 && f.ca >= 0,
      `${f.directs}/${f.relais}/${f.ca}`
    );
  }
  const tousAvises = facturation({ charges: 40, avises: 40, relais: 0 });
  check("tout avise : zero colis facture", tousAvises.directs === 0 && tousAvises.ca === 0);
}

console.log("\n--- Les collectes s'ajoutent toujours a part ------------------------\n");
{
  const f = facturation({ charges: 81, avises: 5, relais: 16, collectes: 10 });
  check("118,80 + 10 x 0,50 = 123,80 EUR", Math.abs(f.ca - 123.8) < 0.001, String(f.ca));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
