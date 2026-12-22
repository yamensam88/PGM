/**
 * SAUVEGARDE DES DONNEES — lecture seule.
 *
 * Pourquoi ce script existe : le code de PGM est sur ce PC et sur GitHub, mais
 * les DONNEES ne sont nulle part ailleurs que chez Supabase. Un compte
 * suspendu, une facture impayee, une fausse manoeuvre, et huit mois de
 * tournees disparaissent sans que le code n'y change rien.
 *
 * Ecrit un fichier JSON horodate par table, dans sauvegardes/<date>/.
 * Ne modifie rien. A lancer regulierement — une sauvegarde d'il y a six mois
 * ne vaut pas grand-chose.
 *
 * Les tables sont lues en SQL brut, pas par le client Prisma : le client local
 * est plus ancien que le schema et laisserait silencieusement tomber les
 * colonnes qu'il ignore. Une sauvegarde incomplete est pire qu'absente, parce
 * qu'on croit l'avoir.
 */
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };

// Decimal, BigInt et Date ne passent pas JSON.stringify sans aide.
const remplacant = (_cle, val) => {
  if (typeof val === "bigint") return val.toString();
  if (val && typeof val === "object" && typeof val.toFixed === "function" && !(val instanceof Date)) return val.toString();
  return val;
};

(async () => {
  const quand = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const dossier = path.join("sauvegardes", quand);
  fs.mkdirSync(dossier, { recursive: true });

  say("SAUVEGARDE DES DONNEES — lecture seule");
  say("================================================================");
  say(`\nDestination : ${path.resolve(dossier)}`);

  const tables = (await prisma.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name`)).map((t) => t.table_name);

  say(`Tables trouvees : ${tables.length}\n`);

  let lignesTotal = 0, octetsTotal = 0;
  const vides = [];
  for (const t of tables) {
    try {
      const lignes = await prisma.$queryRawUnsafe(`SELECT * FROM "${t}"`);
      const contenu = JSON.stringify(lignes, remplacant, 1);
      fs.writeFileSync(path.join(dossier, `${t}.json`), contenu, "utf8");
      lignesTotal += lignes.length;
      octetsTotal += Buffer.byteLength(contenu);
      if (lignes.length === 0) vides.push(t);
      else say(`   ${String(lignes.length).padStart(7)} ligne(s)  ${t}`);
    } catch (e) {
      say(`   !! ${t} : ${e.message}`);
    }
  }

  if (vides.length) say(`\n   (${vides.length} table(s) vide(s) : ${vides.join(", ")})`);

  say(`\n----------------------------------------------------------------`);
  say(`TOTAL : ${lignesTotal} lignes, ${(octetsTotal / 1048576).toFixed(1)} Mo`);
  say(`\nCette sauvegarde est un instantane. Elle ne se met pas a jour toute`);
  say(`seule : relancez ce script regulierement, et gardez une copie AILLEURS`);
  say(`que sur ce PC. Une sauvegarde qui brule avec la maison n'en est pas une.`);
  say(`\nUne sauvegarde jamais restauree n'est pas une sauvegarde : testez-la`);
  say(`une fois, sur une base vide, pour savoir combien de temps ca prend.`);
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync("sauvegarde-donnees.txt", L.join("\r\n"), "utf8");
  });
