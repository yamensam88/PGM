/**
 * LECTURE SEULE. Les colis relais sont-ils DANS les colis charges, ou a cote ?
 *
 * Les deux ecrans de cloture STOCKENT la meme convention : packages_delivered
 * = livres DIRECTS hors relais, packages_relay = relais livres. Le calcul du
 * CA est donc le meme partout : 1,50 x directs + 0,30 x relais.
 *
 * Ce qui diverge, c'est la DEDUCTION de ces deux nombres a partir de ce que
 * l'utilisateur tape :
 *
 *   App chauffeur : livres = charges - retours, PUIS relais retires des
 *                   directs. Le relais est un SOUS-ENSEMBLE du chargement.
 *                   => directs + relais + retours = charges
 *
 *   Cloture dispatch : directs = charges - avises - retours, et le relais
 *                   vient d'un champ separe saisi a la creation. Le relais
 *                   s'AJOUTE au chargement.
 *                   => directs + relais + avises + retours > charges
 *
 * Sur 100 charges / 5 retours / 20 relais : 118,50 EUR contre 148,50 EUR.
 * Si le relais est un sous-ensemble, la cloture dispatch facture 20 colis
 * deux fois : a 1,50 EUR en tant que directs, puis a 0,30 EUR en relais.
 *
 * L'invariant ci-dessous tranche, tournee par tournee.
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };

(async () => {
  const org = await p.organization.findFirst({ where: { name: { contains: "PGM" } } });
  const r = (await p.$queryRawUnsafe(`
    WITH t AS (
      SELECT COALESCE(packages_loaded,0)    AS charges,
             COALESCE(packages_delivered,0) AS directs,
             COALESCE(packages_relay,0)     AS relais,
             COALESCE(packages_returned,0)  AS retours,
             COALESCE(packages_advised,0)   AS avises,
             notes
        FROM daily_runs
       WHERE organization_id = $1::uuid AND status = 'completed'
    )
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE relais > 0)::int AS avec_relais,
           COUNT(*) FILTER (WHERE relais > 0 AND directs + relais + retours + avises = charges)::int AS sous_ensemble,
           COUNT(*) FILTER (WHERE relais > 0 AND directs + relais + retours + avises > charges)::int AS additif,
           COUNT(*) FILTER (WHERE relais > 0 AND directs + relais + retours + avises < charges)::int AS manquants,
           COUNT(*) FILTER (WHERE notes LIKE 'Détails saisis via UnifiedApp%')::int AS via_app_chauffeur,
           SUM(relais) FILTER (WHERE relais > 0)::int AS total_colis_relais
      FROM t`, org.id))[0];

  say("Tournees terminees relues        : " + r.total);
  say("  cloturees via l'app chauffeur  : " + r.via_app_chauffeur);
  say("  portant au moins un relais     : " + r.avec_relais + "  (" + (r.total_colis_relais || 0) + " colis au total)");
  say("");
  say("Sur les tournees avec relais, l'invariant directs + relais + retours + avises :");
  say("  = charges (relais COMPRIS dans le chargement) : " + r.sous_ensemble);
  say("  > charges (relais EN PLUS du chargement)      : " + r.additif);
  say("  < charges (ni l'un ni l'autre, saisie partielle) : " + r.manquants);
  say("");

  if (!r.avec_relais) {
    say("=> Aucun colis relais dans l'historique. La divergence n'a donc jamais");
    say("   coute un euro — mais elle est dans le code, et elle frappera le premier");
    say("   client qui livre en relais. C'est le moment de trancher, pas apres.");
  } else if (r.sous_ensemble >= r.additif) {
    say("=> Le relais est COMPRIS dans le chargement.");
    say("   La cloture dispatch facture donc ces colis deux fois.");
  } else {
    say("=> Le relais s'AJOUTE au chargement.");
    say("   C'est alors l'app chauffeur qui sous-facture.");
  }

  const ex = await p.$queryRawUnsafe(`
    SELECT date, packages_loaded c, packages_delivered d, packages_relay rl,
           packages_returned rt, packages_advised av, revenue_calculated ca,
           (notes LIKE 'Détails saisis via UnifiedApp%') AS app
      FROM daily_runs
     WHERE organization_id = $1::uuid AND status='completed' AND COALESCE(packages_relay,0) > 0
     ORDER BY date DESC LIMIT 10`, org.id);
  if (ex.length) {
    say("\nDix tournees avec relais, les plus recentes :");
    say("  date        charges directs relais retours avises     CA   ecran");
    ex.forEach((x) => say(`  ${new Date(x.date).toISOString().slice(0,10)}` +
      `  ${String(x.c).padStart(7)} ${String(x.d).padStart(7)} ${String(x.rl).padStart(6)}` +
      ` ${String(x.rt).padStart(7)} ${String(x.av).padStart(6)} ${Number(x.ca||0).toFixed(2).padStart(8)}` +
      `   ${x.app ? "chauffeur" : "dispatch"}`));
  }
  // --- Deuxieme verification : le prix du gasoil retenu pour les couts -------
  // Le cout carburant d'une tournee vaut litres x prix au litre. Si le prix
  // n'est pas renseigne, le code retombe sur 1,80 EUR/L. Vos 843 pleins reels
  // donnent 2,259 EUR/L : chaque litre serait alors sous-value de 25 %, et la
  // marge de chaque tournee surevaluee d'autant.
  const o = await p.$queryRawUnsafe(
    `SELECT settings_json FROM organizations WHERE id = $1::uuid`, org.id);
  const st = o[0]?.settings_json || {};
  const prix = st.fuel_price_per_liter;
  say("\n--- Prix du gasoil retenu pour les couts ---");
  if (prix == null) {
    say("  AUCUN prix renseigne : le calcul retombe sur 1,80 EUR/L par defaut.");
    say("  Mesure sur vos pleins reels : 2,259 EUR/L, soit 25 % de plus.");
    say("  => chaque tournee sous-estime son carburant d'environ un quart.");
  } else {
    const ecart = ((2.259 - Number(prix)) / 2.259) * 100;
    say(`  Prix renseigne : ${Number(prix).toFixed(3)} EUR/L`);
    say(`  Mesure sur vos 843 pleins : 2,259 EUR/L`);
    say(`  => ecart : ${ecart >= 0 ? "sous" : "sur"}-estimation de ${Math.abs(ecart).toFixed(1)} %`);
  }
  const litres = await p.$queryRawUnsafe(
    `SELECT COALESCE(SUM(liters),0)::float AS l, COALESCE(SUM(total_cost),0)::float AS c
       FROM fuel_logs WHERE organization_id = $1::uuid`, org.id);
  if (litres[0].l > 0) {
    say(`  Pleins enregistres : ${Math.round(litres[0].l).toLocaleString("fr-FR")} L pour ` +
        `${litres[0].c.toLocaleString("fr-FR", {minimumFractionDigits:2, maximumFractionDigits:2})} EUR ` +
        `(${(litres[0].c / litres[0].l).toFixed(3)} EUR/L reels)`);
  }

  await p.$disconnect();
})().catch((e) => { say("ERREUR " + e.message); process.exit(1); })
  .finally(() => fs.writeFileSync("sortie-relais.txt", L.join("\r\n"), "utf8"));
