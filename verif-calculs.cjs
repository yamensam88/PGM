/**
 * verif-calculs.cjs — VERIFICATION DE LA CHAINE DE CALCUL, EN LECTURE SEULE.
 *
 * On ne relit pas le code : on recalcule depuis les donnees brutes et on compare
 * a ce qui est stocke. Toute divergence est un endroit ou l'ecran ment.
 *
 * Rien n'est modifie. Resultat dans verif-calculs.txt
 */
const fs = require("fs");
const out = [];
const say = (s = "") => { out.push(s); console.log(s); };
const n = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const eur = (v) => n(v).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";

// Jours ouvres = tous sauf dimanche (les feries sont ignores ici, approximation
// volontaire : on ne veut reperer que les anomalies franches).
const isSunday = (d) => new Date(d).getUTCDay() === 0;

(async () => {
  let prisma;
  try { const { PrismaClient } = require("@prisma/client"); prisma = new PrismaClient(); }
  catch (e) { say("Prisma indisponible : " + e.message); return; }
  const q = (sql, ...p) => prisma.$queryRawUnsafe(sql, ...p);

  say("VERIFICATION DE LA CHAINE DE CALCUL — " + new Date().toISOString());
  say("=".repeat(70));

  // ---------------------------------------------------------------- 1. marge
  say("\n1. INVARIANT DE MARGE PAR TOURNEE");
  say("   marge_nette doit valoir CA - cout chauffeur - cout vehicule - carburant");
  try {
    const r = await q(`
      SELECT COUNT(*)::int AS total,
        SUM(CASE WHEN ABS(COALESCE(margin_net,0)
              - (COALESCE(revenue_calculated,0) - COALESCE(cost_driver,0) - COALESCE(cost_vehicle,0) - COALESCE(cost_fuel,0))) > 0.011
            THEN 1 ELSE 0 END)::int AS faux,
        COALESCE(SUM(COALESCE(margin_net,0)
              - (COALESCE(revenue_calculated,0) - COALESCE(cost_driver,0) - COALESCE(cost_vehicle,0) - COALESCE(cost_fuel,0))),0)::float AS ecart
      FROM daily_runs WHERE status = 'completed'`);
    const t = r[0];
    say(`   ${n(t.total)} tournees cloturees, ${n(t.faux)} incoherentes, ecart cumule ${eur(t.ecart)}`);
    if (n(t.faux) > 0) {
      const ex = await q(`
        SELECT date::text AS d, revenue_calculated::float AS ca, cost_driver::float AS cd,
               cost_vehicle::float AS cv, cost_fuel::float AS cf, margin_net::float AS m
        FROM daily_runs WHERE status='completed'
          AND ABS(COALESCE(margin_net,0) - (COALESCE(revenue_calculated,0)-COALESCE(cost_driver,0)-COALESCE(cost_vehicle,0)-COALESCE(cost_fuel,0))) > 0.011
        ORDER BY date DESC LIMIT 5`);
      ex.forEach((x) => say(`      ${x.d} : ${n(x.ca)} - ${n(x.cd)} - ${n(x.cv)} - ${n(x.cf)} = ${(n(x.ca)-n(x.cd)-n(x.cv)-n(x.cf)).toFixed(2)}, stocke ${n(x.m).toFixed(2)}`));
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  // ------------------------------------------------------------------- 2. CA
  say("\n2. INVARIANT DE CHIFFRE D'AFFAIRES");
  say("   CA doit valoir forfait + prix_colis x livres + prix_relais x relais + prix_collecte x arrets");
  try {
    const r = await q(`
      SELECT COUNT(*)::int AS total,
        SUM(CASE WHEN ABS(COALESCE(r.revenue_calculated,0) - (
              COALESCE(rc.base_daily_flat,0)
            + COALESCE(rc.unit_price_package,0) * COALESCE(r.packages_delivered,0)
            + COALESCE(rc.bonus_relay_point,0) * GREATEST(0, COALESCE(r.packages_relay,0) - COALESCE(r.packages_advised_relay,0))
            + COALESCE(rc.unit_price_stop,0) * COALESCE(r.stops_completed,0))) > 0.011
          THEN 1 ELSE 0 END)::int AS faux,
        COALESCE(SUM(COALESCE(r.revenue_calculated,0) - (
              COALESCE(rc.base_daily_flat,0)
            + COALESCE(rc.unit_price_package,0) * COALESCE(r.packages_delivered,0)
            + COALESCE(rc.bonus_relay_point,0) * GREATEST(0, COALESCE(r.packages_relay,0) - COALESCE(r.packages_advised_relay,0))
            + COALESCE(rc.unit_price_stop,0) * COALESCE(r.stops_completed,0))),0)::float AS ecart
      FROM daily_runs r JOIN rate_cards rc ON rc.id = r.rate_card_id
      WHERE r.status='completed'`);
    const t = r[0];
    say(`   ${n(t.total)} tournees avec grille, ${n(t.faux)} incoherentes, ecart cumule ${eur(t.ecart)}`);
    if (n(t.faux) > 0) {
      const mois = await q(`
        SELECT to_char(date,'YYYY-MM') AS mois, COUNT(*)::int AS c,
               COALESCE(SUM(r.revenue_calculated - (
                  COALESCE(rc.base_daily_flat,0)
                + COALESCE(rc.unit_price_package,0)*COALESCE(r.packages_delivered,0)
                + COALESCE(rc.bonus_relay_point,0)*GREATEST(0,COALESCE(r.packages_relay,0)-COALESCE(r.packages_advised_relay,0))
                + COALESCE(rc.unit_price_stop,0)*COALESCE(r.stops_completed,0))),0)::float AS ecart
        FROM daily_runs r JOIN rate_cards rc ON rc.id=r.rate_card_id
        WHERE r.status='completed'
          AND ABS(r.revenue_calculated - (
                  COALESCE(rc.base_daily_flat,0)
                + COALESCE(rc.unit_price_package,0)*COALESCE(r.packages_delivered,0)
                + COALESCE(rc.bonus_relay_point,0)*GREATEST(0,COALESCE(r.packages_relay,0)-COALESCE(r.packages_advised_relay,0))
                + COALESCE(rc.unit_price_stop,0)*COALESCE(r.stops_completed,0))) > 0.011
        GROUP BY 1 ORDER BY 1`);
      mois.forEach((m) => say(`      ${m.mois} : ${n(m.c)} tournees, ecart ${eur(m.ecart)}`));
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  // ------------------------------------------------- 3. base flotte en double
  say("\n3. BASE FLOTTE CHARGEE DEUX FOIS LE MEME JOUR");
  say("   Le loyer quotidien ne doit etre impute qu'a UNE tournee par vehicule et par jour.");
  try {
    const r = await q(`
      SELECT r.vehicle_id, r.date::text AS d, COUNT(*)::int AS tournees,
             SUM(CASE WHEN COALESCE(r.cost_vehicle,0) > 0 THEN 1 ELSE 0 END)::int AS avec_cout,
             v.plate_number,
             ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33)::float AS base_jour,
             SUM(COALESCE(r.cost_vehicle,0))::float AS cout_total
      FROM daily_runs r JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.status='completed'
      GROUP BY r.vehicle_id, r.date, v.plate_number, v.fixed_monthly_cost, v.rental_monthly_cost, v.insurance_monthly_cost
      HAVING COUNT(*) > 1`);
    const suspects = r.filter((x) => n(x.cout_total) > n(x.base_jour) * 1.5 && n(x.base_jour) > 0);
    say(`   ${r.length} couple(s) vehicule/jour avec plusieurs tournees ; ${suspects.length} au cout superieur a 1,5 x la base`);
    suspects.slice(0, 5).forEach((x) =>
      say(`      ${x.d} ${x.plate_number} : ${n(x.tournees)} tournees, base/jour ${n(x.base_jour).toFixed(2)}, impute ${n(x.cout_total).toFixed(2)}`));
  } catch (e) { say("   ERREUR : " + e.message); }

  // ------------------------------------------------------- 4. dimanches/feries
  say("\n4. BASE FLOTTE IMPUTEE UN DIMANCHE");
  say("   Les charges fixes sont lissees sur les jours ouvres : un dimanche ne doit rien absorber.");
  try {
    const r = await q(`
      SELECT r.date::text AS d, v.plate_number, COALESCE(r.cost_vehicle,0)::float AS cv,
             ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33)::float AS base_jour
      FROM daily_runs r JOIN vehicles v ON v.id=r.vehicle_id
      WHERE r.status='completed' AND EXTRACT(DOW FROM r.date) = 0 AND COALESCE(r.cost_vehicle,0) > 0`);
    const charges = r.filter((x) => n(x.cv) >= n(x.base_jour) * 0.9 && n(x.base_jour) > 0);
    say(`   ${r.length} tournee(s) du dimanche avec un cout vehicule ; ${charges.length} semblent porter la base complete`);
    charges.slice(0, 5).forEach((x) => say(`      ${x.d} ${x.plate_number} : cout ${n(x.cv).toFixed(2)} pour une base de ${n(x.base_jour).toFixed(2)}`));
  } catch (e) { say("   ERREUR : " + e.message); }

  // ------------------------------------------------------- 5. cout chauffeur
  say("\n5. COUT CHAUFFEUR COHERENT AVEC SON MODE DE REMUNERATION");
  try {
    const r = await q(`
      SELECT d.pay_mode, COUNT(*)::int AS tournees,
             AVG(COALESCE(r.cost_driver,0))::float AS moyenne,
             MIN(COALESCE(r.cost_driver,0))::float AS mini,
             MAX(COALESCE(r.cost_driver,0))::float AS maxi,
             AVG(COALESCE(d.daily_base_cost,0))::float AS forfait_fiche
      FROM daily_runs r JOIN drivers d ON d.id = r.driver_id
      WHERE r.status='completed' GROUP BY 1`);
    r.forEach((x) => say(`   ${x.pay_mode || "(non defini)"} : ${n(x.tournees)} tournees, cout moyen ${n(x.moyenne).toFixed(2)} (de ${n(x.mini).toFixed(2)} a ${n(x.maxi).toFixed(2)}), forfait moyen en fiche ${n(x.forfait_fiche).toFixed(2)}`));
    const zero = await q(`SELECT COUNT(*)::int AS c FROM daily_runs WHERE status='completed' AND COALESCE(cost_driver,0) = 0`);
    say(`   Tournees cloturees SANS cout chauffeur : ${n(zero[0].c)}`);
  } catch (e) { say("   ERREUR : " + e.message); }

  // ----------------------------------------------------------- 6. aberrations
  say("\n6. VALEURS ABERRANTES");
  try {
    const a = await q(`SELECT COUNT(*)::int AS c FROM daily_runs WHERE status='completed' AND COALESCE(revenue_calculated,0) = 0 AND COALESCE(packages_delivered,0) > 0`);
    say(`   Tournees livrant des colis pour un CA nul : ${n(a[0].c)}`);
    const b = await q(`SELECT COUNT(*)::int AS c FROM daily_runs WHERE status='completed' AND rate_card_id IS NULL`);
    say(`   Tournees cloturees sans grille tarifaire : ${n(b[0].c)}`);
    const c = await q(`SELECT COUNT(*)::int AS c FROM daily_runs WHERE status='completed' AND COALESCE(km_end,0) < COALESCE(km_start,0)`);
    say(`   Tournees au kilometrage decroissant : ${n(c[0].c)}`);
    const d = await q(`SELECT COUNT(*)::int AS c FROM daily_runs WHERE status='completed' AND COALESCE(packages_delivered,0)+COALESCE(packages_advised,0)+COALESCE(packages_returned,0) > COALESCE(packages_loaded,0)`);
    say(`   Tournees ou livres+avises+retours depasse les charges : ${n(d[0].c)}`);
  } catch (e) { say("   ERREUR : " + e.message); }

  // -------------------------------------------------------------- 7. agregat
  say("\n7. AGREGAT SUR TOUT L'HISTORIQUE");
  try {
    const r = await q(`
      SELECT COALESCE(SUM(revenue_calculated),0)::float AS ca,
             COALESCE(SUM(cost_driver),0)::float AS cd,
             COALESCE(SUM(cost_vehicle),0)::float AS cv,
             COALESCE(SUM(cost_fuel),0)::float AS cf,
             COALESCE(SUM(margin_net),0)::float AS marge
      FROM daily_runs WHERE status='completed'`);
    const t = r[0];
    const calc = n(t.ca) - n(t.cd) - n(t.cv) - n(t.cf);
    say(`   CA                  ${eur(t.ca)}`);
    say(`   - chauffeurs        ${eur(t.cd)}`);
    say(`   - vehicules         ${eur(t.cv)}`);
    say(`   - carburant         ${eur(t.cf)}`);
    say(`   = marge recalculee  ${eur(calc)}`);
    say(`     marge stockee     ${eur(t.marge)}`);
    say(`     ecart             ${eur(calc - n(t.marge))}`);
    say("");
    say("   Rappel : cette marge est AVANT structure, vehicules et chauffeurs a l'arret,");
    say("   entretien, casse, primes et penalites, que le tableau de bord soustrait ensuite.");
  } catch (e) { say("   ERREUR : " + e.message); }

  say("\n" + "=".repeat(70));
  await prisma.$disconnect();
  fs.writeFileSync("verif-calculs.txt", out.join("\n"), "utf8");
  say("Ecrit dans verif-calculs.txt");
})();
