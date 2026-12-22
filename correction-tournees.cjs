/**
 * CORRECTION DES TOURNEES DEJA ENREGISTREES.
 *
 * Par defaut : LECTURE SEULE. Avec --appliquer : ecrit, et depose un fichier
 * d'annulation contenant l'ancienne valeur de chaque ligne touchee.
 *
 * Principe : on ne corrige QUE ce qui se recalcule sans rien inventer.
 *   - une marge qui ne correspond pas a CA moins couts : pure arithmetique.
 *   - un cout chauffeur nul alors que la fiche porte un tarif : on applique
 *     la formule de l'application elle-meme.
 * Tout le reste (compteurs aberrants, colis incoherents, grilles manquantes)
 * demande une donnee que personne ne connait : le script les liste, il ne les
 * devine pas. Inventer un chiffre dans une comptabilite est pire que le trou.
 *
 * Le calcul n'est pas reecrit ici : on transpile src/lib/finance.ts et on
 * appelle ses fonctions. Une correction qui utiliserait une autre formule que
 * l'application recreerait l'incoherence qu'elle pretend reparer.
 */
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const os = require("os");
const ts = require(path.join(process.cwd(), "node_modules", "typescript"));

const APPLY = process.argv.includes("--appliquer");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";
const num = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };

// --- le vrai code de l'application -----------------------------------------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "corr-"));
const transpile = (src) => ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "ES2019" } }).outputText;
fs.writeFileSync(path.join(TMP, "calendar.cjs"), transpile(fs.readFileSync("src/lib/calendar.ts", "utf8")));
let finSrc = fs.readFileSync("src/lib/finance.ts", "utf8").replace('"@/lib/calendar"', '"./calendar.cjs"');
fs.writeFileSync(path.join(TMP, "finance.cjs"), transpile(finSrc));
const F = require(path.join(TMP, "finance.cjs"));
const CAL = require(path.join(TMP, "calendar.cjs"));

const ymd = (d) => new Date(d).toISOString().slice(0, 10);
const isWorkingDay = (d) => {
  const dt = new Date(d);
  if (dt.getUTCDay() === 0) return false;
  return !CAL.getFrenchHolidays(dt.getUTCFullYear()).has(ymd(dt));
};

(async () => {
  say(APPLY ? "MODE APPLICATION — les tournees vont etre modifiees"
            : "MODE LECTURE — rien ne sera modifie");
  say("================================================================");

  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  const chauffeurs = new Map();
  for (const d of await prisma.$queryRawUnsafe(
    `SELECT id, first_name, last_name, pay_mode, worker_type, daily_base_cost, cost_per_package
       FROM drivers WHERE organization_id = $1::uuid`, org.id)) {
    chauffeurs.set(d.id, {
      ...d,
      daily_base_cost: num(d.daily_base_cost),
      cost_per_package: num(d.cost_per_package),
    });
  }
  const vehicules = new Map();
  for (const v of await prisma.$queryRawUnsafe(
    `SELECT id, plate_number FROM vehicles WHERE organization_id = $1::uuid`, org.id)) {
    vehicules.set(v.id, v);
  }

  const runs = (await prisma.$queryRawUnsafe(
    `SELECT id, date, driver_id, vehicle_id, km_start, km_end,
            km_total, packages_loaded, packages_delivered, packages_advised, packages_returned,
            revenue_calculated, cost_driver, cost_vehicle, cost_fuel, margin_net
       FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
      ORDER BY date ASC, created_at ASC`, org.id))
    .map((r) => ({ ...r, driver: chauffeurs.get(r.driver_id) || null, vehicle: vehicules.get(r.vehicle_id) || null }));
  say(`\nTournees terminees relues : ${runs.length}`);

  // Premiere tournee du jour, par chauffeur : le forfait journalier ne se
  // compte qu'une fois, meme si le chauffeur enchaine deux tournees.
  const vus = new Set();
  for (const r of runs) {
    const cle = `${r.driver_id}|${ymd(r.date)}`;
    r.__premiere = !vus.has(cle);
    vus.add(cle);
  }

  const aCorriger = [];
  const horsPortee = { km: [], colis: [], sansTarif: [], deuxiemeTournee: [], nonOuvre: [] };

  for (const r of runs) {
    const ca = num(r.revenue_calculated);
    const cv = num(r.cost_vehicle);
    const cf = num(r.cost_fuel);
    let cd = num(r.cost_driver);
    const margeStockee = num(r.margin_net);

    // Compteurs aberrants : aucune valeur juste ne peut etre deduite.
    if (r.km_start != null && r.km_end != null) {
      const d = num(r.km_end) - num(r.km_start);
      if (d < 0 || d > 1500) horsPortee.km.push(r);
    }
    const charges = num(r.packages_loaded);
    if (charges > 0 && num(r.packages_delivered) + num(r.packages_advised) + num(r.packages_returned) > charges) {
      horsPortee.colis.push(r);
    }

    // Cout chauffeur nul alors que la tournee a ete facturee.
    let cdNouveau = null;
    if (ca > 0 && cd <= 0) {
      const calcule = F.driverCostFor(r.driver, num(r.packages_delivered), r.__premiere, isWorkingDay(r.date));
      if (calcule > 0) { cdNouveau = calcule; cd = calcule; }
      else if (!r.__premiere) horsPortee.deuxiemeTournee.push(r);
      // Un SALARIE au forfait ne coute rien un dimanche ou un jour ferie : son
      // salaire est deja lisse sur les jours ouvres. Sa fiche est parfaitement
      // renseignee ; c'est le jour qui ne porte pas de forfait. Confondre les
      // deux, c'est envoyer le client verifier une fiche qui n'a rien.
      else if (!isWorkingDay(r.date) && r.driver && r.driver.worker_type !== "independant"
               && r.driver.pay_mode !== "per_package" && num(r.driver.daily_base_cost) > 0) {
        horsPortee.nonOuvre.push(r);
      }
      else horsPortee.sansTarif.push(r);
    }

    const margeAttendue = ca - cd - cv - cf;
    const margeFausse = Math.abs(margeAttendue - margeStockee) > 0.01;

    if (cdNouveau !== null || margeFausse) {
      aCorriger.push({
        id: r.id, date: ymd(r.date),
        qui: [r.driver ? `${r.driver.first_name || ""} ${r.driver.last_name || ""}`.trim() : "sans chauffeur",
              r.vehicle ? r.vehicle.plate_number : null].filter(Boolean).join(" · "),
        cdAvant: num(r.cost_driver), cdApres: cdNouveau !== null ? cdNouveau : num(r.cost_driver),
        margeAvant: margeStockee, margeApres: margeAttendue,
        motif: cdNouveau !== null ? "cout chauffeur" : "marge",
      });
    }
  }

  // ---------------------------------------------------------------- rapport
  const parMotif = (m) => aCorriger.filter((x) => x.motif === m);
  const cdFix = parMotif("cout chauffeur");
  const mgFix = parMotif("marge");

  say("\n--- 1. CORRIGEABLE SANS RIEN INVENTER ---");
  say(`\nA. Cout chauffeur recalculable depuis la fiche : ${cdFix.length} tournee(s)`);
  if (cdFix.length) {
    const ajout = cdFix.reduce((s, x) => s + (x.cdApres - x.cdAvant), 0);
    say(`   Cout chauffeur a imputer : ${eur(ajout)}`);
    say(`   Effet sur la marge cumulee : ${eur(-ajout)}`);
    cdFix.slice(0, 8).forEach((x) =>
      say(`     ${x.date}  ${x.qui.padEnd(28).slice(0, 28)}  0,00 -> ${eur(x.cdApres)}`));
    if (cdFix.length > 8) say(`     ... et ${cdFix.length - 8} autre(s)`);
  }

  say(`\nB. Marge a recalculer (arithmetique pure) : ${mgFix.length} tournee(s)`);
  if (mgFix.length) {
    const ecart = mgFix.reduce((s, x) => s + (x.margeApres - x.margeAvant), 0);
    say(`   Ecart cumule : ${eur(ecart)}`);
    mgFix.slice(0, 8).forEach((x) =>
      say(`     ${x.date}  ${x.qui.padEnd(28).slice(0, 28)}  ${eur(x.margeAvant)} -> ${eur(x.margeApres)}`));
    if (mgFix.length > 8) say(`     ... et ${mgFix.length - 8} autre(s)`);
  }

  say("\n--- 2. NON CORRIGEABLE AUTOMATIQUEMENT ---");
  say("    Ces tournees demandent une donnee que le script ne peut pas deviner.");
  say(`\nC. Compteurs kilometriques aberrants : ${horsPortee.km.length}`);
  horsPortee.km.slice(0, 10).forEach((r) =>
    say(`     ${ymd(r.date)}  ${(r.vehicle ? r.vehicle.plate_number : "?").padEnd(12)} ` +
        `${num(r.km_start)} -> ${num(r.km_end)}  (${num(r.km_end) - num(r.km_start)} km)`));
  if (horsPortee.km.length > 10) say(`     ... et ${horsPortee.km.length - 10} autre(s)`);
  // Un compteur aberrant ne fausse les couts que si le kilometrage servant au
  // calcul l'est aussi. km_total est saisi a part : s'il est sain, le degat se
  // limite au suivi du vehicule, pas a la marge.
  const kmSains = horsPortee.km.filter((r) => num(r.km_total) >= 0 && num(r.km_total) <= 600);
  say(`     Dont ${kmSains.length} sur ${horsPortee.km.length} ont un km_total plausible (<= 600 km) :`);
  say("     pour celles-la, le cout vehicule est juste, seul le suivi du compteur est faux.");
  const kmFaux = horsPortee.km.filter((r) => num(r.km_total) > 600);
  if (kmFaux.length) {
    say(`     ${kmFaux.length} en revanche portent un km_total aberrant, qui gonfle le cout vehicule :`);
    kmFaux.forEach((r) => say(`       ${ymd(r.date)}  ${(r.vehicle ? r.vehicle.plate_number : "?").padEnd(12)} ` +
      `km_total ${num(r.km_total)}  cout vehicule ${eur(r.cost_vehicle)}`));
  }
  say("     -> le vrai compteur est sur le carnet de bord, pas en base.");

  say(`\nD. Colis traites > colis charges : ${horsPortee.colis.length}`);
  horsPortee.colis.slice(0, 10).forEach((r) =>
    say(`     ${ymd(r.date)}  charges ${num(r.packages_loaded)}, traites ` +
        `${num(r.packages_delivered) + num(r.packages_advised) + num(r.packages_returned)}`));
  if (horsPortee.colis.length > 10) say(`     ... et ${horsPortee.colis.length - 10} autre(s)`);

  say(`\nE0. Cout chauffeur nul A BON DROIT : ${horsPortee.deuxiemeTournee.length}`);
  say("    2e tournee du meme chauffeur le meme jour : le forfait journalier est");
  say("    deja impute sur la premiere. Ce n'est pas une anomalie.");
  const parChauffeur0 = {};
  horsPortee.deuxiemeTournee.forEach((r) => {
    const k = r.driver ? `${r.driver.first_name || ""} ${r.driver.last_name || ""}`.trim() : "sans chauffeur";
    parChauffeur0[k] = (parChauffeur0[k] || 0) + 1;
  });
  Object.entries(parChauffeur0).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .forEach(([k, v]) => say(`     ${String(v).padStart(4)} tournee(s)  ${k}`));

  say(`\nE1. Cout chauffeur nul A BON DROIT : ${horsPortee.nonOuvre.length}`);
  say("    Dimanche ou jour ferie, salarie au forfait : le salaire est deja lisse");
  say("    sur les jours ouvres. La fiche est bien renseignee, le jour ne porte rien.");
  horsPortee.nonOuvre.slice(0, 10).forEach((r) =>
    say(`     ${ymd(r.date)}  ${r.driver ? `${r.driver.first_name || ""} ${r.driver.last_name || ""}`.trim() : "?"}`));
  if (horsPortee.nonOuvre.length > 10) say(`     ... et ${horsPortee.nonOuvre.length - 10} autre(s)`);

  say(`\nE2. Cout chauffeur nul ET fiche reellement sans tarif : ${horsPortee.sansTarif.length}`);
  const parChauffeur = {};
  horsPortee.sansTarif.forEach((r) => {
    const k = r.driver ? `${r.driver.first_name || ""} ${r.driver.last_name || ""}`.trim() : "sans chauffeur";
    parChauffeur[k] = (parChauffeur[k] || 0) + 1;
  });
  Object.entries(parChauffeur).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .forEach(([k, v]) => say(`     ${String(v).padStart(4)} tournee(s)  ${k}`));
  say("     -> renseignez le forfait ou le prix au colis sur ces fiches, puis relancez.");

  // ---------------------------------------------------------------- ecriture
  if (!APPLY) {
    say("\n================================================================");
    say(`Rien n'a ete modifie. ${aCorriger.length} tournee(s) seraient corrigees.`);
    say("Pour appliquer : appliquer-tournees.bat");
    return;
  }

  const annulation = aCorriger.map((x) => ({ id: x.id, cost_driver: x.cdAvant, margin_net: x.margeAvant }));
  const nomAnnul = `annulation-tournees-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  fs.writeFileSync(nomAnnul, JSON.stringify(annulation, null, 2), "utf8");
  say(`\nFichier d'annulation ecrit : ${nomAnnul}`);

  let n = 0;
  for (const x of aCorriger) {
    await prisma.dailyRun.update({
      where: { id: x.id },
      data: { cost_driver: x.cdApres, margin_net: Number(x.margeApres.toFixed(2)) },
    });
    n++;
  }
  say(`-> ${n} tournee(s) corrigee(s).`);

  const reste = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
        AND ABS(COALESCE(margin_net,0) - (COALESCE(revenue_calculated,0) - COALESCE(cost_driver,0)
            - COALESCE(cost_vehicle,0) - COALESCE(cost_fuel,0))) > 0.01`, org.id);
  say(`Controle apres execution — marges encore incoherentes (doit valoir 0) : ${reste[0].n}`);
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync(APPLY ? "correction-tournees-applique.txt" : "correction-tournees-apercu.txt",
                     L.join("\r\n"), "utf8");
  });
