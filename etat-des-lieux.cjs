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

  say("\n" + "=".repeat(62));
  await prisma.$disconnect();
  fs.writeFileSync("etat-des-lieux.txt", out.join("\n"), "utf8");
  say("Ecrit dans etat-des-lieux.txt");
})();
