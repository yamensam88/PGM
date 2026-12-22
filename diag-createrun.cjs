/**
 * LECTURE SEULE. Quelle formule a reellement produit le CA enregistre ?
 *
 * Trois ecrans ecrivent le CA d'une tournee. Deux appliquent la meme regle
 * (les relais s'AJOUTENT au chargement). Le troisieme, le formulaire
 * << Creer une Nouvelle Tournee >>, PRELEVE les relais sur les colis livres :
 *
 *     relais factures = min(livres, relais)
 *     directs         = livres - relais factures
 *
 * Si ce formulaire a servi, des tournees de la base portent un CA calcule
 * avec cette seconde formule. Ce script le mesure, tournee par tournee, en
 * recalculant les deux CA possibles et en les confrontant au CA enregistre.
 *
 * Aucune ecriture. Aucune modification. Lecture seule.
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (x) => Number(x).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";

(async () => {
  const org = await p.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); await p.$disconnect(); return; }

  // Grille tarifaire effective : celle de la tournee, sinon la premiere du client.
  const rows = await p.$queryRawUnsafe(`
    SELECT r.id,
           r.date,
           COALESCE(r.packages_loaded,0)        AS charges,
           COALESCE(r.packages_delivered,0)     AS directs,
           COALESCE(r.packages_relay,0)         AS relais,
           COALESCE(r.packages_advised,0)       AS avises,
           COALESCE(r.packages_returned,0)      AS retours,
           COALESCE(r.stops_completed,0)        AS collectes,
           COALESCE(r.revenue_calculated,0)     AS ca,
           COALESCE(rc.base_daily_flat,0)       AS forfait,
           COALESCE(rc.unit_price_stop,0)       AS px_stop,
           COALESCE(rc.unit_price_package,0)    AS px_colis,
           COALESCE(rc.bonus_relay_point,0)     AS px_relais
      FROM daily_runs r
      LEFT JOIN rate_cards rc
        ON rc.id = COALESCE(
             r.rate_card_id,
             (SELECT rc2.id FROM rate_cards rc2
               WHERE rc2.client_id = r.client_id
                 AND rc2.organization_id = r.organization_id
               ORDER BY rc2.created_at ASC LIMIT 1)
           )
     WHERE r.organization_id = $1::uuid
       AND r.status = 'completed'
       AND COALESCE(r.packages_relay,0) > 0
     ORDER BY r.date ASC
  `, org.id);

  const c2 = (x) => Math.round(Number(x) * 100) / 100;

  let additif = 0, preleve = 0, lesDeux = 0, niLUn = 0, sansGrille = 0;
  const ecarts = [];
  const exemples = [];

  for (const r of rows) {
    const px = { f: Number(r.forfait), s: Number(r.px_stop), c: Number(r.px_colis), rel: Number(r.px_relais) };
    if (px.c === 0 && px.rel === 0 && px.f === 0 && px.s === 0) { sansGrille++; continue; }

    const ca = c2(r.ca);
    const collectes = Number(r.collectes);
    const directs = Number(r.directs);
    const relais = Number(r.relais);

    // Formule A — les relais s'ajoutent (cloture dispatch, finishRun, updateRun)
    const caAdditif = c2(px.f + px.s * collectes + px.c * directs + px.rel * relais);

    // Formule B — les relais sont preleves sur les livres (createRun)
    const relaisFactures = Math.min(directs, relais);
    const directsNets = Math.max(0, directs - relaisFactures);
    const caPreleve = c2(px.f + px.s * collectes + px.c * directsNets + px.rel * relaisFactures);

    const okA = Math.abs(caAdditif - ca) < 0.02;
    const okB = Math.abs(caPreleve - ca) < 0.02;

    if (okA && okB) lesDeux++;
    else if (okA) additif++;
    else if (okB) {
      preleve++;
      if (exemples.length < 8) {
        exemples.push(`    ${new Date(r.date).toISOString().slice(0, 10)}  ${directs} livres / ${relais} relais  ->  CA enregistre ${eur(ca)}  (additif aurait donne ${eur(caAdditif)})`);
      }
      ecarts.push(caAdditif - ca);
    } else {
      niLUn++;
      if (ecarts.length < 400) ecarts.push(0);
    }
  }

  say("");
  say("=================================================================");
  say("  QUELLE FORMULE A PRODUIT LE CA ENREGISTRE ?");
  say("=================================================================");
  say("");
  say(`  Tournees terminees portant des relais : ${rows.length}`);
  say(`  Sans grille tarifaire exploitable     : ${sansGrille}`);
  say("");
  say(`  Compatibles avec LES DEUX formules    : ${lesDeux}   (relais = 0 facture identique)`);
  say(`  Formule ADDITIVE seule                : ${additif}`);
  say(`  Formule PRELEVEE seule  (createRun)   : ${preleve}`);
  say(`  Aucune des deux                       : ${niLUn}`);
  say("");

  if (preleve > 0) {
    const manque = ecarts.filter((x) => x > 0).reduce((a, b) => a + b, 0);
    say("  --- Tournees calculees avec la formule PRELEVEE -----------------");
    say("");
    exemples.forEach((e) => say(e));
    say("");
    say(`  Sous-facturation cumulee si la regle additive est la bonne : ${eur(manque)}`);
    say("");
  } else {
    say("  Aucune tournee n'a ete calculee avec la formule prelevee.");
    say("  Le formulaire de creation n'a jamais servi a clore une tournee");
    say("  portant des relais, ou il a toujours ete corrige ensuite.");
    say("");
  }

  say("=================================================================");
  say("");
  say("  LECTURE SEULE — rien n'a ete modifie.");
  say("");

  fs.writeFileSync("diag-createrun.txt", L.join("\n"), "utf8");
  say("  Rapport ecrit dans : diag-createrun.txt");
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
