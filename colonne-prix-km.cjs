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
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

// La trace est ecrite dans un fichier : c'est elle qui autorise le deploiement.
// Deployer un code qui lit une colonne absente ferait tomber toutes les
// requetes sur les grilles tarifaires.
const L = [];
const dire = (s) => { L.push(s); console.log(s); };

(async () => {
  dire("");
  dire("=================================================================");
  dire("  AJOUT DE LA COLONNE unit_price_km (prix au kilometre)");
  dire("=================================================================");
  dire("");

  const avant = await p.$queryRawUnsafe(`
    SELECT column_name FROM information_schema.columns
     WHERE table_name = 'rate_cards' AND column_name = 'unit_price_km'
  `);
  if (avant.length > 0) {
    dire("  La colonne existe deja. Rien a faire.");
    dire("");
    dire("  VERDICT : PRETE — le deploiement peut avoir lieu.");
    fs.writeFileSync("colonne-prix-km.txt", L.join("\n"), "utf8");
    await p.$disconnect();
    return;
  }

  dire("  Ajout en cours...");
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

  dire("");
  if (apres.length === 1) {
    dire("  OK — colonne creee :", apres[0].column_name, "(", apres[0].data_type, ", defaut", apres[0].column_default, ")");
    dire(`  ${grilles[0].n} grille(s) tarifaire(s) existante(s), toutes a 0,00 EUR/km.`);
    dire("  Aucune facturation n'est modifiee : un prix au kilometre nul");
    dire("  n'ajoute rien au chiffre d'affaires.");
  } else {
    dire("  ECHEC : la colonne n'a pas ete creee. Ne deployez pas.");
    process.exitCode = 1;
  }
  dire("");
  dire(apres.length === 1 ? "  VERDICT : PRETE — le deploiement peut avoir lieu." : "  VERDICT : ABSENTE — ne deployez pas.");
  dire("=================================================================");
  dire("");
  fs.writeFileSync("colonne-prix-km.txt", L.join("\n"), "utf8");
  dire("  Rapport ecrit dans : colonne-prix-km.txt");
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
