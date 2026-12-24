/**
 * Ajoute la colonne unit_price_km a la table rate_cards.
 *
 * POURQUOI UN SCRIPT, ET PAS `prisma db push`.
 *
 * Ce projet n'a pas de table de migrations : le schema a toujours ete pousse
 * avec `db push`, qui compare le schema au contenu reel de la base et SUPPRIME
 * ce qui ne figure pas dans le schema. Sur une base de production portant
 * 2 500 tournees, c'est un risque qu'on ne prend pas pour une colonne.
 *
 * Ce script ne fait qu'ajouter. Il ne supprime rien, ne modifie aucune ligne
 * existante, et peut etre relance sans effet (IF NOT EXISTS).
 *
 * A LANCER AVANT LE DEPLOIEMENT. Le code deploye lira cette colonne : si elle
 * n'existe pas encore, chaque requete sur les grilles tarifaires echouerait.
 */
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

(async () => {
  console.log("");
  console.log("=================================================================");
  console.log("  AJOUT DE LA COLONNE unit_price_km (prix au kilometre)");
  console.log("=================================================================");
  console.log("");

  const avant = await p.$queryRawUnsafe(`
    SELECT column_name FROM information_schema.columns
     WHERE table_name = 'rate_cards' AND column_name = 'unit_price_km'
  `);
  if (avant.length > 0) {
    console.log("  La colonne existe deja. Rien a faire.");
    console.log("");
    await p.$disconnect();
    return;
  }

  console.log("  Ajout en cours...");
  await p.$executeRawUnsafe(`
    ALTER TABLE rate_cards
      ADD COLUMN IF NOT EXISTS unit_price_km NUMERIC(10,2) DEFAULT 0
  `);

  const apres = await p.$queryRawUnsafe(`
    SELECT column_name, data_type, column_default
      FROM information_schema.columns
     WHERE table_name = 'rate_cards' AND column_name = 'unit_price_km'
  `);

  const grilles = await p.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM rate_cards`);

  console.log("");
  if (apres.length === 1) {
    console.log("  OK — colonne creee :", apres[0].column_name, "(", apres[0].data_type, ", defaut", apres[0].column_default, ")");
    console.log(`  ${grilles[0].n} grille(s) tarifaire(s) existante(s), toutes a 0,00 EUR/km.`);
    console.log("  Aucune facturation n'est modifiee : un prix au kilometre nul");
    console.log("  n'ajoute rien au chiffre d'affaires.");
  } else {
    console.log("  ECHEC : la colonne n'a pas ete creee. Ne deployez pas.");
    process.exitCode = 1;
  }
  console.log("");
  console.log("=================================================================");
  console.log("");
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
