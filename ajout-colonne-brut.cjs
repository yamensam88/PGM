/**
 * ETAPE 1 sur 2 — ajoute la colonne du salaire mensuel BRUT sur les chauffeurs.
 *
 * Pourquoi un script dedie plutot que `prisma db push` :
 * cette base n'a jamais eu de table de migrations (le schema a toujours ete
 * pousse), donc `db push` compare le schema au reel et peut SUPPRIMER une
 * colonne presente en base mais absente du schema. Ici on ajoute, point.
 *
 * Idempotent : relancable sans risque.
 * Ne touche a aucune donnee existante : la colonne nait vide.
 *
 * L'etape 2 est le deploiement du code qui lit cette colonne. Dans cet ordre
 * seulement : l'inverse fait tomber l'application entiere, parce que Vercel
 * regenere le client Prisma a chaque build et reclame alors une colonne
 * inexistante a chaque requete sur les chauffeurs.
 */
const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };

(async () => {
  say("AJOUT DE LA COLONNE SALAIRE BRUT");
  say("================================================================");

  const before = await prisma.$queryRawUnsafe(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'drivers' AND column_name IN ('monthly_net_salary','monthly_gross_salary')
      ORDER BY column_name`);
  say("\nEtat avant :");
  if (before.length === 0) say("   aucune colonne de salaire (inattendu).");
  before.forEach((c) => say(`   ${c.column_name} : ${c.data_type}`));

  const deja = before.some((c) => c.column_name === "monthly_gross_salary");
  if (deja) {
    say("\n-> La colonne existe deja. Rien a faire.");
  } else {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE drivers ADD COLUMN IF NOT EXISTS monthly_gross_salary numeric(10,2)`);
    say("\n-> Colonne ajoutee.");
  }

  const after = await prisma.$queryRawUnsafe(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_name = 'drivers' AND column_name = 'monthly_gross_salary'`);
  say("\nControle apres execution :");
  if (after.length === 1) {
    say(`   monthly_gross_salary : ${after[0].data_type}, nullable=${after[0].is_nullable}`);
    say("\n   OK. Vous pouvez prevenir Claude : l'etape 2 (deploiement) peut partir.");
  } else {
    say("   !! La colonne est absente. NE PAS deployer l'etape 2.");
  }

  const remplis = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM drivers WHERE monthly_net_salary IS NOT NULL AND monthly_net_salary > 0`);
  say(`\nPour information : ${remplis[0].n} fiche(s) portent un salaire NET renseigne.`);
  say("Le brut reste a saisir fiche par fiche : il ne se deduit pas du net.");
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync("colonne-brut.txt", L.join("\r\n"), "utf8");
  });
