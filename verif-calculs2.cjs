/**
 * VERIF 3 : les charges fixes des vehicules sont-elles comptees DEUX FOIS ?
 * Lecture seule. Ecrit verif-calculs2.txt.
 */
const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const prisma = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (n) => Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";

(async () => {
  const org = await prisma.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); return; }
  const st = org.settings_json || {};
  const orgId = org.id;

  say("================================================================");
  say(" LES CHARGES FIXES DES VEHICULES SONT-ELLES COMPTEES DEUX FOIS ?");
  say("================================================================");
  say("");

  // ---- 1. Les 7 postes de Parametres, un par un -------------------------
  const postes = [
    ["cost_rent", "Loyer du local"],
    ["cost_office_salaries", "Salaires administratifs"],
    ["cost_insurances", "Assurances"],
    ["cost_admin_vehicles", "Vehicules administratifs"],
    ["cost_software", "Logiciels"],
    ["cost_fees", "Honoraires"],
    ["cost_others", "Autres"],
  ];
  say("--- 1. LES 7 POSTES SAISIS DANS PARAMETRES ---");
  let somme = 0;
  for (const [k, lib] of postes) {
    const v = Number(st[k] || 0);
    somme += v;
    say("  " + lib.padEnd(28) + " " + eur(v).padStart(14) + "   (" + k + ")");
  }
  say("  " + "".padEnd(28, "-") + " " + "".padStart(14, "-"));
  say("  " + "SOMME".padEnd(28) + " " + eur(somme).padStart(14));
  say("  " + "monthly_total_fixed_costs".padEnd(28) + " " + eur(st.monthly_total_fixed_costs).padStart(14));
  say("");

  // ---- 2. Le cout mensuel reel de la flotte ----------------------------
  const vehs = await prisma.vehicle.findMany({
    where: { organization_id: orgId, deleted_at: null, status: "active" },
    select: { plate_number: true, ownership_type: true, lessor_name: true,
              fixed_monthly_cost: true, rental_monthly_cost: true, insurance_monthly_cost: true,
              monthly_km_limit: true, extra_km_cost: true },
    orderBy: { plate_number: "asc" },
  });
  say("--- 2. LE COUT MENSUEL DE LA FLOTTE, DEJA IMPUTE AUX TOURNEES ---");
  let flotte = 0, sansCout = [], sansLimite = [];
  const parMontant = {};
  for (const v of vehs) {
    const tot = Number(v.fixed_monthly_cost || 0) + Number(v.rental_monthly_cost || 0) + Number(v.insurance_monthly_cost || 0);
    flotte += tot;
    if (tot <= 0) sansCout.push(v.plate_number);
    if (!v.monthly_km_limit || Number(v.monthly_km_limit) <= 0) sansLimite.push(v.plate_number);
    parMontant[tot] = (parMontant[tot] || 0) + 1;
  }
  say("  Vehicules actifs : " + vehs.length);
  for (const m of Object.keys(parMontant).sort((a, b) => b - a))
    say("    " + parMontant[m] + " vehicule(s) a " + eur(m) + "/mois");
  say("  TOTAL FLOTTE : " + eur(flotte) + "/mois");
  if (sansCout.length) say("  >>> SANS COUT MENSUEL : " + sansCout.join(", "));
  else say("  Tous les vehicules actifs portent un cout mensuel.");
  if (sansLimite.length) say("  >>> SANS FORFAIT KM (aucune penalite possible) : " + sansLimite.join(", "));
  say("");

  // ---- 3. Le verdict ---------------------------------------------------
  say("--- 3. Y A-T-IL DOUBLON ? ---");
  say("  Charges fixes administratives (Parametres) : " + eur(somme));
  say("  Cout flotte (impute tournee par tournee)   : " + eur(flotte));
  say("  Les deux sont soustraits du meme resultat.");
  say("");
  const suspects = postes.filter(([k]) => Number(st[k] || 0) > 0 && (k === "cost_admin_vehicles" || k === "cost_others" || k === "cost_insurances"));
  for (const [k, lib] of suspects) {
    const v = Number(st[k] || 0);
    const ratio = flotte > 0 ? v / flotte : 0;
    say("  * " + lib + " = " + eur(v));
    if (ratio > 0.5) say("      >>> ALERTE : proche du cout total de la flotte (" + Math.round(ratio * 100) + " %). Doublon probable.");
    else say("      (soit " + Math.round(ratio * 100) + " % du cout flotte — a confirmer par vous)");
  }
  say("");
  say("  Si l'un de ces postes contient la LOCATION DES CAMIONS,");
  say("  alors la flotte est payee deux fois dans le resultat,");
  say("  et le deficit affiche est faux de ce montant chaque mois.");
  say("");

  // ---- 4. Les penalites de depassement reellement imputees -------------
  const pen = await prisma.$queryRawUnsafe(
    "SELECT COUNT(*)::int AS n, COALESCE(SUM(cost_vehicle),0) AS cv FROM daily_runs WHERE organization_id = $1::uuid AND status = 'completed'", orgId);
  say("--- 4. REPERES ---");
  say("  Tournees terminees : " + pen[0].n + "   cout vehicule cumule : " + eur(pen[0].cv));
  const jours = 25.33;
  say("  Base journaliere theorique : " + eur(flotte / jours) + "/jour pour toute la flotte");
  say("  Charges admin proratisees  : " + eur(somme / jours) + "/jour");
  say("");
  say("Fin.");
})()
  .catch((e) => say("ERREUR : " + e.message))
  .finally(async () => {
    await prisma.$disconnect();
    fs.writeFileSync("verif-calculs2.txt", L.join("\r\n"), "utf8");
  });
