/**
 * L'essai gratuit : ce qu'il promet, ce qu'il ouvre.
 *
 * Deux choses sont verrouillees ici.
 *
 * 1. LA DUREE EST ANNONCEE A HUIT ENDROITS ET ENGAGE CONTRACTUELLEMENT.
 *    L'article 2 des CGV la cite en toutes lettres. Si une page la reecrit en
 *    dur, l'application promet une duree et en applique une autre — et c'est le
 *    texte signe par le client qui fait foi, pas le code.
 *
 * 2. L'ESSAI DOIT LAISSER SAISIR SES PROPRES DONNEES.
 *    Clients et grilles tarifaires ne se creent qu'aux Parametres, et une
 *    tournee exige un client. Fermer les Parametres pendant l'essai rendait
 *    donc l'essai inerte : aucune tournee creable, tableau de bord a 0 EUR,
 *    et les plafonds de volume jamais atteints. Le garde-fou contre l'usage
 *    gratuit, ce sont les plafonds — pas l'impossibilite de saisir.
 */
import fs from "fs";
import path from "path";
import { TRIAL_DURATION_DAYS, TRIAL_LIMITS, joursEnLettres } from "../src/lib/plans";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const ROOT = process.cwd();
const lire = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

console.log("\n--- La duree est une source unique ---------------------------------\n");
{
  check("la duree est un entier positif", Number.isInteger(TRIAL_DURATION_DAYS) && TRIAL_DURATION_DAYS > 0, String(TRIAL_DURATION_DAYS));
  check("elle s'ecrit aussi en lettres", joursEnLettres().length > 1, joursEnLettres());
  check("cinq -> « cinq »", joursEnLettres(5) === "cinq", joursEnLettres(5));
  check("une valeur hors table retombe sur le chiffre", joursEnLettres(99) === "99", joursEnLettres(99));
}

console.log("\n--- Aucune page ne reecrit la duree en dur -------------------------\n");
{
  // On balaie tout le code applicatif : une duree ecrite en dur ne peut etre
  // detectee autrement, et c'est exactement ainsi qu'une promesse se desaligne.
  const exts = new Set([".ts", ".tsx"]);
  const fichiers: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
      else if (exts.has(path.extname(e.name))) fichiers.push(p);
    }
  };
  walk(path.join(ROOT, "src"));

  // « 30 jours » (conservation des donnees) et « 7 jours » d'une fenetre
  // glissante d'erreurs n'ont rien a voir avec l'essai : on ne retient qu'une
  // duree citee a cote du mot « essai » ou « gratuit ».
  const coupables: string[] = [];
  for (const f of fichiers) {
    const src = fs.readFileSync(f, "utf8");
    const lignes = src.split("\n");
    lignes.forEach((l, i) => {
      if (!/\b\d+\s*jours?\b/.test(l)) return;
      if (!/essai|gratuit/i.test(l)) return;
      if (/TRIAL_DURATION_DAYS/.test(l)) return;
      if (/\b30\s*jours?\b/.test(l)) return; // conservation apres essai
      coupables.push(`${path.relative(ROOT, f)}:${i + 1}  ${l.trim().slice(0, 90)}`);
    });
  }
  check("aucune duree d'essai ecrite en dur", coupables.length === 0,
    coupables.length ? "\n     " + coupables.join("\n     ") : "");
}

console.log("\n--- Les CGV citent la constante ------------------------------------\n");
{
  const cgv = lire("src/app/(legal)/cgv/page.tsx");
  check("l'article 2 lit TRIAL_DURATION_DAYS", cgv.includes("{TRIAL_DURATION_DAYS}"));
  check("et la duree en toutes lettres", cgv.includes("joursEnLettres()"));
  check("plus aucune mention de « sept (7) »", !cgv.includes("sept (7)"));
}
{
  const legal = lire("src/lib/legal.ts");
  const m = legal.match(/LEGAL_LAST_UPDATED = "(\d{4}-\d{2}-\d{2})"/);
  check("la version des CGV est datee", !!m, String(m));
  // Toute modification du contenu des CGV doit faire avancer cette date :
  // sans cela, deux clients ayant accepte des textes differents porteraient
  // la meme reference de consentement.
  check("elle a avance apres la refonte de l'article 2",
    !!m && m[1] >= "2026-12-24", m ? m[1] : "?");
}

console.log("\n--- L'essai laisse saisir ses propres donnees -----------------------\n");
{
  const settings = lire("src/app/dispatch/settings/page.tsx");
  check("la page ne se ferme plus entierement pendant l'essai",
    settings.includes('acces === "bloque"') && settings.includes("const enEssai"));
  check("elle n'ouvre que l'onglet Tarifs & Couts",
    settings.includes('enEssai ? ["finances"]'));
  check("les autres onglets ne sont pas rendus du tout",
    (settings.match(/\{!enEssai && \(<>/g) || []).length === 2,
    String((settings.match(/\{!enEssai && \(<>/g) || []).length));

  const sidebar = lire("src/components/layout/Sidebar.tsx");
  check("les Parametres sont atteignables depuis le menu pendant l'essai",
    /trialAlwaysOpen = \[[^\]]*"\/dispatch\/settings"/.test(sidebar));
}
{
  const access = lire("src/lib/access.ts");
  check("sectionAccess distingue essai et blocage",
    access.includes('"essai"') && access.includes('"bloque"'));
  check("isSectionBlocked reste le garde des autres pages",
    access.includes("export async function isSectionBlocked"));
}

console.log("\n--- Ce qui reste ferme pendant l'essai, et c'est voulu --------------\n");
{
  // Le simulateur d'appel d'offres, la reprise retroactive et le diagnostic de
  // marge se consomment en une seule utilisation : quelqu'un pourrait chiffrer
  // son appel d'offres puis repartir sans jamais payer. Ces pages gardent le
  // garde tout ou rien.
  for (const p of [
    "src/app/dispatch/retroactive/page.tsx",
    "src/app/dispatch/direction/page.tsx",
  ]) {
    check(`${path.basename(path.dirname(p))} reste ferme pendant l'essai`,
      lire(p).includes("isSectionBlocked"));
  }
}

console.log("\n--- Le RH, lui, est ouvert pendant l'essai --------------------------\n");
{
  // Decision du 24/12/2026 : un transporteur evalue PGM sur son exploitation ET
  // sur sa paie. Lui fermer le RH, c'est lui cacher la moitie de ce qu'il achete.
  const hr = lire("src/app/dispatch/hr/page.tsx");
  check("la page RH ne se ferme plus qu'aux non-abonnes",
    hr.includes("sectionAccess") && hr.includes('=== "bloque"'));
  check("elle n'utilise plus le garde tout ou rien", !hr.includes("isSectionBlocked"));

  const sidebar = lire("src/components/layout/Sidebar.tsx");
  check("le RH est atteignable depuis le menu pendant l'essai",
    /trialAlwaysOpen = \[[^\]]*"\/dispatch\/hr"/.test(sidebar));
}

console.log("\n--- Les plafonds font le travail d'anti-resquille -------------------\n");
{
  check("un seul vehicule pendant l'essai", TRIAL_LIMITS.vehicles === 1, String(TRIAL_LIMITS.vehicles));
  check("quinze tournees au plus", TRIAL_LIMITS.runs === 15, String(TRIAL_LIMITS.runs));
  check("assez de tournees pour voir une marge sur la duree de l'essai",
    TRIAL_LIMITS.runs >= TRIAL_DURATION_DAYS, `${TRIAL_LIMITS.runs} pour ${TRIAL_DURATION_DAYS} jours`);
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
