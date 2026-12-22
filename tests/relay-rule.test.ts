/**
 * L'auto-verification de la regle des relais.
 *
 * Ce controle est la reponse a une faute reelle : la regle de facturation des
 * relais a ete etablie sur les donnees d'UNE entreprise, puis codee en dur pour
 * toutes. Ces tests verrouillent le comportement attendu chez un client qui
 * travaille autrement — c'est-a-dire le cas pour lequel le controle existe.
 */
import {
  auditRelayRule,
  MIN_RUNS_FOR_RELAY_RULE,
  RULE_CONFIDENCE,
  type RelayRunObservation,
} from "../src/lib/relay-rule";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

/** Tournee dont les relais S'AJOUTENT : directs + avises + retours = charges. */
const additive = (relay = 16): RelayRunObservation =>
  ({ loaded: 81, direct: 76, advised: 5, returned: 0, relay });

/** Tournee dont les relais sont PRELEVES : directs + relais + avises + retours = charges. */
const deducted = (relay = 16): RelayRunObservation =>
  ({ loaded: 81, direct: 60, advised: 5, returned: 0, relay });

const many = (f: (i: number) => RelayRunObservation, k: number) =>
  Array.from({ length: k }, (_, i) => f(i));

console.log("\n--- Le cas reel : 1 157 tournees additives -------------------------\n");
{
  const a = auditRelayRule(many(() => additive(), 100));
  check("verdict conforme", a.verdict === "conforme", a.verdict);
  check("100 tournees examinees", a.examined === 100, String(a.examined));
  check("aucune action demandee", a.action === null);
  check("le message cite le nombre de tournees", a.message.includes("100"));
}

console.log("\n--- Le client qui travaille a l'envers ------------------------------\n");
{
  const a = auditRelayRule(many(() => deducted(), 60));
  check("verdict contraire", a.verdict === "contraire", a.verdict);
  check("une action est proposee", typeof a.action === "string" && a.action.length > 20);
  check("le message parle de surfacturation", a.message.toLowerCase().includes("surfactur"));
  check("il ne dit jamais que c'est une fraude",
    !/vol|fraude|détourn|triche/i.test(a.message + " " + (a.action ?? "")));
  check("il n'ordonne pas de changer le calcul tout seul",
    (a.action ?? "").includes("ne peut pas l'être automatiquement"));
}

console.log("\n--- Le silence quand l'echantillon est trop maigre -------------------\n");
{
  for (const k of [1, 5, MIN_RUNS_FOR_RELAY_RULE - 1]) {
    const a = auditRelayRule(many(() => deducted(), k));
    check(`${k} tournee(s) : verdict insuffisant`, a.verdict === "insuffisant", a.verdict);
    check(`${k} tournee(s) : aucune action`, a.action === null);
  }
  const a = auditRelayRule(many(() => deducted(), MIN_RUNS_FOR_RELAY_RULE));
  check(`${MIN_RUNS_FOR_RELAY_RULE} tournees : le seuil est atteint`, a.verdict === "contraire", a.verdict);
}

console.log("\n--- Pas de relais du tout -------------------------------------------\n");
{
  const a = auditRelayRule(many(() => ({ loaded: 80, direct: 75, advised: 5, returned: 0, relay: 0 }), 200));
  check("verdict sans-relais", a.verdict === "sans-relais", a.verdict);
  check("rien d'examine", a.examined === 0);
  check("aucune part calculee", a.share === null);
}

console.log("\n--- Saisies incoherentes ---------------------------------------------\n");
{
  const melange = [...many(() => additive(), 20), ...many(() => deducted(), 20)];
  const a = auditRelayRule(melange);
  check("verdict incoherent", a.verdict === "incoherent", a.verdict);
  check("les deux familles sont comptees", a.additive === 20 && a.deducted === 20);
  check("l'action porte sur la convention de saisie",
    (a.action ?? "").toLowerCase().includes("convention"));
}
{
  // Que du bruit : aucune identite ne tient.
  const bruit = many((i) => ({ loaded: 100, direct: 50 + i, advised: 2, returned: 1, relay: 10 }), 40);
  const a = auditRelayRule(bruit);
  check("du bruit pur ne produit aucune regle", a.verdict === "incoherent", a.verdict);
  check("tout est classe en << ni l'un ni l'autre >>", a.neither >= 35, String(a.neither));
}

console.log("\n--- Le seuil de confiance --------------------------------------------\n");
{
  // 90 additives, 10 prelevees : exactement le seuil.
  const a = auditRelayRule([...many(() => additive(), 90), ...many(() => deducted(), 10)]);
  check("90 % suffit a etablir la regle", a.verdict === "conforme", a.verdict);
  check("la part est bien de 0,90", Math.abs((a.share ?? 0) - RULE_CONFIDENCE) < 0.001, String(a.share));

  // 89 / 11 : on ne conclut plus.
  const b = auditRelayRule([...many(() => additive(), 89), ...many(() => deducted(), 11)]);
  check("89 % ne suffit plus", b.verdict === "incoherent", b.verdict);
}

console.log("\n--- Donnees partielles ou absurdes ------------------------------------\n");
{
  const a = auditRelayRule([
    ...many(() => additive(), 30),
    ...many(() => ({ loaded: null, direct: 10, advised: 0, returned: 0, relay: 5 }), 10),
    ...many(() => ({ loaded: 50, direct: "45", advised: null, returned: "5", relay: 4 }), 5),
  ] as RelayRunObservation[]);
  check("les tournees sans chargement sont ignorees", a.examined === 35, String(a.examined));
  check("une chaine est lue comme un nombre", a.additive === 35, String(a.additive));
  check("verdict conforme", a.verdict === "conforme", a.verdict);
}
{
  const a = auditRelayRule([]);
  check("liste vide : sans-relais, sans plantage", a.verdict === "sans-relais");
}
{
  const a = auditRelayRule(many(() => ({ loaded: -5, direct: -3, advised: 0, returned: 0, relay: -2 }), 50));
  check("des valeurs negatives n'etablissent aucune regle", a.verdict === "sans-relais", a.verdict);
}

console.log("\n--- Les deux identites ne peuvent pas etre vraies ensemble ------------\n");
{
  // Si relais > 0, sortis = charges et sortis + relais = charges s'excluent.
  const a = auditRelayRule(many(() => additive(16), 50));
  check("une tournee ne vote qu'une fois", a.additive + a.deducted + a.neither === a.examined);
  check("elle ne compte pas dans les deux", a.deducted === 0);
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
