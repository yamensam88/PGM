/**
 * etat-des-lieux.cjs — CONTROLE EN LECTURE SEULE de ce qui reste ouvert.
 * N'ecrit rien en base. Resultat dans etat-des-lieux.txt
 */
const fs = require("fs");
const out = [];
const say = (s = "") => { out.push(s); console.log(s); };

(async () => {
  let prisma;
  try {
    const { PrismaClient } = require("@prisma/client");
    prisma = new PrismaClient();
  } catch (e) { say("Prisma indisponible : " + e.message); return; }

  const q = (sql) => prisma.$queryRawUnsafe(sql);
  const n = (v) => Number(v ?? 0);

  say("ETAT DES LIEUX — " + new Date().toISOString());
  say("=".repeat(62));

  // 1. Migration de coherence appliquee ?
  try {
    const m = await q(`SELECT migration_name, finished_at FROM _prisma_migrations
                       WHERE migration_name LIKE '%coherence_statut%' ORDER BY started_at DESC LIMIT 1`);
    say("\n1. MIGRATION DE COHERENCE");
    say(m.length ? `   APPLIQUEE le ${m[0].finished_at}` : "   NON APPLIQUEE");
  } catch (e) { say("\n1. MIGRATION : " + e.message); }

  // 2. Fiches CDI + Independant
  try {
    const r = await q(`SELECT COUNT(*)::int AS c FROM drivers
      WHERE worker_type = 'independant' AND employment_type IN ('CDI','CDD','Interim','Apprentissage')`);
    say("\n2. FICHES CONTRADICTOIRES (CDI + Independant)");
    say(`   ${n(r[0].c)} fiche(s)`);
  } catch (e) { say("\n2. FICHES : " + e.message); }

  // 3. Cout kilometrique des vehicules
  try {
    const r = await q(`SELECT COUNT(*)::int AS total,
      SUM(CASE WHEN COALESCE(internal_cost_per_km,0) = 0 THEN 1 ELSE 0 END)::int AS zero
      FROM vehicles WHERE status = 'active'`);
    say("\n3. COUT USURE / KM");
    say(`   ${n(r[0].zero)} vehicule(s) actif(s) a 0 EUR/km sur ${n(r[0].total)}`);
  } catch (e) { say("\n3. COUT/KM : " + e.message); }

  // 4. Les 40 tournees d'avril au CA incoherent
  try {
    const r = await q(`SELECT COUNT(*)::int AS c, COALESCE(SUM(ABS(ecart)),0)::float AS tot FROM (
        SELECT r.id,
          r.revenue - (
            COALESCE(rc.daily_rate,0)
            + COALESCE(rc.price_per_stop,0) * COALESCE(r.stops_completed,0)
            + COALESCE(rc.price_per_package,0) * COALESCE(r.packages_delivered,0)
            + COALESCE(rc.price_relay_bonus,0) * GREATEST(0, COALESCE(r.packages_relay,0) - COALESCE(r.packages_advised_relay,0))
          ) AS ecart
        FROM daily_runs r
        LEFT JOIN rate_cards rc ON rc.id = r.rate_card_id
        WHERE r.status = 'completed' AND r.rate_card_id IS NOT NULL
      ) t WHERE ABS(ecart) > 0.01`);
    say("\n4. CHIFFRE D'AFFAIRES INCOHERENT");
    say(`   ${n(r[0].c)} tournee(s), ecart cumule ${n(r[0].tot).toFixed(2)} EUR`);
  } catch (e) { say("\n4. CA : " + e.message); }

  // 5. Organisations et comptes de test
  try {
    const r = await q(`SELECT name, subscription_status FROM organizations ORDER BY created_at`);
    say("\n5. ORGANISATIONS EN BASE");
    r.forEach((o) => say(`   - ${o.name}  [${o.subscription_status || "sans statut"}]`));
    const e = await q(`SELECT COUNT(*)::int AS c FROM drivers WHERE email LIKE '%transportos.com'`);
    say(`   ${n(e[0].c)} chauffeur(s) en @chauffeur.transportos.com`);
  } catch (e) { say("\n5. ORGS : " + e.message); }

  // 6. Identifiants qui ne sont pas des e-mails (reinitialisation impossible)
  try {
    const r = await q(`SELECT COUNT(*)::int AS c FROM users WHERE email NOT LIKE '%@%'`);
    const tot = await q(`SELECT COUNT(*)::int AS c FROM users`);
    say("\n6. REINITIALISATION DE MOT DE PASSE");
    say(`   ${n(r[0].c)} compte(s) sur ${n(tot[0].c)} dont l'identifiant n'est pas un e-mail`);
  } catch (e) { say("\n6. IDENTIFIANTS : " + e.message); }

  // 7. Salaires renseignes (sans eux, aucune retenue n'est proposee)
  try {
    const r = await q(`SELECT COUNT(*)::int AS total,
      SUM(CASE WHEN COALESCE(monthly_gross_salary,0) = 0 THEN 1 ELSE 0 END)::int AS vide
      FROM drivers WHERE status = 'active' AND worker_type <> 'independant'`);
    say("\n7. SALAIRE MENSUEL RENSEIGNE");
    say(`   ${n(r[0].vide)} salarie(s) actif(s) sans salaire sur ${n(r[0].total)}`);
  } catch (e) { say("\n7. SALAIRES : " + e.message); }

  // 8. Abonnements
  try {
    const r = await q(`SELECT subscription_plan, subscription_status, COUNT(*)::int AS c
                       FROM organizations GROUP BY 1,2`);
    say("\n8. ABONNEMENTS");
    r.forEach((x) => say(`   ${x.subscription_plan || "(vide)"} / ${x.subscription_status || "(vide)"} : ${n(x.c)}`));
  } catch (e) { say("\n8. ABONNEMENTS : " + e.message); }


  // 9. Historique d'entretien : le cout usure/km est-il CALCULABLE ?
  try {
    const tot = await q(`SELECT COUNT(*)::int AS lignes, COALESCE(SUM(cost),0)::float AS cout,
                                MIN(service_date)::text AS debut, MAX(service_date)::text AS fin
                         FROM maintenance_logs`);
    say("\n9. HISTORIQUE D'ENTRETIEN (pour calculer le cout usure/km)");
    say(`   ${n(tot[0].lignes)} ligne(s), ${n(tot[0].cout).toFixed(2)} EUR, du ${tot[0].debut || "?"} au ${tot[0].fin || "?"}`);
    if (n(tot[0].lignes) > 0) {
      const parType = await q(`SELECT maintenance_type, COUNT(*)::int AS c, COALESCE(SUM(cost),0)::float AS cout
                               FROM maintenance_logs GROUP BY 1 ORDER BY 3 DESC`);
      parType.forEach((t) => say(`      ${t.maintenance_type} : ${n(t.c)} x, ${n(t.cout).toFixed(2)} EUR`));
      const parVeh = await q(`SELECT v.plate_number AS plaque,
          COALESCE(SUM(m.cost),0)::float AS cout,
          (MAX(m.km_at_service) - MIN(m.km_at_service))::int AS km_couverts,
          COUNT(m.id)::int AS lignes
        FROM vehicles v LEFT JOIN maintenance_logs m ON m.vehicle_id = v.id
        WHERE v.status = 'active' GROUP BY 1 ORDER BY 2 DESC`);
      say("   Par vehicule :");
      parVeh.forEach((v) => {
        const km = n(v.km_couverts);
        const eurkm = km > 0 ? (n(v.cout) / km) : null;
        say(`      ${v.plaque || "?"} : ${n(v.lignes)} ligne(s), ${n(v.cout).toFixed(2)} EUR, ${km} km couverts` +
            (eurkm !== null ? ` => ${eurkm.toFixed(3)} EUR/km` : " => non calculable"));
      });
    } else {
      say("   AUCUNE donnee : le cout usure/km ne peut pas etre calcule, il doit etre saisi.");
    }
  } catch (e) { say("\n9. ENTRETIEN : " + e.message); }

  // 10. Detail des comptes et organisations de demonstration
  try {
    say("\n10. DETAIL DES ORGANISATIONS");
    const r = await q(`SELECT o.id, o.name, o.tax_id, o.subscription_status, o.created_at::text AS cree,
        (SELECT COUNT(*)::int FROM users u WHERE u.organization_id = o.id) AS comptes,
        (SELECT COUNT(*)::int FROM drivers d WHERE d.organization_id = o.id) AS chauffeurs,
        (SELECT COUNT(*)::int FROM vehicles v WHERE v.organization_id = o.id) AS vehicules,
        (SELECT COUNT(*)::int FROM daily_runs r2 WHERE r2.organization_id = o.id) AS tournees
      FROM organizations o ORDER BY o.created_at`);
    r.forEach((o) => {
      say(`   - ${o.name}  [${o.subscription_status || "sans statut"}]  cree le ${(o.cree || "").slice(0,10)}`);
      say(`     id ${String(o.id).slice(0,8)} | TVA ${o.tax_id || "-"} | ${n(o.comptes)} compte(s), ${n(o.chauffeurs)} chauffeur(s), ${n(o.vehicules)} vehicule(s), ${n(o.tournees)} tournee(s)`);
    });
  } catch (e) { say("\n10. ORGS : " + e.message); }


  // 11. Propriete des vehicules : la marge ignore l'usure des vehicules LOUES.
  try {
    const r = await q(`SELECT COALESCE(ownership_type,'owned') AS t, COUNT(*)::int AS c,
        SUM(CASE WHEN COALESCE(internal_cost_per_km,0) > 0 THEN 1 ELSE 0 END)::int AS avec_usure,
        SUM(CASE WHEN COALESCE(fixed_monthly_cost,0)+COALESCE(rental_monthly_cost,0)+COALESCE(insurance_monthly_cost,0) > 0 THEN 1 ELSE 0 END)::int AS avec_cout_mensuel
      FROM vehicles WHERE status = 'active' GROUP BY 1`);
    say("\n11. PROPRIETE DES VEHICULES ACTIFS");
    r.forEach((x) => say(`   ${x.t} : ${n(x.c)} vehicule(s), ${n(x.avec_usure)} avec cout usure/km, ${n(x.avec_cout_mensuel)} avec cout mensuel`));
    const sansCout = await q(`SELECT plate_number, COALESCE(ownership_type,'owned') AS t,
        COALESCE(fixed_monthly_cost,0)::float AS fixe, COALESCE(rental_monthly_cost,0)::float AS loyer,
        COALESCE(insurance_monthly_cost,0)::float AS assurance
      FROM vehicles WHERE status='active'
        AND COALESCE(fixed_monthly_cost,0)+COALESCE(rental_monthly_cost,0)+COALESCE(insurance_monthly_cost,0) = 0`);
    if (sansCout.length) {
      say("   Vehicule(s) sans aucun cout mensuel :");
      sansCout.forEach((v) => say(`      ${v.plate_number} (${v.t})`));
    }
  } catch (e) { say("\n11. PROPRIETE : " + e.message); }

  say("\n" + "=".repeat(62));
  await prisma.$disconnect();
  fs.writeFileSync("etat-des-lieux.txt", out.join("\n"), "utf8");
  say("Ecrit dans etat-des-lieux.txt");
})();
