/**
 * ENQUETE + FUSION DES FICHES EN DOUBLE.
 *
 * Un seul lancement, parce que chaque lancement coute un double-clic.
 *
 *  PARTIE 1 — LECTURE SEULE
 *    - HD-204-EB : le loyer est peut-etre deja ailleurs (vehicule identique,
 *      ecriture comptable, entretien). On regarde avant de le demander.
 *    - les fiches salarie sans forfait ni prix au colis, et les noms portes
 *      par plusieurs fiches.
 *    - les compteurs aberrants, avec la mediane du meme vehicule sur le mois.
 *
 *  PARTIE 2 — FUSION, et seulement quand elle est SANS AMBIGUITE
 *    Deux fiches de meme nom dans la meme organisation : on garde celle qui
 *    porte un tarif, on rattache a elle les tournees, evenements RH, incidents,
 *    ecritures et documents de l'autre, puis on met l'autre hors service
 *    (status inactive + deleted_at). On ne SUPPRIME aucune ligne : une
 *    suppression en base est definitive, une desactivation se defait.
 *
 *    La fusion est REFUSEE, et le cas simplement signale, si :
 *      - le groupe compte plus de deux fiches ;
 *      - les deux fiches portent un tarif (laquelle est la bonne ?) ;
 *      - aucune des deux n'en porte (rien a gagner, c'est une saisie a faire) ;
 *      - les deux sont rattachees a un compte utilisateur different.
 *    Dans le doute on ne touche pas : un doublon visible coute moins cher
 *    qu'une fiche fusionnee de travers.
 *
 *  Un fichier d'annulation est ecrit avant la premiere ecriture.
 */
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";
const num = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "?");
const tarif = (d) => num(d.daily_base_cost) + num(d.cost_per_package) + num(d.hourly_cost);

(async () => {
  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); return; }
  say(`ORGANISATION : ${org.name}`);

  // =============================================================== 1. lecture
  say("\n=== 1. LE VEHICULE HD-204-EB ===");
  const flotte = await prisma.$queryRawUnsafe(
    `SELECT id, plate_number, brand, model, year, status, ownership_type, lessor_name,
            fixed_monthly_cost, insurance_monthly_cost, rental_monthly_cost,
            monthly_km_limit, extra_km_cost, internal_cost_per_km, current_km
       FROM vehicles WHERE organization_id = $1::uuid ORDER BY plate_number`, org.id);
  const loyer = (v) => num(v.fixed_monthly_cost) + num(v.insurance_monthly_cost) + num(v.rental_monthly_cost);
  const cible = flotte.find((v) => (v.plate_number || "").replace(/[\s-]/g, "").toUpperCase() === "HD204EB");
  if (!cible) say("   plaque introuvable");
  else {
    say(`   ${cible.plate_number} | ${cible.brand || "?"} ${cible.model || "?"} ${cible.year || ""} | ${cible.status} | ${cible.ownership_type} | loueur ${cible.lessor_name || "-"}`);
    say(`   fixe ${eur(cible.fixed_monthly_cost)} + assurance ${eur(cible.insurance_monthly_cost)} + location ${eur(cible.rental_monthly_cost)} = ${eur(loyer(cible))}`);
    say(`   forfait km ${cible.monthly_km_limit === null ? "VIDE" : cible.monthly_km_limit} | km en trop ${eur(cible.extra_km_cost)} | cout interne au km ${eur(cible.internal_cost_per_km)} | compteur ${cible.current_km}`);
    say("\n   -- toute la flotte active --");
    flotte.filter((v) => v.status === "active").forEach((v) =>
      say(`   ${v.plate_number.padEnd(12)} ${String(eur(loyer(v))).padStart(12)} | forfait ${String(v.monthly_km_limit ?? "VIDE").padStart(6)} | ${(v.brand || "?")} ${(v.model || "")} ${v.year || ""} | loueur ${v.lessor_name || "-"}`));
    const ec = await prisma.$queryRawUnsafe(
      `SELECT entry_date, category, description, amount FROM financial_entries
        WHERE vehicle_id = $1::uuid AND entry_type <> 'revenue'
        ORDER BY entry_date DESC LIMIT 12`, cible.id);
    say(`\n   -- ecritures comptables rattachees a ce vehicule : ${ec.length} --`);
    ec.forEach((e) => say(`   ${ymd(e.entry_date)} ${String(e.category).padEnd(16)} ${eur(e.amount)} ${e.description || ""}`));
    const nb = (await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n, MIN(date) AS a, MAX(date) AS b FROM daily_runs
        WHERE vehicle_id = $1::uuid AND status = 'completed'`, cible.id))[0];
    say(`   -- tournees terminees : ${nb.n} (${ymd(nb.a)} -> ${ymd(nb.b)})`);
  }

  say("\n=== 2. FICHES SANS TARIF ===");
  const sans = await prisma.$queryRawUnsafe(
    `SELECT d.id, d.first_name, d.last_name, d.status, d.employment_type, d.worker_type, d.pay_mode,
            d.daily_base_cost, d.cost_per_package, d.hourly_cost,
            d.monthly_net_salary, d.monthly_gross_salary, d.user_id, d.created_at, d.deleted_at,
            (SELECT COUNT(*)::int FROM daily_runs r WHERE r.driver_id = d.id) AS tournees
       FROM drivers d
      WHERE d.organization_id = $1::uuid
        AND COALESCE(d.daily_base_cost,0) = 0 AND COALESCE(d.cost_per_package,0) = 0
      ORDER BY d.last_name`, org.id);
  say(`   fiches sans forfait jour ni prix au colis : ${sans.length}`);
  sans.forEach((d) => say(
    `   ${(d.first_name + " " + d.last_name).padEnd(24)} ${String(d.status).padEnd(9)} ${String(d.employment_type).padEnd(14)} ` +
    `${String(d.worker_type).padEnd(11)} ${String(d.pay_mode).padEnd(11)} net ${d.monthly_net_salary === null ? "-" : eur(d.monthly_net_salary)} ` +
    `brut ${d.monthly_gross_salary === null ? "-" : eur(d.monthly_gross_salary)} | ${d.tournees} tournees | cree ${ymd(d.created_at)} | ${d.id}`));

  say("\n=== 3. COMPTEURS ABERRANTS ===");
  const sus = await prisma.$queryRawUnsafe(
    `SELECT d.id, d.date, d.km_total, d.cost_vehicle, d.cost_fuel, d.vehicle_id, v.plate_number
       FROM daily_runs d LEFT JOIN vehicles v ON v.id = d.vehicle_id
      WHERE d.organization_id = $1::uuid AND d.status = 'completed' AND COALESCE(d.km_total,0) > 600
      ORDER BY d.km_total DESC`, org.id);
  say(`   tournees dont le km_total depasse 600 km : ${sus.length}`);
  for (const r of sus) {
    const mois = ymd(r.date).slice(0, 7);
    const s = (await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n, ROUND(AVG(km_total)::numeric,1) AS moyenne,
              MIN(km_total) AS mini, MAX(km_total) AS maxi,
              ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY km_total))::numeric,1) AS mediane
         FROM daily_runs WHERE vehicle_id = $1::uuid AND status = 'completed'
          AND to_char(date,'YYYY-MM') = $2 AND COALESCE(km_total,0) BETWEEN 1 AND 600`, r.vehicle_id, mois))[0];
    say(`\n   ${ymd(r.date)} ${r.plate_number} km_total ${r.km_total} | vehicule ${eur(r.cost_vehicle)} + carburant ${eur(r.cost_fuel)}`);
    say(`     ${mois} sur ce vehicule : ${s.n} tournees, mediane ${s.mediane} km, moyenne ${s.moyenne}, de ${s.mini} a ${s.maxi}`);
  }

  // ================================================================ 2. fusion
  say("\n=== 4. FICHES EN DOUBLE ===");
  const groupes = await prisma.$queryRawUnsafe(
    `SELECT lower(trim(first_name)) AS f, lower(trim(last_name)) AS l, COUNT(*)::int AS n
       FROM drivers WHERE organization_id = $1::uuid AND deleted_at IS NULL
      GROUP BY 1,2 HAVING COUNT(*) > 1`, org.id);
  say(`   noms portes par plusieurs fiches : ${groupes.length}`);

  const fusions = [];
  const refus = [];
  for (const g of groupes) {
    const fiches = await prisma.$queryRawUnsafe(
      `SELECT id, first_name, last_name, status, employment_type, worker_type, pay_mode,
              daily_base_cost, cost_per_package, hourly_cost, monthly_net_salary, monthly_gross_salary,
              user_id, created_at,
              (SELECT COUNT(*)::int FROM daily_runs r WHERE r.driver_id = drivers.id) AS tournees,
              (SELECT COUNT(*)::int FROM hr_events e WHERE e.driver_id = drivers.id) AS evts
         FROM drivers WHERE organization_id = $1::uuid AND deleted_at IS NULL
          AND lower(trim(first_name)) = $2 AND lower(trim(last_name)) = $3
        ORDER BY created_at`, org.id, g.f, g.l);
    say(`\n   ${g.f} ${g.l} — ${fiches.length} fiches`);
    fiches.forEach((d) => say(
      `     ${d.id} | ${String(d.status).padEnd(9)} ${String(d.employment_type).padEnd(14)} ${String(d.worker_type).padEnd(11)} ` +
      `${String(d.pay_mode).padEnd(11)} jour ${eur(d.daily_base_cost)} colis ${eur(d.cost_per_package)} ` +
      `net ${d.monthly_net_salary === null ? "-" : eur(d.monthly_net_salary)} | ${d.tournees} tournees | ${d.evts} evts | user ${d.user_id || "-"} | cree ${ymd(d.created_at)}`));

    if (fiches.length !== 2) { refus.push([g, "plus de deux fiches"]); say("     -> NON FUSIONNE : plus de deux fiches."); continue; }
    const avec = fiches.filter((d) => tarif(d) > 0);
    if (avec.length === 2) { refus.push([g, "les deux portent un tarif"]); say("     -> NON FUSIONNE : les deux portent un tarif, laquelle est la bonne ?"); continue; }
    if (avec.length === 0) { refus.push([g, "aucune ne porte de tarif"]); say("     -> NON FUSIONNE : aucune ne porte de tarif, c'est une saisie a faire."); continue; }
    const garder = avec[0];
    const retirer = fiches.find((d) => d.id !== garder.id);
    if (garder.user_id && retirer.user_id && garder.user_id !== retirer.user_id) {
      refus.push([g, "deux comptes utilisateurs differents"]);
      say("     -> NON FUSIONNE : deux comptes utilisateurs differents."); continue;
    }
    fusions.push({ garder, retirer });
    say(`     -> FUSION : on garde ${garder.id} (tarif ${eur(tarif(garder))}), on rattache puis desactive ${retirer.id}.`);
  }

  if (!fusions.length) {
    say("\n   Aucune fusion sans ambiguite. Rien n'a ete modifie.");
  } else {
    const avant = [];
    for (const f of fusions) {
      const t = ["daily_runs", "hr_events", "incidents", "events_log", "financial_entries", "hr_documents"];
      const lignes = {};
      for (const table of t) {
        lignes[table] = (await prisma.$queryRawUnsafe(
          `SELECT id FROM ${table} WHERE driver_id = $1::uuid`, f.retirer.id)).map((r) => r.id);
      }
      avant.push({ garder: f.garder.id, retirer: f.retirer.id, lignes });
    }
    const nom = `annulation-doublons-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
    fs.writeFileSync(nom, JSON.stringify(avant, null, 2), "utf8");
    say(`\n   Fichier d'annulation ecrit : ${nom}`);

    for (const f of fusions) {
      let n = 0;
      for (const table of ["daily_runs", "hr_events", "incidents", "events_log", "financial_entries", "hr_documents"]) {
        n += await prisma.$executeRawUnsafe(
          `UPDATE ${table} SET driver_id = $1::uuid WHERE driver_id = $2::uuid`, f.garder.id, f.retirer.id);
      }
      await prisma.$executeRawUnsafe(
        `UPDATE drivers SET status = 'inactive', deleted_at = now(),
                notes = COALESCE(notes || E'\\n', '') || 'Fiche en double, fusionnee le ' || to_char(now(),'DD/MM/YYYY') || ' vers ' || $1
          WHERE id = $2::uuid`, f.garder.id, f.retirer.id);
      say(`   ${f.retirer.first_name} ${f.retirer.last_name} : ${n} ligne(s) rattachee(s), fiche en double desactivee.`);
    }
  }

  // ------------------------------------------------------------- controles
  say("\n=== CONTROLES APRES EXECUTION ===");
  const resteDbl = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM drivers WHERE organization_id = $1::uuid AND deleted_at IS NULL
       GROUP BY lower(trim(first_name)), lower(trim(last_name)) HAVING COUNT(*) > 1) x`, org.id);
  say(`   noms encore portes par plusieurs fiches actives : ${resteDbl[0].n}`);
  const orphelines = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM daily_runs r
      WHERE r.organization_id = $1::uuid AND r.driver_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM drivers d WHERE d.id = r.driver_id)`, org.id);
  say(`   tournees pointant sur une fiche inexistante (doit valoir 0) : ${orphelines[0].n}`);
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync("sortie-finir.txt", L.join("\r\n"), "utf8");
  });
