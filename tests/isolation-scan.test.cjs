/**
 * Barriere d'isolation entre espaces clients — verification de TOUT le code.
 *
 * tests/isolation.test.ts verifie UN scenario : un compte A ne lit pas
 * l'organisation B. C'est necessaire et insuffisant. Il y a plus de deux cents
 * requetes en base dans ce projet ; il suffit qu'UNE SEULE oublie son filtre
 * par organisation pour qu'un client lise les couts d'un concurrent. Ce n'est
 * pas un bug, c'est la fin de l'entreprise, et les CGV engagent dessus.
 *
 * Ce controle relit donc la source entiere et exige que chaque requete soit
 * dans l'un de ces deux cas :
 *
 *   1. elle porte un filtre par organisation, visible dans sa fonction ;
 *   2. elle est explicitement marquee << isolation-ok : raison >>.
 *
 * Le second cas est legitime et necessaire — l'authentification cherche un
 * utilisateur par e-mail avant toute session, une tache planifiee balaie tous
 * les espaces par nature, le Super Admin est transversal par conception. Mais
 * il doit etre ECRIT. Une exception tacite est indistinguable d'un oubli ;
 * une exception motivee se relit en dix secondes.
 *
 * Ce test echoue a chaque nouvelle requete non filtree et non justifiee. C'est
 * sa raison d'etre : il doit gener.
 */
const fs = require("fs");
const path = require("path");

const RACINE = path.join(process.cwd(), "src");
// On suit aussi les appels faits sur le client de transaction (tx.), invisibles
// sinon : c'est precisement la ou se font les ecritures en lot.
const APPEL = /\b(?:prisma|tx)\.(\$queryRaw\w*|\$executeRaw\w*|[a-zA-Z]+)\s*\.?\s*(findMany|findFirst|findUnique|findUniqueOrThrow|count|aggregate|groupBy|update|updateMany|upsert|delete|deleteMany|create|createMany)?\(/g;

/** Requetes qui ne portent jamais de filtre : elles ecrivent ou lisent par id unique. */
const SANS_FILTRE = new Set(["create", "createMany"]);

/** Fenetre de contexte autour de l'appel, en lignes. */
const AVANT = 30;
const APRES = 12;

const MARQUEUR = /isolation-ok/;
const PORTE = /organization_id|organizationId|orgId|where:\s*\{\s*id:/;

function fichiers(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...fichiers(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const manquants = [];
let total = 0;

for (const f of fichiers(RACINE)) {
  const lignes = fs.readFileSync(f, "utf8").split(/\r?\n/);
  for (let i = 0; i < lignes.length; i++) {
    APPEL.lastIndex = 0;
    let m;
    while ((m = APPEL.exec(lignes[i])) !== null) {
      const operation = m[2] || "";
      if (SANS_FILTRE.has(operation)) continue;
      if (m[1].startsWith("$")) {
        // Les requetes SQL brutes portent leur filtre dans le texte SQL.
        const sql = lignes.slice(i, Math.min(lignes.length, i + APRES)).join("\n");
        total++;
        if (!PORTE.test(sql) && !MARQUEUR.test(sql)) {
          manquants.push(`${path.relative(process.cwd(), f)}:${i + 1}  (SQL brut)`);
        }
        continue;
      }
      total++;
      const contexte = lignes
        .slice(Math.max(0, i - AVANT), Math.min(lignes.length, i + APRES))
        .join("\n");
      if (!PORTE.test(contexte) && !MARQUEUR.test(contexte)) {
        manquants.push(`${path.relative(process.cwd(), f)}:${i + 1}  ${lignes[i].trim().slice(0, 90)}`);
      }
    }
  }
}

console.log(`Requetes en base relues : ${total}`);
console.log("");
if (manquants.length) {
  console.log(`❌ ${manquants.length} requete(s) sans filtre par organisation ni justification :`);
  manquants.forEach((x) => console.log("   - " + x));
  console.log("");
  console.log("   Ajoutez le filtre, ou si l'acces transversal est voulu, une ligne");
  console.log("   de commentaire << isolation-ok : raison >> juste au-dessus.");
  process.exit(1);
}
console.log(`✅ Les ${total} requetes portent un filtre par organisation ou une justification ecrite.`);
