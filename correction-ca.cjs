/**
 * CORRECTION DU CHIFFRE D'AFFAIRES ENREGISTRE, ET DES ADRESSES FACTICES.
 *
 * Par defaut : LECTURE SEULE. Avec --appliquer : ecrit, apres avoir depose un
 * fichier d'annulation contenant l'ancienne valeur de chaque ligne touchee.
 *
 * Deux chantiers, tous deux sans invention :
 *
 *  1. CA recalculable. Chaque tournee porte la grille tarifaire qui lui a ete
 *     appliquee (rate_card_id). Le CA se rededuit donc exactement, avec la
 *     formule de l'application elle-meme (computeRunRevenue), sans supposer
 *     quoi que ce soit sur les prix d'alors. La marge suit : CA moins couts.
 *     Une tournee sans grille n'est pas touchee : la formule n'a pas de prix.
 *
 *  2. Adresses @chauffeur.transportos.com. Ce domaine est le reliquat d'un
 *     autre projet et n'existe pas : ces adresses ne distribuent rien. Elles
 *     sont effacees, pas remplacees — une adresse fausse est pire qu'un champ
 *     vide, et personne ici ne connait la vraie. Le compte de connexion n'est
 *     pas touche : il vit dans users, pas dans drivers.
 *
 * Le calcul n'est pas reecrit ici : on transpile src/lib/finance.ts et on
 * appelle ses fonctions. Une correction qui utiliserait une autre formule que
 * l'application recreerait l'incoherence qu'elle pretend reparer.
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
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

// --- le vrai code de l'application -----------------------------------------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ca-"));
const transpile = (src) => ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "ES2019" } }).outputText;
fs.writeFileSync(path.join(TMP, "calendar.cjs"), transpile(fs.readFileSync("src/lib/calendar.ts", "utf8")));
const finSrc = fs.readFileSync("src/lib/finance.ts", "utf8").replace('"@/lib/calendar"', '"./calendar.cjs"');
fs.writeFileSync(path.join(TMP, "finance.cjs"), transpile(finSrc));
const F = require(path.join(TMP, "finance.cjs"));

(async () => {
  say(APPLY ? "MODE APPLICATION — la base va etre modifiee"
            : "MODE LECTURE — rien ne sera modifie");
  say("================================================================");

  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); return; }

  // ---------------------------------------------------------------- 1. le CA
  const grilles = new Map();
  for (const g of await prisma.$queryRawUnsafe(
    `SELECT id, client_id, name, pricing_mode, unit_price_stop, unit_price_package,
            bonus_relay_point, base_daily_flat, active_from, active_to
       FROM rate_cards WHERE organization_id = $1::uuid ORDER BY created_at ASC`, org.id)) {
    grilles.set(g.id, g);
  }
  say(`\nGrilles tarifaires : ${grilles.size}`);
  for (const g of grilles.values()) {
    say(`   ${g.name} — ${g.pricing_mode} — colis ${eur(g.unit_price_package)}, arret ${eur(g.unit_price_stop)}, ` +
        `relais ${eur(g.bonus_relay_point)}, forfait ${eur(g.base_daily_flat)}` +
        `${g.active_from ? `  [du ${ymd(g.active_from)}${g.active_to ? ` au ${ymd(g.active_to)}` : ""}]` : ""}`);
  }

  // Grille par client : c'est la resolution de l'application (resolveRateCard),
  // qui retombe sur la premiere grille du client quand la tournee n'en porte pas.
  const grilleDuClient = new Map();
  for (const g of grilles.values()) {
    if (!grilleDuClient.has(g.client_id)) grilleDuClient.set(g.client_id, g);
  }

  const runs = await prisma.$queryRawUnsafe(
    `SELECT id, date, rate_card_id, client_id, stops_completed, packages_delivered,
            packages_relay, packages_advised_relay,
            revenue_calculated, cost_driver, cost_vehicle, cost_fuel, margin_net
       FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
      ORDER BY date ASC`, org.id);
  say(`\nTournees terminees relues : ${runs.length}`);

  const sansGrille = [];
  const aCorriger = [];
  let ecartTotal = 0;

  for (const r of runs) {
    const rc = (r.rate_card_id ? grilles.get(r.rate_card_id) : null)
            || (r.client_id ? grilleDuClient.get(r.client_id) : null);
    if (!rc) { sansGrille.push(r); continue; }
    const attendu = F.computeRunRevenue({ ...r, rate_card: rc });
    const ecart = attendu - num(r.revenue_calculated);
    if (Math.abs(ecart) <= 0.01) continue;
    const couts = num(r.cost_driver) + num(r.cost_vehicle) + num(r.cost_fuel);
    aCorriger.push({
      id: r.id,
      date: ymd(r.date),
      caAvant: num(r.revenue_calculated),
      caApres: Number(attendu.toFixed(2)),
      margeAvant: num(r.margin_net),
      margeApres: Number((attendu - couts).toFixed(2)),
      ecart,
    });
    ecartTotal += ecart;
  }

  say(`\nA. Tournees dont le CA ne correspond pas a leur propre grille : ${aCorriger.length}`);
  const parMois = {};
  aCorriger.forEach((x) => {
    const m = x.date.slice(0, 7);
    parMois[m] = parMois[m] || { n: 0, ecart: 0 };
    parMois[m].n++; parMois[m].ecart += x.ecart;
  });
  Object.keys(parMois).sort().forEach((m) =>
    say(`     ${m} : ${String(parMois[m].n).padStart(4)} tournee(s), ecart ${eur(parMois[m].ecart)}`));
  say(`     Ecart cumule : ${eur(ecartTotal)} (positif = CA enregistre trop bas)`);
  aCorriger.slice(0, 8).forEach((x) =>
    say(`       ${x.date}  ${eur(x.caAvant)} -> ${eur(x.caApres)}   (marge ${eur(x.margeAvant)} -> ${eur(x.margeApres)})`));
  if (aCorriger.length > 8) say(`       ... et ${aCorriger.length - 8} autre(s)`);

  say(`\nB. Tournees sans grille tarifaire : ${sansGrille.length} — NON touchees`);
  say("     Sans grille, aucun prix a appliquer. Rattachez-les a un client, puis relancez.");

  // ------------------------------------------------- 2. adresses factices
  const factices = await prisma.$queryRawUnsafe(
    `SELECT id, first_name, last_name, email FROM drivers
      WHERE organization_id = $1::uuid AND email ILIKE '%transportos%'
      ORDER BY last_name`, org.id);
  say(`\nC. Fiches salarie portant une adresse @...transportos... : ${factices.length}`);
  factices.forEach((d) => say(`     ${(d.first_name + " " + d.last_name).padEnd(28)} ${d.email}`));
  say("     -> le domaine n'existe pas : ces adresses ne distribuent rien.");
  say("     -> elles seront EFFACEES, pas remplacees. Le compte de connexion n'est pas touche.");

  // ---------------------------------------------------------------- ecriture
  if (!APPLY) {
    say("\n================================================================");
    say(`Rien n'a ete modifie. ${aCorriger.length} tournee(s) et ${factices.length} fiche(s) seraient corrigees.`);
    say("Pour appliquer : appliquer-ca.bat");
    return;
  }

  const annulation = {
    tournees: aCorriger.map((x) => ({ id: x.id, revenue_calculated: x.caAvant, margin_net: x.margeAvant })),
    chauffeurs: factices.map((d) => ({ id: d.id, email: d.email })),
  };
  const nomAnnul = `annulation-ca-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  fs.writeFileSync(nomAnnul, JSON.stringify(annulation, null, 2), "utf8");
  say(`\nFichier d'annulation ecrit : ${nomAnnul}`);

  let n = 0;
  for (const x of aCorriger) {
    await prisma.dailyRun.update({
      where: { id: x.id },
      data: { revenue_calculated: x.caApres, margin_net: x.margeApres },
    });
    n++;
  }
  say(`-> ${n} tournee(s) corrigee(s).`);

  let m = 0;
  for (const d of factices) {
    await prisma.$executeRawUnsafe(`UPDATE drivers SET email = NULL WHERE id = $1::uuid`, d.id);
    m++;
  }
  say(`-> ${m} adresse(s) factice(s) effacee(s).`);

  const resteCa = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM daily_runs d
       JOIN LATERAL (SELECT * FROM rate_cards rc
                      WHERE rc.id = d.rate_card_id
                         OR (d.rate_card_id IS NULL AND rc.client_id = d.client_id)
                      ORDER BY (rc.id = d.rate_card_id) DESC, rc.created_at ASC LIMIT 1) g ON TRUE
      WHERE d.organization_id = $1::uuid AND d.status = 'completed'
        AND ABS(COALESCE(d.revenue_calculated,0) - (
              COALESCE(g.base_daily_flat,0)
            + COALESCE(g.unit_price_stop,0) * COALESCE(d.stops_completed,0)
            + COALESCE(g.unit_price_package,0) * GREATEST(COALESCE(d.packages_delivered,0),0)
            + COALESCE(g.bonus_relay_point,0) * GREATEST(COALESCE(d.packages_relay,0) - COALESCE(d.packages_advised_relay,0),0)
        )) > 0.01`, org.id);
  say(`Controle apres execution — CA encore incoherents (doit valoir 0) : ${resteCa[0].n}`);

  const resteMarge = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM daily_runs
      WHERE organization_id = $1::uuid AND status = 'completed'
        AND ABS(COALESCE(margin_net,0) - (COALESCE(revenue_calculated,0) - COALESCE(cost_driver,0)
            - COALESCE(cost_vehicle,0) - COALESCE(cost_fuel,0))) > 0.01`, org.id);
  say(`Controle apres execution — marges encore incoherentes (doit valoir 0) : ${resteMarge[0].n}`);

  const resteMail = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS n FROM drivers
      WHERE organization_id = $1::uuid AND email ILIKE '%transportos%'`, org.id);
  say(`Controle apres execution — adresses factices restantes (doit valoir 0) : ${resteMail[0].n}`);
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync(APPLY ? "correction-ca-applique.txt" : "correction-ca-apercu.txt",
                     L.join("\r\n"), "utf8");
  });
