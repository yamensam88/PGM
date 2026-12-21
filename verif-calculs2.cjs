/** Charges fixes et carburant : ce qui est stocke contre ce qui est affiche. Lecture seule. */
const fs = require("fs");
const out = []; const say = (s="") => { out.push(s); console.log(s); };
const n = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
(async () => {
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  const q = (s, ...p) => prisma.$queryRawUnsafe(s, ...p);
  say("CHARGES FIXES ET CARBURANT — " + new Date().toISOString());
  say("=".repeat(70));

  const POSTES = ["cost_rent","cost_office_salaries","cost_admin_vehicles","cost_software","cost_insurances","cost_fees","cost_others"];

  say("\nA. CHARGES FIXES : la somme des postes est-elle egale au total utilise ?");
  try {
    const r = await q(`SELECT name, settings_json FROM organizations ORDER BY created_at LIMIT 3`);
    for (const o of r) {
      const js = o.settings_json || {};
      const somme = POSTES.reduce((a,k)=>a+n(js[k]),0);
      const total = n(js.monthly_total_fixed_costs);
      say(`   « ${o.name} »`);
      POSTES.forEach((k) => { if (n(js[k])) say(`      ${k} : ${n(js[k]).toFixed(2)}`); });
      say(`      somme des postes      : ${somme.toFixed(2)} EUR/mois`);
      say(`      monthly_total_fixed_costs (UTILISE PAR LE CALCUL) : ${total.toFixed(2)} EUR/mois`);
      say(`      ecart : ${(total - somme).toFixed(2)} EUR/mois, soit ${((total-somme)*12).toFixed(2)} EUR/an`);
      const rc = js.real_costs || {};
      if (Object.keys(rc).length) {
        const sr = POSTES.reduce((a,k)=>a+n(rc[k]),0);
        say(`      « vrais couts » du Cockpit Direction : ${sr.toFixed(2)} EUR/mois (jeu SEPARE)`);
      } else {
        say(`      « vrais couts » du Cockpit Direction : non renseignes`);
      }
      say(`      carburant : ${n(js.fuel_price_per_liter).toFixed(2)} EUR/L, ${n(js.fuel_price_per_km).toFixed(2)} EUR/km`);
      say("");
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  say("B. CARBURANT : d'ou vient le cout ?");
  try {
    const a = await q(`SELECT COUNT(*)::int AS total,
        SUM(CASE WHEN COALESCE(cost_fuel,0) > 0 THEN 1 ELSE 0 END)::int AS avec_cout,
        SUM(CASE WHEN COALESCE(fuel_consumed_liters,0) > 0 THEN 1 ELSE 0 END)::int AS avec_litres,
        COALESCE(SUM(cost_fuel),0)::float AS cout_total,
        COALESCE(SUM(fuel_consumed_liters),0)::float AS litres_total,
        COALESCE(SUM(GREATEST(0, COALESCE(km_end,0)-COALESCE(km_start,0))),0)::int AS km_total
      FROM daily_runs WHERE status='completed'`);
    const t = a[0];
    say(`   ${n(t.total)} tournees cloturees`);
    say(`   dont ${n(t.avec_cout)} avec un cout carburant (${(100*n(t.avec_cout)/n(t.total)).toFixed(1)} %)`);
    say(`   dont ${n(t.avec_litres)} avec des litres saisis`);
    say(`   Total : ${n(t.cout_total).toFixed(2)} EUR pour ${n(t.litres_total).toFixed(0)} L et ${n(t.km_total)} km`);
    if (n(t.litres_total) > 0) say(`   Prix moyen reel au litre : ${(n(t.cout_total)/n(t.litres_total)).toFixed(3)} EUR/L`);
    if (n(t.km_total) > 0) {
      say(`   Cout reel au km : ${(n(t.cout_total)/n(t.km_total)).toFixed(3)} EUR/km`);
      say(`   (a comparer au « cout estime carburant/km » saisi en Parametres)`);
      const conso = n(t.litres_total)/n(t.km_total)*100;
      say(`   Consommation moyenne : ${conso.toFixed(2)} L/100 km`);
    }
    say(`   ${n(t.total) - n(t.avec_cout)} tournees portent un cout carburant NUL : leur marge du jour`);
    say(`   est surestimee, et celle du jour du plein sous-estimee.`);
  } catch (e) { say("   ERREUR : " + e.message); }

  say("\n" + "=".repeat(70));
  await prisma.$disconnect();
  fs.writeFileSync("verif-calculs2.txt", out.join("\n"), "utf8");
})();
