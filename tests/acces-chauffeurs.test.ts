/** Acces des chauffeurs. Lancer : npx tsx tests/acces-chauffeurs.test.ts */
import fs from "node:fs";
import { IDENTIFIANT_VALIDE, genererMotDePasse, normaliserIdentifiant, prefixeMotDePasse, proposerIdentifiant } from "../src/lib/acces-chauffeurs";
import { checkPasswordRules } from "../src/lib/password-rules";
let ok = 0; const rates: string[] = [];
const check = (n: string, v: boolean) => { if (v) { ok++; console.log("✅ " + n); } else { rates.push(n); console.log("❌ " + n); } };
check("identifiant propose", proposerIdentifiant("Cartigny", "ngba") === "cartigny.ngba" && proposerIdentifiant("Le Gôff", "NGBA") === "legoff.ngba" && proposerIdentifiant("El-Hassar", "ngba") === "el-hassar.ngba");
check("majuscule et espace du telephone corriges", normaliserIdentifiant(" Cartigny.ngba ") === "cartigny.ngba");
check("identifiants invalides refuses", !IDENTIFIANT_VALIDE.test("a") && !IDENTIFIANT_VALIDE.test("a b.ngba") && !IDENTIFIANT_VALIDE.test("x@y.fr") && IDENTIFIANT_VALIDE.test("moulin.ngba"));
check("prefixe du mot de passe", prefixeMotDePasse("moulin.ngba") === "NGBA" && prefixeMotDePasse("x@chauffeur.transportos.com") === "PGM" && prefixeMotDePasse("sami88") === "PGM");
const l = Array.from({ length: 500 }, () => genererMotDePasse("NGBA"));
check("mots de passe : format, tous differents, acceptes par la politique", l.every((m) => /^NGBA-\d{4}-\d{4}$/.test(m) && checkPasswordRules(m, { email: "moulin.ngba", lastName: "moulin" }).ok) && new Set(l).size === 500);
const lire = (f: string) => fs.readFileSync(f, "utf8");
check("actions reservees a la Direction", (lire("src/lib/acces-actions.ts").match(/requireDirection\(\)/g) || []).length === 2);
for (const p of ["", "/incidents", "/profile", "/deliveries"]) check(`espace chauffeur${p} : fiche retrouvee par le compte, pas par l'e-mail`, !/email: session\.user\.email/.test(lire(`src/app/driver${p}/page.tsx`)));
if (rates.length) { console.log(`❌ ${rates.length} ECHEC(S)`); process.exit(1); }
console.log(`✅ TOUS LES TESTS PASSENT (${ok})`);
