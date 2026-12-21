/** Deuxieme passe : les trois anomalies trouvees. Lecture seule. */
const fs = require("fs");
const out = []; const say = (s="") => { out.push(s); console.log(s); };
const n = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
(async () => {
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  const q = (s, ...p) => prisma.$queryRawUnsafe(s, ...p);
  say("DEUXIEME PASSE — " + new Date().toISOString());
  say("=".repeat(70));

  // A. 2534 tournees sans grille : le CA est-il recalculable via la grille du CLIENT ?
  say("\nA. TOURNEES SANS GRILLE RATTACHEE : le CA est-il reproductible ?");
  try {
    const nbCartes = await q(`SELECT c.name, COUNT(rc.id)::int AS grilles
      FROM clients c LEFT JOIN rate_cards rc ON rc.client_id = c.id GROUP BY 1 ORDER BY 2 DESC`);
    nbCartes.forEach((x) => say(`   client « ${x.name} » : ${n(x.grilles)} grille(s)`));

    const r = await q(`
      WITH g AS (
        SELECT DISTINCT ON (client_id) client_id, base_daily_flat, unit_price_package,
               bonus_relay_point, unit_price_stop
        FROM rate_cards WHERE COALESCE(status,'active')='active' ORDER BY client_id, created_at DESC
      )
      SELECT COUNT(*)::int AS total,
        SUM(CASE WHEN ABS(COALESCE(r.revenue_calculated,0) - (
              COALESCE(g.base_daily_flat,0)
            + COALESCE(g.unit_price_package,0)*COALESCE(r.packages_delivered,0)
            + COALESCE(g.bonus_relay_point,0)*GREATEST(0,COALESCE(r.packages_relay,0)-COALESCE(r.packages_advised_relay,0))
            + COALESCE(g.unit_price_stop,0)*COALESCE(r.stops_completed,0))) > 0.011 THEN 1 ELSE 0 END)::int AS faux
      FROM daily_runs r JOIN g ON g.client_id = r.client_id
      WHERE r.status='completed' AND r.rate_card_id IS NULL`);
    say(`   ${n(r[0].total)} tournees sans grille rattachee mais avec un client ayant une grille active`);
    say(`   dont ${n(r[0].faux)} dont le CA ne correspond PAS a cette grille`);
  } catch (e) { say("   ERREUR : " + e.message); }

  // B. 367 tournees sans cout chauffeur
  say("\nB. TOURNEES CLOTUREES SANS COUT CHAUFFEUR");
  try {
    const r = await q(`
      SELECT COALESCE(d.first_name||' '||d.last_name,'(sans chauffeur)') AS qui,
             COALESCE(d.pay_mode,'?') AS mode,
             COALESCE(d.daily_base_cost,0)::float AS forfait,
             COALESCE(d.status,'?') AS statut,
             COUNT(*)::int AS tournees,
             MIN(r.date)::text AS debut, MAX(r.date)::text AS fin
      FROM daily_runs r LEFT JOIN drivers d ON d.id = r.driver_id
      WHERE r.status='completed' AND COALESCE(r.cost_driver,0)=0
      GROUP BY 1,2,3,4 ORDER BY 5 DESC LIMIT 12`);
    r.forEach((x) => say(`   ${x.qui} [${x.mode}, forfait ${n(x.forfait).toFixed(2)}, ${x.statut}] : ${n(x.tournees)} tournees, ${x.debut} -> ${x.fin}`));
    const ca = await q(`SELECT COALESCE(SUM(revenue_calculated),0)::float AS ca FROM daily_runs WHERE status='completed' AND COALESCE(cost_driver,0)=0`);
    say(`   CA porte par ces tournees : ${n(ca[0].ca).toFixed(2)} EUR, sans aucun cout chauffeur en face.`);
  } catch (e) { say("   ERREUR : " + e.message); }

  // C. Base flotte doublee : que contient cost_vehicle ?
  say("\nC. COUT VEHICULE ANORMALEMENT ELEVE (flotte 100 % louee : variable au km force a 0)");
  try {
    const r = await q(`
      SELECT v.plate_number, r.date::text AS d, COUNT(*)::int AS tournees,
        SUM(COALESCE(r.cost_vehicle,0))::float AS impute,
        ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33)::float AS base,
        SUM(GREATEST(0,COALESCE(r.km_end,0)-COALESCE(r.km_start,0)))::int AS km,
        COALESCE(v.monthly_km_limit,0)::int AS plafond_km,
        COALESCE(v.extra_km_cost,0)::float AS cout_km_sup
      FROM daily_runs r JOIN vehicles v ON v.id=r.vehicle_id
      WHERE r.status='completed'
      GROUP BY v.plate_number, r.date, v.fixed_monthly_cost, v.rental_monthly_cost, v.insurance_monthly_cost, v.monthly_km_limit, v.extra_km_cost
      HAVING SUM(COALESCE(r.cost_vehicle,0)) > ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33) * 1.5
      ORDER BY 4 DESC LIMIT 8`);
    r.forEach((x) => say(`   ${x.d} ${x.plate_number} : ${n(x.tournees)} tournee(s), base ${n(x.base).toFixed(2)}, impute ${n(x.impute).toFixed(2)}, ${n(x.km)} km (plafond ${n(x.plafond_km)}, km sup ${n(x.cout_km_sup)})`));
    const tot = await q(`
      SELECT COUNT(*)::int AS c, COALESCE(SUM(exces),0)::float AS exces FROM (
        SELECT SUM(COALESCE(r.cost_vehicle,0)) - ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33) AS exces
        FROM daily_runs r JOIN vehicles v ON v.id=r.vehicle_id WHERE r.status='completed'
        GROUP BY r.vehicle_id, r.date, v.fixed_monthly_cost, v.rental_monthly_cost, v.insurance_monthly_cost
        HAVING SUM(COALESCE(r.cost_vehicle,0)) > ((COALESCE(v.fixed_monthly_cost,0)+COALESCE(v.rental_monthly_cost,0)+COALESCE(v.insurance_monthly_cost,0))/25.33) * 1.01
      ) t`);
    say(`   Total : ${n(tot[0].c)} couple(s) vehicule/jour au-dessus de la base, exces cumule ${n(tot[0].exces).toFixed(2)} EUR`);
  } catch (e) { say("   ERREUR : " + e.message); }

  // D. Charges fixes vs marge : ordre de grandeur
  say("\nD. ORDRE DE GRANDEUR SUR LA PERIODE COUVERTE");
  try {
    const r = await q(`SELECT MIN(date)::text AS debut, MAX(date)::text AS fin, COUNT(*)::int AS c,
      COALESCE(SUM(revenue_calculated),0)::float AS ca, COALESCE(SUM(margin_net),0)::float AS marge
      FROM daily_runs WHERE status='completed'`);
    const t = r[0];
    const mois = (new Date(t.fin) - new Date(t.debut)) / (1000*3600*24*30.4);
    say(`   Periode : ${t.debut} -> ${t.fin} (~${mois.toFixed(1)} mois), ${n(t.c)} tournees`);
    say(`   CA ${n(t.ca).toFixed(0)} EUR, soit ~${(n(t.ca)/mois).toFixed(0)} EUR/mois`);
    say(`   Marge tournees ${n(t.marge).toFixed(0)} EUR, soit ~${(n(t.marge)/mois).toFixed(0)} EUR/mois`);
    const s = await q(`SELECT settings_json FROM organizations WHERE id = (SELECT organization_id FROM daily_runs WHERE status='completed' LIMIT 1)`);
    const js = s[0]?.settings_json || {};
    const rc = js.real_costs || {};
    const fixe = ["cost_rent","cost_office_salaries","cost_admin_vehicles","cost_software","cost_insurances","cost_fees","cost_others"].reduce((a,k)=>a+n(rc[k]),0)
                 || n(js.monthly_total_fixed_costs);
    say(`   Charges fixes declarees : ${fixe.toFixed(0)} EUR/mois`);
    say(`   => resultat apres structure : ~${((n(t.marge)/mois) - fixe).toFixed(0)} EUR/mois`);
  } catch (e) { say("   ERREUR : " + e.message); }

  say("\n" + "=".repeat(70));
  await prisma.$disconnect();
  fs.writeFileSync("verif-calculs2.txt", out.join("\n"), "utf8");
})();
