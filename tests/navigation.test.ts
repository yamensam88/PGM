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

const ROOT = process.cwd();
const readFileSync = fs.readFileSync;
const existsSync = fs.existsSync;
const join = path.join;

const FILE = path.join(ROOT, "src", "components", "layout", "Sidebar.tsx");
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

// ---------------------------------------------------------------------------
// Les boutons « Renseigner » de la mise en route.
// Signale le 21/12/2026 : ils renvoyaient tous vers /dispatch/runs, qui ouvre
// l'onglet Tournees. Cliquer sur « renseigner le cout d'un vehicule »
// atterrissait donc sur une liste de tournees, sans aucun champ a remplir.
// ---------------------------------------------------------------------------
{
  const readiness = readFileSync(join(ROOT, "src/lib/readiness.ts"), "utf8");
  const hrefs = [...readiness.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]);
  check("les destinations de la mise en route ont ete lues", hrefs.length >= 10, String(hrefs.length));

  // Chaque route visee doit exister sur le disque.
  const missing = hrefs.filter((h) => {
    const path = h.split("?")[0].replace(/^\//, "");
    return !existsSync(join(ROOT, "src/app", path, "page.tsx"));
  });
  check("aucune destination ne mene vers une page inexistante", missing.length === 0, missing.join(", "));

  // Les onglets cites doivent exister dans la page visee.
  const TABS: Record<string, string[]> = {
    "/dispatch/runs": ["runs", "planning", "drivers", "vehicles"],
    "/dispatch/settings": ["general", "users", "finances", "social", "security"],
  };
  const badTab = hrefs.filter((h) => {
    const [path, query] = h.split("?");
    if (!query) return false;
    const tab = new URLSearchParams(query).get("tab");
    if (!tab) return false;
    return !(TABS[path] || []).includes(tab);
  });
  check("aucun lien ne cite un onglet qui n'existe pas", badTab.length === 0, badTab.join(", "));

  // Et les pages concernees doivent vraiment lire ce parametre.
  for (const [page, file] of [
    ["/dispatch/runs", "src/app/dispatch/runs/page.tsx"],
    ["/dispatch/settings", "src/app/dispatch/settings/page.tsx"],
  ] as const) {
    if (!hrefs.some((h) => h.startsWith(page + "?tab="))) continue;
    const src = readFileSync(join(ROOT, file), "utf8");
    // Le rendu serveur ne suffit pas : le routeur de Next peut servir une
    // version mise en cache de la page, ouverte sur un autre onglet. La page
    // doit donc relire l'URL cote client — c'est ce que fait UrlTabs.
    check(`${page} ouvre bien l'onglet demande par l'URL`,
      src.includes("<UrlTabs serverValue={initialTab}"), "onglet fige au rendu serveur");
  }

  // Les etapes qui parlent de vehicules doivent ouvrir la flotte.
  const blocs = readiness.split(/\n      id: "/).slice(1);
  const vehicule = blocs.filter((b) => /^(vehicules|cout-fixe-vehicule|usure-km|forfait-km)"/.test(b));
  check("les 4 etapes vehicule sont presentes", vehicule.length === 4, String(vehicule.length));
  const mauvais = vehicule.filter((b) => !/href: "\/dispatch\/runs\?tab=vehicles"/.test(b));
  check("chaque etape vehicule ouvre l'onglet Flotte", mauvais.length === 0, String(mauvais.length));
}

// Le composant qui relit l'URL doit rester controle : s'il repassait en
// defaultValue, le bug reviendrait sans que rien ne casse visiblement.
{
  const url = readFileSync(join(ROOT, "src/components/layout/UrlTabs.tsx"), "utf8");
  check("UrlTabs pilote l'onglet en mode controle", /value=\{value\}/.test(url));
  check("UrlTabs rend la main a l'utilisateur apres son clic", /onValueChange=/.test(url));
  check("UrlTabs relit l'URL reelle du navigateur", url.includes("window.location.search"));
  check("UrlTabs ignore un onglet inconnu", url.includes("allowed.includes(asked)"));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
