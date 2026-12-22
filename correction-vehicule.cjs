/**
 * COUT VEHICULE MANQUANT SUR DES TOURNEES DEJA CLOTUREES.
 *
 * Par defaut : LECTURE SEULE. Avec --appliquer : ecrit, apres avoir depose un
 * fichier d'annulation contenant l'ancienne valeur de chaque ligne touchee.
 *
 * Le cas : HD-204-EB porte aujourd'hui 1 000 EUR/mois de location, mais ses
 * tournees d'aout ont ete cloturees quand la fiche etait vide. Elles portent
 * donc 0,00 EUR de cout vehicule, et paraissent plus rentables qu'elles ne
 * l'ont ete. Le meme trou peut exister ailleurs dans la flotte.
 *
 * Le calcul n'est pas reecrit : on transpile src/lib/finance.ts et on appelle
 * computeVehicleCost, la fonction que l'application utilise a la cloture.
 * Elle a besoin du contexte exact :
 *   - premiere tournee du vehicule dans la journee (la part fixe lissee n'est
 *     imputee qu'une fois par jour, et jamais un dimanche ou un jour ferie) ;
 *   - kilometres deja parcourus par ce vehicule dans le MOIS avant cette
 *     tournee (le depassement de forfait ne se facture qu'au-dela de la
 *     limite). Ces deux elements sont reconstitues ici dans l'ordre des dates.
 *
 * GARDE-FOUS — une tournee n'est corrigee que si TOUT est vrai :
 *   - son cout vehicule actuel vaut 0 (on ne remplace jamais un cout existant) ;
 *   - son vehicule porte aujourd'hui un loyer mensuel > 0 ;
 *   - son km_total est plausible (0 a 600) : sur un compteur aberrant, le
 *     calcul produirait un cout aberrant ;
 *   - la tournee est posterieure a la creation de la fiche vehicule.
 * Tout le reste est seulement liste.
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { PrismaClient } = require("@prisma/client");
const ts = require(path.join(process.cwd(), "node_modules", "typescript"));

const APPLY = process.argv.includes("--appliquer");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";
const num = (v) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const ymd = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "?");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "veh-"));
const transpile = (src) => ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "ES2019" } }).outputText;
fs.writeFileSync(path.join(TMP, "calendar.cjs"), transpile(fs.readFileSync("src/lib/calendar.ts", "utf8")));
const finSrc = fs.readFileSync("src/lib/finance.ts", "utf8").replace('"@/lib/calendar"', '"./calendar.cjs"');
fs.writeFileSync(path.join(TMP, "finance.cjs"), transpile(finSrc));
const F = require(path.join(TMP, "finance.cjs"));
const CAL = require(path.join(TMP, "calendar.cjs"));

const estOuvre = (d) => {
  const x = new Date(d);
  if (x.getUTCDay() === 0) return false;
  return !CAL.getFrenchHolidays(x.getUTCFullYear()).has(ymd(x));
};

(async () => {
  say(APPLY ? "MODE APPLICATION — les tournees vont etre modifiees"
            : "MODE LECTURE — rien ne sera modifie");
  say("================================================================");

  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); return; }

  const vehicules = new Map();
  for (const v of await prisma.$queryRawUnsafe(
    `SELECT id, plate_number, ownership_type, fixed_monthly_cost, insurance_monthly_cost,
            rental_monthly_cost, monthly_km_limit, extra_km_cost, internal_cost_per_km, created_at
       FROM vehicles WHERE organization_id = $1::uuid`, org.id)) {
    vehicules.set(v.id, v);
  }
  const loyer = (v) => num(v.fixed_monthly_cost) + num(v.insurance_monthly_cost) + num(v.rental_monthly_cost);

  const runs = await prisma.$queryRawUnsafe(
    `SELECT id, date, vehicle_id, km_total, revenue_calculated,
            cost_driver, cost_vehicle, cost_fuel, margin_net
       FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
      ORDER BY date ASC, created_at ASC`, org.id);
  say(`\nTournees terminees relues : ${runs.length}`);

  // Contexte : premiere tournee du vehicule dans la journee, et kilometres
  // deja parcourus par ce vehicule dans le mois avant celle-ci.
  const vuJour = new Set();
  const kmDuMois = new Map();
  const contexte = new Map();
  for (const r of runs) {
    if (!r.vehicle_id) continue;
    const jour = `${r.vehicle_id}|${ymd(r.date)}`;
    const mois = `${r.vehicle_id}|${ymd(r.date).slice(0, 7)}`;
    const premiere = !vuJour.has(jour);
    vuJour.add(jour);
    const avant = kmDuMois.get(mois) || 0;
    kmDuMois.set(mois, avant + num(r.km_total));
    contexte.set(r.id, { premiere, avant });
  }

  const aCorriger = [];
  const ecartes = { sansVehicule: 0, sansLoyer: 0, kmAberrant: 0, avantFiche: 0, coutDejaLa: 0 };
  for (const r of runs) {
    if (num(r.cost_vehicle) !== 0) { ecartes.coutDejaLa++; continue; }
    const v = r.vehicle_id ? vehicules.get(r.vehicle_id) : null;
    if (!v) { ecartes.sansVehicule++; continue; }
    if (loyer(v) <= 0) { ecartes.sansLoyer++; continue; }
    const km = num(r.km_total);
    if (km < 0 || km > 600) { ecartes.kmAberrant++; continue; }
    if (v.created_at && new Date(r.date) < new Date(ymd(v.created_at))) { ecartes.avantFiche++; continue; }

    const ctx = contexte.get(r.id) || { premiere: true, avant: 0 };
    const attendu = F.computeVehicleCost(
      { km_total: km, vehicle: v },
      { isFirstVehicleRunOfDay: ctx.premiere, kmBeforeThisRun: ctx.avant, isWorkingDay: estOuvre(r.date) }
    );
    if (!(attendu > 0.005)) continue;
    const couts = num(r.cost_driver) + attendu + num(r.cost_fuel);
    aCorriger.push({
      id: r.id,
      date: ymd(r.date),
      plaque: v.plate_number,
      cvApres: Number(attendu.toFixed(2)),
      margeAvant: num(r.margin_net),
      margeApres: Number((num(r.revenue_calculated) - couts).toFixed(2)),
    });
  }

  say(`\nEcartees : ${ecartes.coutDejaLa} ont deja un cout, ${ecartes.sansLoyer} sans loyer en fiche, ` +
      `${ecartes.kmAberrant} au kilometrage aberrant, ${ecartes.avantFiche} anterieures a la fiche, ` +
      `${ecartes.sansVehicule} sans vehicule.`);

  say(`\nA. Tournees a cout vehicule nul, recalculables : ${aCorriger.length}`);
  const parPlaque = {};
  aCorriger.forEach((x) => {
    parPlaque[x.plaque] = parPlaque[x.plaque] || { n: 0, total: 0, min: x.date, max: x.date };
    parPlaque[x.plaque].n++; parPlaque[x.plaque].total += x.cvApres;
    if (x.date < parPlaque[x.plaque].min) parPlaque[x.plaque].min = x.date;
    if (x.date > parPlaque[x.plaque].max) parPlaque[x.plaque].max = x.date;
  });
  Object.entries(parPlaque).sort((a, b) => b[1].total - a[1].total).forEach(([p, s]) =>
    say(`     ${p.padEnd(12)} ${String(s.n).padStart(4)} tournee(s)  ${String(eur(s.total)).padStart(14)}  du ${s.min} au ${s.max}`));
  const total = aCorriger.reduce((a, x) => a + x.cvApres, 0);
  say(`     Cout a imputer : ${eur(total)} — autant de marge en moins.`);
  aCorriger.slice(0, 8).forEach((x) =>
    say(`       ${x.date}  ${x.plaque.padEnd(12)} 0,00 -> ${eur(x.cvApres)}   (marge ${eur(x.margeAvant)} -> ${eur(x.margeApres)})`));
  if (aCorriger.length > 8) say(`       ... et ${aCorriger.length - 8} autre(s)`);

  if (!APPLY) {
    say("\n================================================================");
    say(`Rien n'a ete modifie. ${aCorriger.length} tournee(s) seraient corrigees.`);
    say("Pour appliquer : node correction-vehicule.cjs --appliquer");
    return;
  }

  const annulation = aCorriger.map((x) => ({ id: x.id, cost_vehicle: 0, margin_net: x.margeAvant }));
  const nom = `annulation-vehicule-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  fs.writeFileSync(nom, JSON.stringify(annulation, null, 2), "utf8");
  say(`\nFichier d'annulation ecrit : ${nom}`);

  let n = 0;
  for (const x of aCorriger) {
    await prisma.dailyRun.update({
      where: { id: x.id },
      data: { cost_vehicle: x.cvApres, margin_net: x.margeApres },
    });
    n++;
  }
  say(`-> ${n} tournee(s) corrigee(s).`);

  const reste = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
        AND ABS(COALESCE(margin_net,0) - (COALESCE(revenue_calculated,0) - COALESCE(cost_driver,0)
            - COALESCE(cost_vehicle,0) - COALESCE(cost_fuel,0))) > 0.01`, org.id);
  say(`Controle apres execution — marges incoherentes (doit valoir 0) : ${reste[0].n}`);
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync(APPLY ? "correction-vehicule-applique.txt" : "correction-vehicule-apercu.txt",
                     L.join("\r\n"), "utf8");
  });
