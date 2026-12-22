/**
 * ENQUETE — LECTURE SEULE, aucune ecriture, aucun argument.
 *
 * Trois questions qu'on m'a renvoyees comme << il faut vos chiffres >>.
 * Avant de vous les renvoyer, je regarde si la base les porte deja ailleurs.
 *
 *  1. HD-204-EB : le seul vehicule actif sans cout mensuel ni forfait km.
 *     Le loyer est peut-etre deja quelque part : une ecriture comptable, un
 *     vehicule identique, un journal d'evenements.
 *  2. florian menconi : 2 tournees dont le cout chauffeur est nul et dont la
 *     fiche passerait pour << sans tarif >>. Or sa fiche porte un cout.
 *     Soit il existe deux fiches, soit le tarif est dans un champ que la
 *     formule ne lit pas. Les deux sont des bugs, pas des trous de saisie.
 *  3. Les 2 compteurs aberrants qui gonflent vraiment les couts : je sors la
 *     mediane du vehicule sur le mois, pour que la valeur a retaper soit
 *     devant vous et non a chercher.
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";
const num = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

(async () => {
  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); return; }
  say("ENQUETE — LECTURE SEULE");
  say("================================================================");

  // ------------------------------------------------------- 1. HD-204-EB
  say("\n1. LE VEHICULE HD-204-EB");
  const flotte = await prisma.$queryRawUnsafe(
    `SELECT id, plate_number, brand, model, year, status, ownership_type, lessor_name,
            fixed_monthly_cost, insurance_monthly_cost, rental_monthly_cost,
            monthly_km_limit, extra_km_cost, internal_cost_per_km, current_km
       FROM vehicles WHERE organization_id = $1::uuid ORDER BY plate_number`, org.id);
  const loyer = (v) => num(v.fixed_monthly_cost) + num(v.insurance_monthly_cost) + num(v.rental_monthly_cost);
  const cible = flotte.find((v) => (v.plate_number || "").replace(/[\s-]/g, "").toUpperCase() === "HD204EB");
  if (!cible) { say("   Plaque introuvable."); }
  else {
    say(`   ${cible.plate_number} — ${cible.brand || "?"} ${cible.model || "?"} ${cible.year || ""}`);
    say(`   statut ${cible.status} — detention ${cible.ownership_type || "?"}` +
        ` — loueur ${cible.lessor_name || "non renseigne"}`);
    say(`   fixe ${eur(cible.fixed_monthly_cost)} + assurance ${eur(cible.insurance_monthly_cost)}` +
        ` + location ${eur(cible.rental_monthly_cost)} = ${eur(loyer(cible))} / mois`);
    say(`   forfait km ${cible.monthly_km_limit === null ? "VIDE" : cible.monthly_km_limit}` +
        ` — km en trop ${eur(cible.extra_km_cost)} — cout interne au km ${eur(cible.internal_cost_per_km)}`);
    say(`   compteur actuel ${cible.current_km ?? "?"} km`);

    const jumeaux = flotte.filter((v) => v.id !== cible.id
      && (v.brand || "") === (cible.brand || "") && (v.model || "") === (cible.model || ""));
    say(`\n   Vehicules de meme marque et modele : ${jumeaux.length}`);
    jumeaux.forEach((v) => say(`     ${v.plate_number.padEnd(12)} ${eur(loyer(v))} / mois` +
      ` — forfait ${v.monthly_km_limit ?? "?"} km — ${v.status} — loueur ${v.lessor_name || "?"}`));

    say("\n   Toute la flotte active, loyer et forfait :");
    flotte.filter((v) => v.status === "active").forEach((v) =>
      say(`     ${v.plate_number.padEnd(12)} ${String(eur(loyer(v))).padStart(12)} / mois` +
          ` — forfait ${String(v.monthly_km_limit ?? "VIDE").padStart(6)} km` +
          ` — ${(v.brand || "?") + " " + (v.model || "")}`));

    const ecritures = await prisma.$queryRawUnsafe(
      `SELECT entry_date, entry_type, category, description, amount FROM financial_entries
        WHERE organization_id = $1::uuid AND vehicle_id = $2::uuid
          AND entry_type <> 'revenue'
        ORDER BY entry_date DESC LIMIT 15`, org.id, cible.id);
    say(`\n   Ecritures comptables rattachees a ce vehicule : ${ecritures.length}`);
    ecritures.forEach((e) => say(`     ${ymd(e.entry_date)}  ${(e.category || "").padEnd(18)} ${eur(e.amount)}  ${e.description || ""}`));

    const entretiens = await prisma.$queryRawUnsafe(
      `SELECT service_date, maintenance_type, description, cost FROM maintenance_logs
        WHERE vehicle_id = $1::uuid ORDER BY service_date DESC LIMIT 10`, cible.id);
    say(`   Entretiens enregistres : ${entretiens.length}`);
    entretiens.forEach((m) => say(`     ${ymd(m.service_date)}  ${(m.maintenance_type || "").padEnd(14)} ${eur(m.cost)}  ${m.description || ""}`));

    const tournees = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n, MIN(date) AS debut, MAX(date) AS fin
         FROM daily_runs WHERE vehicle_id = $1::uuid AND status = 'completed'`, cible.id);
    say(`   Tournees terminees : ${tournees[0].n}` +
        (tournees[0].n ? ` (du ${ymd(tournees[0].debut)} au ${ymd(tournees[0].fin)})` : ""));
  }

  // -------------------------------------------------- 2. florian menconi
  say("\n\n2. LES FICHES << SANS TARIF >>");
  const fiches = await prisma.$queryRawUnsafe(
    `SELECT id, first_name, last_name, status, employment_type, worker_type, pay_mode,
            daily_base_cost, cost_per_package, hourly_cost, monthly_net_salary, monthly_gross_salary
       FROM drivers WHERE organization_id = $1::uuid
        AND (daily_base_cost IS NULL OR daily_base_cost = 0)
        AND (cost_per_package IS NULL OR cost_per_package = 0)
      ORDER BY last_name`, org.id);
  say(`   Fiches sans forfait jour ET sans prix au colis : ${fiches.length}`);
  for (const d of fiches) {
    const n = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n FROM daily_runs
        WHERE driver_id = $1::uuid AND status = 'completed'`, d.id);
    say(`     ${(d.first_name + " " + d.last_name).padEnd(26)} ${String(d.status).padEnd(10)}` +
        ` ${String(d.employment_type).padEnd(16)} ${String(d.worker_type).padEnd(12)} ${String(d.pay_mode).padEnd(12)}` +
        ` net ${d.monthly_net_salary === null ? "-" : eur(d.monthly_net_salary)}` +
        ` brut ${d.monthly_gross_salary === null ? "-" : eur(d.monthly_gross_salary)}` +
        ` — ${n[0].n} tournee(s)`);
  }
  const homonymes = await prisma.$queryRawUnsafe(
    `SELECT first_name, last_name, COUNT(*)::int AS n FROM drivers
      WHERE organization_id = $1::uuid
      GROUP BY first_name, last_name HAVING COUNT(*) > 1`, org.id);
  say(`\n   Noms portes par plusieurs fiches : ${homonymes.length}`);
  homonymes.forEach((h) => say(`     ${h.first_name} ${h.last_name} — ${h.n} fiches`));

  // ------------------------------------------------- 3. compteurs faux
  say("\n\n3. LES COMPTEURS QUI GONFLENT LES COUTS");
  const suspects = await prisma.$queryRawUnsafe(
    `SELECT d.id, d.date, d.km_total, d.cost_vehicle, d.cost_fuel, d.vehicle_id, v.plate_number
       FROM daily_runs d LEFT JOIN vehicles v ON v.id = d.vehicle_id
      WHERE d.organization_id = $1::uuid AND d.status = 'completed'
        AND COALESCE(d.km_total,0) > 600
      ORDER BY d.km_total DESC`, org.id);
  say(`   Tournees dont le km_total depasse 600 km : ${suspects.length}`);
  for (const r of suspects) {
    const mois = ymd(r.date).slice(0, 7);
    const stats = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n,
              ROUND(AVG(km_total)::numeric, 1) AS moyenne,
              MIN(km_total) AS mini, MAX(km_total) AS maxi,
              ROUND((PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY km_total))::numeric, 1) AS mediane
         FROM daily_runs
        WHERE vehicle_id = $1::uuid AND status = 'completed'
          AND to_char(date, 'YYYY-MM') = $2
          AND COALESCE(km_total,0) BETWEEN 1 AND 600`, r.vehicle_id, mois);
    const s = stats[0];
    say(`\n     ${ymd(r.date)}  ${r.plate_number}  km_total saisi : ${num(r.km_total)}`);
    say(`       cout vehicule ${eur(r.cost_vehicle)} + carburant ${eur(r.cost_fuel)}`);
    say(`       les ${s.n} autres tournees de ce vehicule en ${mois} : mediane ${s.mediane} km,` +
        ` moyenne ${s.moyenne}, de ${s.mini} a ${s.maxi}`);
    say(`       -> valeur plausible a retaper : ${s.mediane} km (votre carnet de bord tranche)`);
  }
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync("enquete-finitions.txt", L.join("\r\n"), "utf8");
  });
