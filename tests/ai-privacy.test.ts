/**
 * Test de non-regression : aucune identite de salarie ne doit partir vers l'IA tierce.
 *
 * Bug d'origine : les rapports « Directeur Technique IA » et « Synthese executive »
 * envoyaient a l'API Google Gemini les noms et prenoms des chauffeurs.
 *
 * Lancer : npx tsx tests/ai-privacy.test.ts
 */
import { pseudonymize } from "../src/lib/ai-privacy";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const runs = [
  { id: "9a897c27-aaaa-bbbb", run_code: "R-101", status: "in_progress", productivity_index: 0.3, margin_net: -121,
    driver: { first_name: "Jerome", last_name: "Guedes" } },
  { id: "8a5fe2a2-cccc-dddd", run_code: "R-102", status: "in_progress", productivity_index: 0.4, margin_net: -110,
    driver: { first_name: "Bryan", last_name: "Gimenez", email: "bryan@exemple.fr", phone: "0600000000" } },
  { id: "7b5fe2a2-eeee-ffff", run_code: "R-103", status: "in_progress", productivity_index: 0.2, margin_net: -99,
    driver: { first_name: "Jerome", last_name: "Guedes" } },
];

const safe = pseudonymize(runs);
const json = JSON.stringify(safe.data);

for (const secret of ["Jerome", "Guedes", "Bryan", "Gimenez", "bryan@exemple.fr", "0600000000", "9a897c27-aaaa-bbbb"]) {
  check(`Aucune fuite de « ${secret} » dans le payload`, !json.toLowerCase().includes(secret.toLowerCase()));
}

const t1 = (safe.data as any)[0].driver.first_name;
const t2 = (safe.data as any)[1].driver.first_name;
const t3 = (safe.data as any)[2].driver.first_name;
check("Un meme chauffeur recoit toujours le meme jeton", t1 === t3, `${t1} vs ${t3}`);
check("Deux chauffeurs differents recoivent des jetons differents", t1 !== t2);

const reply = `- ${t1} cumule deux tournees a faible productivite.\n- ${t2} est a surveiller.`;
const restored = safe.restore(reply);
check("Les vrais noms sont restitues a l'utilisateur", restored.includes("Jerome Guedes") && restored.includes("Bryan Gimenez"), restored);

// Piege classique : « Chauffeur 1 » ne doit pas ecraser le debut de « Chauffeur 10 ».
const many = Array.from({ length: 12 }, (_, i) => ({ driver: { first_name: "Prenom" + i, last_name: "Nom" + i } }));
const s2 = pseudonymize(many);
const r2 = s2.restore("Chauffeur 1, Chauffeur 10 et Chauffeur 12 sont concernes.");
check("Pas de collision entre Chauffeur 1, 10 et 12", r2.includes("Prenom0 Nom0") && r2.includes("Prenom9 Nom9") && r2.includes("Prenom11 Nom11"), r2);

// Les chiffres doivent rester intacts : c'est tout l'interet de l'analyse.
check("Les montants ne sont pas alteres", json.includes("-121") && json.includes("0.3"));

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
