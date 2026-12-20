/**
 * diagnostic-chiffres.cjs — AUDIT EN LECTURE SEULE DES DONNEES PGM
 *
 * Ce script NE MODIFIE RIEN. Il lit la base, compare ce qui est stocke a ce qui
 * devrait l'etre, et ecrit un rapport dans diagnostic-resultat.txt.
 *
 * Il repond a trois questions :
 *   1. Combien de tournees ont un chiffre d'affaires stocke different du CA
 *      recalcule depuis la ligne elle-meme — et pour combien d'euros.
 *   2. Quels chauffeurs ont un cout journalier aberrant (un montant MENSUEL saisi
 *      dans le champ JOURNALIER du formulaire de modification).
 *   3. Ou le carburant risque d'etre compte deux fois, ou pas du tout.
 *
 * Lancement : double-clic sur diagnostic-chiffres.bat
 */

const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const path = require("path");

// Charge DATABASE_URL depuis .env.local puis .env, sans dependance externe.
for (const f of [".env.local", ".env"]) {
  const p = path.join(__dirname, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n\r]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const prisma = new PrismaClient();

const out = [];
const say = (s = "") => { out.push(s); console.log(s); };
const eur = (n) => (Math.round(n * 100) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " \u20AC";
const num = (v) => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const WORKING_DAYS_PER_MONTH = 25.33;

/** Formule de reference, telle que decrite par la Direction :
 *  CA = forfait + prix_colis x livres_directs + prix_relais x livres_relais + prix_collecte x collectes
 *  Convention de stockage actuelle : packages_delivered = livres DIRECTS (hors relais). */
function caAttendu(run) {
  const rc = run.rate_card || (run.client && run.client.rate_cards && run.client.rate_cards[0]) || null;
  if (!rc) return null;
  const directs = Math.max(0, num(run.packages_delivered));
  const relais = Math.max(0, num(run.packages_relay) - num(run.packages_advised_relay));
  return (
    num(rc.base_daily_flat) +
    num(rc.unit_price_stop) * num(run.stops_completed) +
    num(rc.unit_price_package) * directs +
    num(rc.bonus_relay_point) * relais
  );
}

(async () => {
  const started = new Date();
  say("=".repeat(78));
  say("  DIAGNOSTIC DES CHIFFRES PGM — LECTURE SEULE, AUCUNE MODIFICATION");
  say("  " + started.toLocaleString("fr-FR"));
  say("=".repeat(78));

  const orgs = await prisma.organization.findMany({ select: { id: true, name: true } });
  say("");
  say(`${orgs.length} espace(s) client en base.`);

  // ───────────────────────── 1. COHERENCE DU CA ─────────────────────────
  say("");
  say("-".repeat(78));
  say("  1. CHIFFRE D'AFFAIRES : stocke vs recalcule");
  say("-".repeat(78));

  const runs = await prisma.dailyRun.findMany({
    where: { status: "completed" },
    include: { rate_card: true, client: { include: { rate_cards: true } }, driver: { select: { first_name: true, last_name: true } } },
    orderBy: { date: "desc" },
  });

  say(`${runs.length} tournee(s) cloturee(s) analysee(s).`);

  let ecarts = [], sansGrille = 0, ecartTotal = 0;
  for (const r of runs) {
    const attendu = caAttendu(r);
    if (attendu === null) { sansGrille++; continue; }
    const stocke = num(r.revenue_calculated);
    const delta = stocke - attendu;
    if (Math.abs(delta) >= 0.01) {
      ecartTotal += delta;
      ecarts.push({ r, attendu, stocke, delta });
    }
  }

  if (sansGrille) say(`ATTENTION : ${sansGrille} tournee(s) sans grille tarifaire — CA invérifiable.`);

  if (!ecarts.length) {
    say("");
    say("  OK — aucun ecart. Le CA stocke correspond au CA recalcule sur toutes les tournees.");
  } else {
    say("");
    say(`  ${ecarts.length} tournee(s) avec un CA incoherent.`);
    say(`  Ecart cumule : ${eur(ecartTotal)} ${ecartTotal > 0 ? "(CA SURESTIME)" : "(CA SOUS-ESTIME)"}`);
    say("");
    ecarts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    say("  Les 20 plus gros ecarts :");
    say("  " + "DATE".padEnd(12) + "TOURNEE".padEnd(16) + "STOCKE".padStart(12) + "ATTENDU".padStart(12) + "ECART".padStart(12));
    for (const e of ecarts.slice(0, 20)) {
      say("  " +
        new Date(e.r.date).toLocaleDateString("fr-FR").padEnd(12) +
        String(e.r.run_code || e.r.id.slice(0, 8)).padEnd(16) +
        eur(e.stocke).padStart(12) + eur(e.attendu).padStart(12) + eur(e.delta).padStart(12));
    }
    say("");
    say("  Cause probable : la tournee a ete MODIFIEE apres sa cloture. Le formulaire");
    say("  d'edition recalcule le CA avec une formule differente de celle de la cloture,");
    say("  et enregistre un nombre de colis qui ne correspond pas a celui qu'il a utilise.");
  }

  // ───────────────── 2. COUT CHAUFFEUR : mensuel saisi en journalier ─────────────────
  say("");
  say("-".repeat(78));
  say("  2. COUT CHAUFFEUR : montant mensuel saisi dans le champ journalier ?");
  say("-".repeat(78));

  // SQL brut : le client Prisma genere localement est plus ancien que le schema
  // (il ignore pay_mode, cost_per_package, worker_type). Le SQL, lui, lit la vraie table.
  const drivers = await prisma.$queryRawUnsafe(
    `SELECT first_name, last_name,
            COALESCE(daily_base_cost, 0)::float8  AS daily_base_cost,
            COALESCE(pay_mode, 'daily')           AS pay_mode,
            COALESCE(worker_type, 'salarie')      AS worker_type
       FROM drivers
      WHERE status = 'active'
        AND deleted_at IS NULL`
  );

  const SEUIL = 500;
  const suspects = drivers.filter((d) => (d.pay_mode || "daily") === "daily" && num(d.daily_base_cost) > SEUIL);
  const aZero = drivers.filter((d) => (d.pay_mode || "daily") === "daily" && num(d.daily_base_cost) <= 0);

  say(`${drivers.length} chauffeur(s) actif(s).`);
  if (!suspects.length) {
    say("");
    say(`  OK — aucun cout journalier au-dessus de ${SEUIL} \u20AC.`);
  } else {
    say("");
    say(`  ${suspects.length} chauffeur(s) avec un cout journalier > ${SEUIL} \u20AC :`);
    say("");
    for (const d of suspects) {
      const j = num(d.daily_base_cost);
      say(`  - ${d.first_name} ${d.last_name} (${d.worker_type})`);
      say(`      cout journalier enregistre : ${eur(j)}`);
      say(`      soit ${eur(j * WORKING_DAYS_PER_MONTH)} par mois — vraisemblablement un MENSUEL saisi par erreur.`);
      say(`      valeur attendue si ${eur(j)} est en realite le mensuel : ${eur(j / WORKING_DAYS_PER_MONTH)} / jour`);
    }
    say("");
    say("  Cause : le formulaire de CREATION demande un cout mensuel et deduit le journalier,");
    say("  celui de MODIFICATION demande directement un cout journalier. Deux unites, un champ.");
  }
  if (aZero.length) {
    say("");
    say(`  ${aZero.length} chauffeur(s) au forfait avec un cout journalier a 0 — leur cout n'est pas compte :`);
    for (const d of aZero) say(`      - ${d.first_name} ${d.last_name}`);
  }

  // ───────────────────────── 3. CARBURANT ─────────────────────────
  say("");
  say("-".repeat(78));
  say("  3. CARBURANT : compte deux fois, ou pas du tout ?");
  say("-".repeat(78));

  const vehicles = await prisma.$queryRawUnsafe(
    `SELECT plate_number,
            COALESCE(ownership_type, 'owned')            AS ownership_type,
            COALESCE(internal_cost_per_km, 0)::float8    AS internal_cost_per_km
       FROM vehicles
      WHERE status = 'active'
        AND deleted_at IS NULL`
  );

  const chers = vehicles.filter((v) => num(v.internal_cost_per_km) > 0.15);
  say(`${vehicles.length} vehicule(s) actif(s).`);
  if (!chers.length) {
    say("");
    say("  OK — aucun cout kilometrique au-dessus de 0,15 \u20AC/km.");
  } else {
    say("");
    say(`  ${chers.length} vehicule(s) avec un cout au km > 0,15 \u20AC — valeur qui inclut probablement le gasoil :`);
    for (const v of chers) say(`      - ${v.plate_number} : ${num(v.internal_cost_per_km).toFixed(3)} \u20AC/km (${v.ownership_type || "?"})`);
    say("");
    say("  Si ce montant contient deja le carburant, il s'ajoute au cout_fuel saisi par");
    say("  tournee : le gasoil est alors compte DEUX FOIS.");
  }

  const roulentSansGasoil = runs.filter((r) => num(r.km_total) > 0 && num(r.cost_fuel) <= 0);
  say("");
  if (!roulentSansGasoil.length) {
    say("  OK — toutes les tournees avec des kilometres ont un cout carburant saisi.");
  } else {
    const kmTotal = roulentSansGasoil.reduce((s, r) => s + num(r.km_total), 0);
    say(`  ${roulentSansGasoil.length} tournee(s) avec des kilometres mais AUCUN carburant saisi`);
    say(`  (${kmTotal.toLocaleString("fr-FR")} km au total). A 0,23 \u20AC/km, cela represente`);
    say(`  environ ${eur(kmTotal * 0.23)} de carburant absent des couts — donc de marge surestimee.`);
  }

  // ───────────────── 4. INCOHERENCES DE SAISIE ─────────────────
  say("");
  say("-".repeat(78));
  say("  4. SAISIES IMPOSSIBLES");
  say("-".repeat(78));

  const plusQueCharges = runs.filter((r) => num(r.packages_delivered) + num(r.packages_relay) > num(r.packages_loaded) && num(r.packages_loaded) > 0);
  const relaisSansCharge = runs.filter((r) => num(r.packages_relay) > num(r.packages_loaded) && num(r.packages_loaded) > 0);

  if (!plusQueCharges.length && !relaisSansCharge.length) {
    say("");
    say("  OK — aucune tournee ne livre plus de colis qu'elle n'en a charges.");
  } else {
    if (plusQueCharges.length) {
      say("");
      say(`  ${plusQueCharges.length} tournee(s) livrent PLUS de colis qu'elles n'en ont charges :`);
      for (const r of plusQueCharges.slice(0, 10)) {
        say(`      - ${new Date(r.date).toLocaleDateString("fr-FR")} ${r.run_code || r.id.slice(0, 8)} : ` +
            `charges ${num(r.packages_loaded)}, livres ${num(r.packages_delivered)} + relais ${num(r.packages_relay)}`);
      }
      say("      Signe que les relais sont comptes en plus des directs au lieu d'en faire partie.");
    }
    if (relaisSansCharge.length) {
      say("");
      say(`  ${relaisSansCharge.length} tournee(s) ou les colis relais depassent les colis charges.`);
    }
  }

  // ───────────── 5. FAITS BRUTS : de quoi trancher sans supposer ─────────────
  say("");
  say("-".repeat(78));
  say("  5. FAITS BRUTS");
  say("-".repeat(78));

  const livresSeuls = runs.filter((r) => num(r.packages_delivered) > num(r.packages_loaded) && num(r.packages_loaded) > 0);
  say("");
  say(`  Tournees ou livres > charges (sans compter les relais) : ${livresSeuls.length}`);
  say(`  Tournees ou livres + relais > charges                  : ${plusQueCharges.length}`);
  say("  -> si le 1er est ~0 et le 2e eleve, alors 'packages_relay' n'est PAS");
  say("     un sous-ensemble de 'packages_loaded' : les deux flux sont distincts,");
  say("     et il n'y a aucune incoherence de saisie.");

  const ech = runs.filter((r) => num(r.packages_loaded) > 0).slice(0, 8);
  say("");
  say("  Echantillon de 8 tournees recentes :");
  say("  " + "DATE".padEnd(12) + "CHARGES".padStart(9) + "LIVRES".padStart(9) + "RELAIS".padStart(9) + "AVISES".padStart(9) + "RETOURS".padStart(9) + "CA".padStart(11));
  for (const r of ech) {
    say("  " + new Date(r.date).toLocaleDateString("fr-FR").padEnd(12) +
      String(num(r.packages_loaded)).padStart(9) + String(num(r.packages_delivered)).padStart(9) +
      String(num(r.packages_relay)).padStart(9) + String(num(r.packages_advised)).padStart(9) +
      String(num(r.packages_returned)).padStart(9) + eur(num(r.revenue_calculated)).padStart(11));
  }

  const avecGasoil = runs.filter((r) => num(r.cost_fuel) > 0);
  const totalGasoilSaisi = runs.reduce((s2, r) => s2 + num(r.cost_fuel), 0);
  say("");
  say(`  Tournees avec un cout carburant saisi : ${avecGasoil.length} / ${runs.length}`);
  say(`  Total carburant enregistre sur les tournees : ${eur(totalGasoilSaisi)}`);

  let pleins = [{ n: 0, litres: 0, cout: 0 }];
  try {
    pleins = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n,
              COALESCE(SUM(liters), 0)::float8     AS litres,
              COALESCE(SUM(total_cost), 0)::float8 AS cout
         FROM fuel_logs`
    );
  } catch (e) {
    say("  (table fuel_logs illisible : " + (e.message || "").split("\n")[0] + ")");
  }
  if (pleins && pleins[0]) {
    say(`  Pleins enregistres (fuel_logs) : ${pleins[0].n} — ${Math.round(pleins[0].litres).toLocaleString("fr-FR")} L — ${eur(pleins[0].cout)}`);
  }

  const coutsKm = await prisma.$queryRawUnsafe(
    `SELECT COALESCE(internal_cost_per_km, 0)::float8 AS c, COUNT(*)::int AS n
       FROM vehicles WHERE status = 'active' AND deleted_at IS NULL
      GROUP BY 1 ORDER BY 1 DESC`
  );
  say("");
  say("  Cout kilometrique interne des vehicules actifs :");
  for (const row of coutsKm) say(`      ${Number(row.c).toFixed(3)} \u20AC/km  ->  ${row.n} vehicule(s)`);
  say("  -> a 0,000 \u20AC/km, ni le carburant ni l'usure ne sont comptes au kilometre.");

  // ───────────────────────── SYNTHESE ─────────────────────────
  say("");
  say("=".repeat(78));
  say("  SYNTHESE");
  say("=".repeat(78));
  say(`  CA incoherent ................ ${ecarts.length} tournee(s), ${eur(ecartTotal)} d'ecart cumule`);
  say(`  Cout journalier aberrant ..... ${suspects.length} chauffeur(s)`);
  say(`  Cout chauffeur a zero ........ ${aZero.length} chauffeur(s)`);
  say(`  Carburant possiblement double  ${chers.length} vehicule(s)`);
  say(`  Carburant manquant ........... ${roulentSansGasoil.length} tournee(s)`);
  say(`  Saisies impossibles .......... ${plusQueCharges.length + relaisSansCharge.length} tournee(s)`);
  say("");
  say("  Aucune donnee n'a ete modifiee.");
  say("=".repeat(78));

  fs.writeFileSync(path.join(__dirname, "diagnostic-resultat.txt"), out.join("\n"), "utf8");
  console.log("\nRapport ecrit dans diagnostic-resultat.txt");
})()
  .catch((e) => {
    console.error("\nERREUR : " + (e && e.message ? e.message : e));
    try { fs.writeFileSync(path.join(__dirname, "diagnostic-resultat.txt"), out.join("\n") + "\n\nERREUR : " + (e && e.message ? e.message : e), "utf8"); } catch {}
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
