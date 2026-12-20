/**
 * Regles de mot de passe.
 *
 * Contexte : un mot de passe de 2 caracteres etait accepte, et l'ecran de changement
 * de mot de passe n'etait relie a aucune action. Ces regles sont desormais partagees
 * entre le serveur et le formulaire (module sans dependance Node, importable cote client).
 *
 * Lancer : npx tsx tests/password.test.ts
 */
import { checkPasswordRules, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "../src/lib/password-rules";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const ctx = { email: "sami88", firstName: "Sami", lastName: "Radhouani", companyName: "PGM Europe" };

// Le cas qui a motive tout ceci.
check("« yk » est refusé", checkPasswordRules("yk", ctx).ok === false);
check("Un mot de passe vide est refusé", checkPasswordRules("", ctx).ok === false);
check(`Moins de ${PASSWORD_MIN_LENGTH} caractères est refusé`, checkPasswordRules("Abcdef123!", ctx).ok === false);
check(`Exactement ${PASSWORD_MIN_LENGTH} caractères est accepté`, checkPasswordRules("Tramontane42", ctx).ok === true);
check(`Au-delà de ${PASSWORD_MAX_LENGTH} caractères est refusé`, checkPasswordRules("a".repeat(PASSWORD_MAX_LENGTH + 1), ctx).ok === false);

// Suites triviales.
check("Répétition d'un seul caractère refusée", checkPasswordRules("aaaaaaaaaaaaaa", ctx).ok === false);
check("« azertyuiop1234 » refusé", checkPasswordRules("azertyuiop1234", ctx).ok === false);
check("« motdepasse2026 » refusé", checkPasswordRules("motdepasse2026", ctx).ok === false);
check("Vocabulaire métier prévisible refusé", checkPasswordRules("transport2026!", ctx).ok === false);

// Contexte personnel — la faute la plus frequente en PME.
check("Contenir son identifiant est refusé", checkPasswordRules("sami88-Dauphin", ctx).ok === false);
check("Contenir son nom est refusé", checkPasswordRules("Radhouani-2026", ctx).ok === false);
check("Contenir le nom de l'entreprise est refusé", checkPasswordRules("PGM Europe 2026x", ctx).ok === false);
check("Un fragment de moins de 4 lettres ne bloque pas", checkPasswordRules("Mirabelle-Quai7", { email: "ab" }).ok === true);

// Espaces en bordure : source classique de connexions impossibles apres copier-coller.
check("Espace en début ou fin refusé", checkPasswordRules(" Tramontane42 ", ctx).ok === false);
check("Espace interne autorisé (phrase de passe)", checkPasswordRules("cheval quai lune 7", ctx).ok === true);

// Messages exploitables.
const short = checkPasswordRules("court", ctx);
check("Le message indique la longueur requise", !short.ok && short.error.includes(String(PASSWORD_MIN_LENGTH)), !short.ok ? short.error : "");
const named = checkPasswordRules("Radhouani-2026", ctx);
check("Le message explique le refus lié au nom", !named.ok && /nom|identifiant|entreprise/i.test(named.error), !named.ok ? named.error : "");

// Sans contexte, les regles restent applicables.
check("Fonctionne sans contexte fourni", checkPasswordRules("Tramontane42").ok === true);

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
