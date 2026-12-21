/**
 * Menu : aucune entree morte.
 *
 * Pourquoi ce test existe : l'entree « Mise en route » a ete ajoutee au menu sans
 * etre declaree dans allowedPaths. Resultat, elle s'affichait grisee et ne
 * repondait pas au clic — une page livree, deployee, et inatteignable. Rien dans
 * la compilation ni dans les types ne pouvait le signaler : les deux listes vivent
 * dans le meme fichier mais ne se connaissent pas.
 *
 * Ce test les confronte : toute route interne presente dans le menu doit etre
 * ouverte a au moins un role.
 *
 * Lancer : npx tsx tests/navigation.test.ts
 */
import fs from "node:fs";
import path from "node:path";

const FILE = path.join(process.cwd(), "src", "components", "layout", "Sidebar.tsx");
const src = fs.readFileSync(FILE, "utf8");

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

/** Les href du tableau `navItems`, hors liens externes. */
function navigationHrefs(): string[] {
  const start = src.indexOf("const navItems");
  const end = src.indexOf("];", start);
  const block = src.slice(start, end);
  const out: string[] = [];
  for (const line of block.split("\n")) {
    if (/external:\s*true/.test(line)) continue;
    const m = line.match(/href:\s*"([^"]+)"/);
    if (m && m[1].startsWith("/dispatch")) out.push(m[1]);
  }
  return out;
}

/** Toutes les routes citees dans allowedPaths, tous roles confondus. */
function allowedRoutes(): Set<string> {
  const start = src.indexOf("const allowedPaths");
  const end = src.indexOf("};", start);
  const block = src.slice(start, end);
  return new Set([...block.matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

const nav = navigationHrefs();
const allowed = allowedRoutes();

check("le menu a bien ete lu", nav.length > 0, `${nav.length} entree(s) interne(s)`);
check("la table des roles a bien ete lue", allowed.size > 0, `${allowed.size} route(s)`);

const dead = nav.filter((h) => !allowed.has(h));
check(
  "aucune entree de menu n'est fermee a tous les roles",
  dead.length === 0,
  dead.length ? `absentes d'allowedPaths : ${dead.join(", ")}` : ""
);

// L'inverse : une route ouverte mais absente du menu n'est pas une erreur
// (acces direct par URL), on la signale seulement.
const orphans = [...allowed].filter((h) => h.startsWith("/dispatch") && !nav.includes(h));
if (orphans.length) {
  console.log(`ℹ️  ${orphans.length} route(s) ouverte(s) sans entree de menu : ${orphans.join(", ")}`);
}

// La mise en route doit rester accessible pendant l'essai : c'est la periode
// ou elle sert.
check(
  "la mise en route reste ouverte pendant l'essai",
  /trialAlwaysOpen[\s\S]{0,200}\/dispatch\/mise-en-route/.test(src)
);

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
