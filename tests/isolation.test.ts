/**
 * ISOLATION MULTI-CLIENTS — controle statique de toutes les requetes Prisma.
 *
 * Pourquoi ce test existe : PGM heberge dans UNE base les couts de revient, les
 * grilles tarifaires et les fiches de personnel d'entreprises concurrentes. Une
 * requete qui oublie organization_id ne plante pas : elle renvoie simplement les
 * donnees de tout le monde. C'est silencieux, et c'est la fin commerciale.
 *
 * Ce que le test prouve : chaque lecture ou ecriture multi-tenant porte un filtre
 * d'organisation. Ce qu'il ne prouve pas : que la valeur passee soit la bonne
 * (cela, seule une relecture humaine ou un test d'integration le montre).
 *
 * Lancer : npx tsx tests/isolation.test.ts
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "src");

/** Modeles portant organization_id dans prisma/schema.prisma. */
const TENANT_MODELS = new Set([
  "aiReport", "client", "dailyRun", "driver", "eventsLog", "financialEntry",
  "fuelLog", "hrDocument", "hrEvent", "incident", "internalMessage",
  "maintenanceLog", "rateCard", "sessionLog", "user", "vehicle", "zone",
]);

/** Operations qui DOIVENT etre filtrees par organisation. */
const SCOPED_OPS = new Set([
  "findMany", "findFirst", "count", "aggregate", "groupBy",
  "updateMany", "deleteMany",
]);

/**
 * findUnique / update / delete ciblent une cle primaire : le filtre d'organisation
 * ne peut pas y figurer (Prisma n'accepte qu'un champ unique). Ils sont exclus du
 * controle automatique et listes a part : ils doivent etre precedes d'une
 * verification d'appartenance, ce qu'un test statique ne peut pas prouver.
 */
const PK_OPS = new Set(["findUnique", "findUniqueOrThrow", "update", "delete", "upsert"]);

/** Marqueur explicite pour une requete volontairement globale (super-admin). */
const OPT_OUT = "isolation-ok";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Extrait le bloc { ... } equilibre qui suit l'appel, pour y chercher le filtre. */
function callArgs(src: string, from: number): string {
  let i = src.indexOf("(", from);
  if (i === -1) return "";
  let depth = 0;
  const start = i;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start);
}

/**
 * Le filtre est-il present ?
 *
 * Beaucoup d'appels passent `where: whereClause`, un objet construit plus haut.
 * Un controle qui ne lirait que les arguments litteraux signalerait a tort ces
 * appels-la. On suit donc la variable : si `where` est un identifiant, on cherche
 * ses affectations dans le fichier et on verifie qu'au moins une pose le filtre.
 */
function porteLeFiltre(src: string, name: string): boolean {
  // declaration (const x = { ... }) et affectations ulterieures (x.organization_id = ...,
  // Object.assign(x, ...), x = { ...x, organization_id })
  const decl = new RegExp(
    `(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*([\\s\\S]{0,900}?)(?:;|\\n\\s*(?:const|let|var|return|if|for|await))`
  );
  const d = src.match(decl);
  if (d && /organization/i.test(d[1])) return true;

  const assign = new RegExp(`${name}\\s*(?:\\.|\\[['"\`])organization`, "i");
  return assign.test(src);
}

function isScoped(src: string, args: string): boolean {
  if (/organization/i.test(args)) return true;

  // L'argument entier est une variable : prisma.driver.findMany(ou).
  const direct = args.match(/^\(\s*([A-Za-z_$][\w$]*)\s*\)$/);
  if (direct && porteLeFiltre(src, direct[1])) return true;

  // Une variable est etalee dans l'objet : { ...ou, select: ... } ou bien
  // where: { ...ou, date: ... }. C'est la forme employee par l'export et par
  // les agregats carburant, et elle etait signalee a tort : dix-huit appels
  // parfaitement filtres faisaient echouer ce controle. Un test de securite qui
  // crie au loup finit par ne plus etre lu — c'est la pire issue pour celui-ci.
  for (const m of args.matchAll(/\.\.\.\s*([A-Za-z_$][\w$]*)/g)) {
    if (porteLeFiltre(src, m[1])) return true;
  }

  const ref = args.match(/where\s*:\s*([A-Za-z_$][\w$]*)\s*[,}]/);
  if (ref && porteLeFiltre(src, ref[1])) return true;

  return false;
}

const CALL = /prisma\s*\.\s*([a-zA-Z]+)\s*\.\s*([a-zA-Z]+)\s*\(/g;

let passed = 0;
const failures: string[] = [];
const pkCalls: string[] = [];
let scanned = 0;
let checked = 0;

function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const offenders: string[] = [];

for (const file of walk(ROOT)) {
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes("prisma.")) continue;
  scanned++;
  const rel = path.relative(process.cwd(), file);

  CALL.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CALL.exec(src))) {
    const [, model, op] = m;
    if (!TENANT_MODELS.has(model)) continue;

    const line = src.slice(0, m.index).split("\n").length;
    const where = `${rel}:${line} prisma.${model}.${op}`;

    if (PK_OPS.has(op)) { pkCalls.push(where); continue; }
    if (!SCOPED_OPS.has(op)) continue;

    const args = callArgs(src, m.index + m[0].length - 1);
    // Fenetre de contexte : la ligne de l'appel et les deux precedentes, pour y
    // trouver un commentaire d'exemption.
    const before = src.slice(Math.max(0, m.index - 220), m.index);
    if (before.includes(OPT_OUT) || args.includes(OPT_OUT)) { checked++; continue; }

    checked++;
    if (isScoped(src, args)) continue;
    offenders.push(where);
  }
}

check(`des fichiers utilisant Prisma ont ete analyses`, scanned > 0, `${scanned} fichier(s)`);
check(`des requetes multi-tenant ont ete analysees`, checked > 0, `${checked} requete(s)`);
check(
  "toute requete multi-tenant filtre par organisation",
  offenders.length === 0,
  offenders.length ? `\n     ` + offenders.join(`\n     `) : ""
);

// Les modeles de la liste doivent correspondre au schema : si une table gagne
// organization_id sans etre ajoutee ici, le controle la laisserait passer.
const schema = fs.readFileSync(path.join(process.cwd(), "prisma", "schema.prisma"), "utf8");
const declared = new Set<string>();
for (const block of schema.split(/\nmodel\s+/).slice(1)) {
  const name = block.split(/[\s{]/)[0];
  const body = block.slice(block.indexOf("{"), block.indexOf("\n}"));
  if (/\borganization_id\b/.test(body)) {
    declared.add(name.charAt(0).toLowerCase() + name.slice(1));
  }
}
const missing = [...declared].filter((d) => !TENANT_MODELS.has(d));
check(
  "la liste des modeles multi-tenant est a jour avec le schema",
  missing.length === 0,
  missing.length ? `absents de TENANT_MODELS : ${missing.join(", ")}` : ""
);

console.log("");
console.log(`ℹ️  ${pkCalls.length} appel(s) par cle primaire (findUnique / update / delete) ne peuvent pas`);
console.log(`   porter de filtre d'organisation. Ils doivent etre precedes d'une verification`);
console.log(`   d'appartenance : ce test ne peut pas le prouver, une relecture le doit.`);

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
