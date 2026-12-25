/**
 * Controle de l'historique — base sur les anomalies reellement trouvees
 * dans la base NGBA le 21/12/2026.
 * Lancer : npx tsx tests/data-audit.test.ts
 */
import {
  auditRuns,
  auditDrivers,
  type AuditRun,
  type AuditDriverRecord,
} from "../src/lib/data-audit";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const base = (over: Partial<AuditRun> = {}): AuditRun => ({
  id: Math.random().toString(36).slice(2),
  date: "2026-06-10T00:00:00.000Z", // un mercredi
  status: "completed",
  km_start: 10000,
  km_end: 10150,
  km_total: 150,
  packages_loaded: 100,
  packages_delivered: 90,
  packages_advised: 5,
  packages_returned: 5,
  revenue_calculated: 400,
  cost_driver: 150,
  cost_vehicle: 40,
  cost_fuel: 20,
  margin_net: 190,
  rate_card_id: "rc-1",
  driver_id: "drv-1",
  driver: { pay_mode: "daily", worker_type: "salarie", daily_base_cost: 150, cost_per_package: 0 },
  driver_name: "Jean Martin",
  vehicle_plate: "AA-111-AA",
  ...over,
});

const find = (runs: AuditRun[], id: string) => auditRuns(runs).findings.find((f) => f.id === id);

// --- Une base saine ne declenche rien -------------------------------------
{
  const r = auditRuns([base(), base(), base()]);
  check("une base saine ne signale rien", r.clean === true, JSON.stringify(r.findings.map((f) => f.id)));
  check("les tournees saines sont bien comptees", r.scanned === 3);
  check("aucune tournee affectee", r.affected === 0);
}

// --- Les tournees non terminees sont ignorees ------------------------------
{
  const r = auditRuns([base({ status: "in_progress", cost_driver: 0 }), base({ status: "planned", km_end: 0 })]);
  check("les tournees non terminees sont hors controle", r.clean === true && r.scanned === 0);
}

// --- Cout chauffeur nul : 367 cas reels, 33 535 EUR -----------------------
{
  const f = find([base({ cost_driver: 0, revenue_calculated: 500 }), base({ driver_id: "drv-2" })], "cout-chauffeur-nul")!;
  check("un CA sans cout chauffeur est detecte", f !== undefined && f.count === 1);
  check("le montant en jeu est le cout chauffeur manquant", f.amount === 150, String(f.amount));
  check("c'est classe comme faussant les chiffres", f.severity === "fausse");
  check("le chauffeur est nomme dans l'exemple", f.samples[0].label.includes("Jean Martin"), f.samples[0].label);
  // Un independant sans tournee ne coute rien : mais s'il a facture, il a roule.
  const sansCA = find([base({ cost_driver: 0, revenue_calculated: 0 })], "cout-chauffeur-nul");
  check("sans chiffre d'affaires, aucune alerte", sansCA === undefined);
}

// --- Kilometrage impossible : le cas HJ-361-WC, 15 129 km en un jour ------
{
  const f = find([base({ km_start: 0, km_end: 15129, cost_vehicle: 3288.87 })], "km-impossible")!;
  check("15 129 km en une journee est impossible", f !== undefined && f.count === 1);
  check("le cout vehicule gonfle est chiffre", f.amount === 3288.87, String(f.amount));
  check("l'exemple donne le kilometrage", f.samples[0].label.includes("15"), f.samples[0].label);

  const recul = find([base({ km_start: 20000, km_end: 19000, km_total: 0 })], "km-impossible")!;
  check("un compteur qui recule est detecte", recul !== undefined);
  check("et le message le dit", recul.samples[0].label.includes("inférieur"), recul.samples[0].label);

  // Un compteur a zero est legitime : il ne doit rien declencher a lui seul.
  const zero = find([base({ km_start: 0, km_end: 180, km_total: 180 })], "km-impossible");
  check("un compteur de depart a zero reste valide", zero === undefined);

  // Compteurs absents : on ne peut rien conclure.
  const absent = find([base({ km_start: null, km_end: null })], "km-impossible");
  check("sans compteur, aucune conclusion", absent === undefined);
}

// --- Marge incoherente -----------------------------------------------------
{
  const f = find([base({ margin_net: 999 })], "marge-incoherente")!;
  check("une marge qui ne se recalcule pas est detectee", f !== undefined);
  check("l'ecart est chiffre", Math.abs(f.amount! - 809) < 0.001, String(f.amount));
  // Tolerance : un centime d'arrondi ne doit pas lever d'alerte.
  const arrondi = find([base({ margin_net: 190.005 })], "marge-incoherente");
  check("un demi-centime d'arrondi est tolere", arrondi === undefined);
}

// --- Colis : 38 cas reels --------------------------------------------------
{
  const f = find([base({ packages_loaded: 100, packages_delivered: 98, packages_advised: 5, packages_returned: 5 })], "colis-incoherent")!;
  check("plus de colis traites que charges est detecte", f !== undefined);
  check("c'est un biais, pas une fausse valeur", f.severity === "biaise");
  check("aucun montant n'est invente", f.amount === null);
  const vide = find([base({ packages_loaded: 0, packages_delivered: 0, packages_advised: 0, packages_returned: 0 })], "colis-incoherent");
  check("sans chargement declare, aucune alerte", vide === undefined);
}

// --- Carburant absent : 1 712 cas reels ------------------------------------
{
  const f = find([base({ cost_fuel: 0, km_total: 200 }), base()], "carburant-absent")!;
  check("une tournee roulee sans carburant est detectee", f !== undefined && f.count === 1);
  check("l'impact est exprime en kilometres", f.amount === 200, String(f.amount));
  check("le libelle parle bien de kilometres", (f.amountLabel || "").includes("kilom"), String(f.amountLabel));
  const arret = find([base({ cost_fuel: 0, km_total: 0 })], "carburant-absent");
  check("un vehicule a l'arret ne declenche rien", arret === undefined);
}

// --- Sans grille : 2 534 cas reels -----------------------------------------
{
  const f = find([base({ rate_card_id: null })], "sans-grille")!;
  check("un CA sans grille tarifaire est signale", f !== undefined);
  check("mais seulement a surveiller", f.severity === "surveiller");
}

// --- Dimanche : 2 cas reels ------------------------------------------------
{
  const f = find([base({ date: "2026-06-14T00:00:00.000Z" })], "dimanche")!; // dimanche
  check("une tournee du dimanche est reperee", f !== undefined);
  const lundi = find([base({ date: "2026-06-15T00:00:00.000Z" })], "dimanche");
  check("le lundi ne declenche rien", lundi === undefined);
  const sansDate = find([base({ date: null })], "dimanche");
  check("une tournee sans date ne declenche rien", sansDate === undefined);
}

// --- Classement et regroupement --------------------------------------------
{
  const runs = [
    base({ rate_card_id: null }),
    base({ rate_card_id: null }),
    base({ cost_driver: 0 }),
  ];
  const r = auditRuns(runs);
  check("ce qui fausse passe avant ce qui est a surveiller",
    r.findings[0].severity === "fausse", r.findings.map((f) => f.id).join(","));

  // Une meme tournee portant 3 anomalies ne compte qu'une fois.
  const cumul = auditRuns([base({ cost_driver: 0, cost_fuel: 0, rate_card_id: null, margin_net: 360 })]);
  check("une tournee multi-anomalies n'est comptee qu'une fois", cumul.affected === 1, String(cumul.affected));
  check("mais chaque anomalie est listee", cumul.findings.length === 3, String(cumul.findings.length));
}

// --- Exemples : les plus lourds d'abord, et pas plus de 5 ------------------
{
  const runs = Array.from({ length: 12 }, (_, i) =>
    base({
      id: `r${i}`,
      // Un chauffeur different par tournee : sans cela, 11 d'entre elles
      // seraient des 2e tournees du jour, a cout nul parfaitement legitime.
      driver_id: `d${i}`,
      driver: { pay_mode: "per_package", worker_type: "independant", daily_base_cost: 0, cost_per_package: 1 },
      packages_delivered: (i + 1) * 10,
      cost_driver: 0,
      revenue_calculated: (i + 1) * 100,
      driver_name: `Chauffeur ${i}`,
    })
  );
  const f = find(runs, "cout-chauffeur-nul")!;
  check("les exemples sont plafonnes a 5", f.samples.length === 5, String(f.samples.length));
  check("le plus lourd est en tete", f.samples[0].label.includes("Chauffeur 11"), f.samples[0].label);
  check("les 12 sont comptes malgre tout", f.count === 12);
  // 10 + 20 + ... + 120 colis a 1 EUR = 780 EUR de cout chauffeur manquant.
  check("le cumul porte sur les 12", f.amount === 780, String(f.amount));
}

// --- Robustesse ------------------------------------------------------------
{
  const r = auditRuns([]);
  check("une base vide est saine, pas en erreur", r.clean === true && r.scanned === 0);
  const sale = auditRuns([base({ revenue_calculated: NaN as any, cost_driver: undefined, margin_net: null })]);
  check("des valeurs invalides ne cassent pas le controle", Array.isArray(sale.findings));
}

// ---------------------------------------------------------------------------
// Un cout chauffeur nul n'est pas toujours une anomalie.
// Signale le 21/12/2026 : le controle accusait 236 tournees, dont 235 etaient
// parfaitement saines. Les fiches portaient bien un forfait ; c'est la regle
// qui ignorait la formule de l'application. Un controle qui crie au loup sur
// du normal cesse d'etre lu, et la vraie anomalie passe avec les autres.
// ---------------------------------------------------------------------------
{
  const jour = "2026-06-10T00:00:00.000Z";   // mercredi
  const dimanche = "2026-06-14T00:00:00.000Z";
  const forfait = { pay_mode: "daily", worker_type: "salarie", daily_base_cost: 150, cost_per_package: 0 };

  // Deux tournees le meme jour pour le meme chauffeur : la seconde ne porte
  // aucun forfait, et c'est correct.
  const deuxLeMemeJour = auditRuns([
    base({ id: "a", date: jour, driver_id: "d1", driver: forfait, cost_driver: 150, margin_net: 190 }),
    base({ id: "b", date: jour, driver_id: "d1", driver: forfait, cost_driver: 0, margin_net: 340 }),
  ]);
  check("la 2e tournee du jour n'est pas signalee",
    deuxLeMemeJour.findings.find((f) => f.id === "cout-chauffeur-nul") === undefined,
    deuxLeMemeJour.findings.map((f) => f.id).join(","));

  // Un salarie au forfait ne coute rien un dimanche : son salaire est deja
  // lisse sur les jours ouvres.
  const leDimanche = auditRuns([
    base({ id: "c", date: dimanche, driver_id: "d2", driver: forfait, cost_driver: 0, margin_net: 340 }),
  ]);
  check("le dimanche d'un salarie au forfait n'est pas signale",
    leDimanche.findings.find((f) => f.id === "cout-chauffeur-nul") === undefined);

  // Un independant au forfait, lui, est paye le dimanche ou il roule.
  const independant = auditRuns([
    base({ id: "d", date: dimanche, driver_id: "d3",
           driver: { ...forfait, worker_type: "independant" }, cost_driver: 0, margin_net: 340 }),
  ]);
  const fi = independant.findings.find((f) => f.id === "cout-chauffeur-nul");
  check("l'independant qui roule un dimanche est bien signale", fi !== undefined);
  check("et le montant attendu est chiffre", fi!.amount === 150, String(fi?.amount));

  // Le vrai cas : 1re tournee, jour ouvre, fiche renseignee, cout a zero.
  const vraie = auditRuns([
    base({ id: "e", date: jour, driver_id: "d4", driver: forfait, cost_driver: 0, margin_net: 340 }),
  ]);
  const fv = vraie.findings.find((f) => f.id === "cout-chauffeur-nul")!;
  check("la vraie anomalie reste signalee", fv !== undefined);
  check("le message dit le montant qui manque",
    fv.samples[0].label.includes("150.00"), fv.samples[0].label);

  // Une fiche sans aucun tarif : rien a recalculer, donc rien a reprocher.
  const sansFiche = auditRuns([
    base({ id: "f", date: jour, driver_id: "d5", driver: null, cost_driver: 0, margin_net: 340 }),
  ]);
  check("sans fiche chauffeur, aucune accusation",
    sansFiche.findings.find((f) => f.id === "cout-chauffeur-nul") === undefined);

  // Au colis : le cout depend des colis livres, pas du rang dans la journee.
  const auColis = auditRuns([
    base({ id: "g", date: jour, driver_id: "d6",
           driver: { pay_mode: "per_package", worker_type: "independant", daily_base_cost: 0, cost_per_package: 1.1 },
           packages_delivered: 90, cost_driver: 0, margin_net: 340 }),
  ]);
  const fc = auColis.findings.find((f) => f.id === "cout-chauffeur-nul")!;
  check("le chauffeur au colis est signale", fc !== undefined);
  check("avec 90 colis a 1,10 EUR", Math.abs(fc.amount! - 99) < 0.01, String(fc.amount));
}


/* --------------------------------------------------------------------------
 * Controle des FICHES salarie.
 *
 * Le cas reel qui a motive ce controle : deux fiches au meme nom, l'une
 * tarifee, l'autre vide, et les tournees qui se repartissent entre les deux.
 * Le script de correction voyait << fiche sans tarif >> et renvoyait le
 * probleme au client, alors que la fiche existait, bien remplie, a cote.
 * ----------------------------------------------------------------------- */

const fiche = (o: Partial<AuditDriverRecord> & { id: string }): AuditDriverRecord => ({
  first_name: "jean",
  last_name: "dupont",
  status: "active",
  employment_type: "CDI",
  worker_type: "salarie",
  pay_mode: "daily",
  daily_base_cost: 0,
  cost_per_package: 0,
  hourly_cost: 0,
  run_count: 0,
  ...o,
});

{
  const r = auditDrivers([
    fiche({ id: "a", daily_base_cost: 120, run_count: 200 }),
    fiche({ id: "b", run_count: 2 }),
  ]);
  check("deux fiches au meme nom sont signalees comme doublon", r.length === 1 && r[0].kind === "doublon");
  check("le doublon porte les deux fiches", r[0].records.length === 2);
  check("la fiche vide est marquee sans tarif", r[0].records.find((x) => x.id === "b")?.hasRate === false);
  check("la fiche tarifee est marquee avec tarif", r[0].records.find((x) => x.id === "a")?.hasRate === true);
  check("le remede dit de reaffecter puis d'archiver", /archivez/i.test(r[0].fix));
  check("le remede dit de ne pas supprimer", /Ne supprimez pas/i.test(r[0].fix));
}

{
  // Deux fiches tarifees : le remede change, on ne sait pas laquelle fait foi.
  const r = auditDrivers([
    fiche({ id: "a", daily_base_cost: 120, run_count: 100 }),
    fiche({ id: "b", cost_per_package: 1.2, run_count: 100 }),
  ]);
  check("deux fiches tarifees restent un doublon", r.length === 1);
  check("le remede demande de trancher laquelle fait foi", /laquelle fait foi/i.test(r[0].fix));
  check("l'explication parle du double comptage", /deux fois/i.test(r[0].why));
}

{
  // Une fiche archivee ne fausse plus rien : elle ne doit pas etre comptee.
  const r = auditDrivers([
    fiche({ id: "a", daily_base_cost: 120, run_count: 200 }),
    fiche({ id: "b", run_count: 2, deleted_at: new Date("2026-01-01") }),
  ]);
  check("une fiche archivee ne cree pas de doublon", r.length === 0);
}

{
  // Fiche seule, sans tarif, mais qui porte des tournees.
  const r = auditDrivers([fiche({ id: "a", last_name: "seul", run_count: 7 })]);
  check("une fiche sans tarif qui sert est signalee", r.length === 1 && r[0].kind === "sans-tarif");
  check("le nombre de tournees apparait dans l'explication", r[0].why.includes("7"));
}

{
  // Fiche sans tarif mais sans aucune tournee : rien n'est fausse, on se tait.
  const r = auditDrivers([fiche({ id: "a", last_name: "inutilise", run_count: 0 })]);
  check("une fiche sans tarif et sans tournee n'est pas signalee", r.length === 0);
}

{
  // Une fiche deja signalee comme doublon ne doit pas etre signalee deux fois.
  const r = auditDrivers([
    fiche({ id: "a", daily_base_cost: 120, run_count: 200 }),
    fiche({ id: "b", run_count: 2 }),
  ]);
  check("la fiche vide d'un doublon n'est pas signalee une seconde fois", r.length === 1);
}

{
  // La casse et les espaces ne doivent pas empecher de voir le doublon.
  const r = auditDrivers([
    fiche({ id: "a", first_name: "  Florian ", last_name: "MENCONI", daily_base_cost: 99, run_count: 50 }),
    fiche({ id: "b", first_name: "florian", last_name: "menconi ", run_count: 2 }),
  ]);
  check("le doublon est vu malgre la casse et les espaces", r.length === 1 && r[0].kind === "doublon");
}

{
  // Le taux horaire compte comme un tarif.
  const r = auditDrivers([fiche({ id: "a", last_name: "horaire", hourly_cost: 14, run_count: 5 })]);
  check("un taux horaire vaut tarif renseigne", r.length === 0);
}

{
  const r = auditDrivers([
    fiche({ id: "a", last_name: "seul", run_count: 7 }),
    fiche({ id: "b", first_name: "x", last_name: "double", daily_base_cost: 50, run_count: 1 }),
    fiche({ id: "c", first_name: "x", last_name: "double", run_count: 1 }),
  ]);
  check("les doublons passent avant les fiches sans tarif", r[0].kind === "doublon" && r[1].kind === "sans-tarif");
}

/* --------------------------------------------------------------------------
 * Cout vehicule nul, et kilometrage de tournee aberrant.
 *
 * Deux familles nees d'un cas reel : HD-204-EB portait 1 000 EUR/mois de
 * location, mais ses tournees d'aout avaient ete cloturees quand la fiche
 * etait encore vide. Elles affichaient un camion gratuit, et personne ne le
 * voyait. En face, un km_total de 15 129 sur une seule journee faisait porter
 * 3 288,87 EUR de cout vehicule a une tournee de 200 km.
 * ----------------------------------------------------------------------- */

const camion = (loyer: number) => ({
  ownership_type: "rented",
  fixed_monthly_cost: 0,
  insurance_monthly_cost: 0,
  rental_monthly_cost: loyer,
});

const tournee = (o: Partial<AuditRun> & { id: string }): AuditRun => ({
  date: "2026-08-19", // un mercredi ouvre
  status: "completed",
  revenue_calculated: 200,
  cost_driver: 70,
  cost_vehicle: 0,
  cost_fuel: 20,
  margin_net: 110,
  km_total: 180,
  vehicle_id: "v1",
  vehicle: camion(1000),
  ...o,
});

const famille = (r: ReturnType<typeof auditRuns>, id: string) => r.findings.find((f) => f.id === id);

{
  const r = auditRuns([tournee({ id: "a" })]);
  const f = famille(r, "cout-vehicule-nul");
  check("un camion loue sans cout sur la tournee est signale", !!f);
  // 1 000 / 25,33 jours ouvres = 39,48 EUR
  check("le loyer impute vaut la mensualite lissee", Math.abs((f!.amount ?? 0) - 1000 / 25.33) < 0.01, String(f!.amount));
  check("le montant est annonce comme un plancher", /au minimum/.test(f!.amountLabel ?? ""));
}

{
  // 2e tournee du meme vehicule le meme jour : la part fixe est deja imputee.
  const r = auditRuns([
    tournee({ id: "a", cost_vehicle: 39.48 }),
    tournee({ id: "b" }),
  ]);
  check("la 2e tournee du meme vehicule dans la journee n'est pas accusee", !famille(r, "cout-vehicule-nul"));
}

{
  // Dimanche : la mensualite est lissee sur les jours ouvres, rien n'est du.
  const r = auditRuns([tournee({ id: "a", date: "2026-08-23" })]);
  check("un dimanche ne porte aucune part fixe", !famille(r, "cout-vehicule-nul"));
}

{
  const r = auditRuns([tournee({ id: "a", vehicle: camion(0) })]);
  check("un vehicule sans loyer n'est pas accuse", !famille(r, "cout-vehicule-nul"));
}

{
  const r = auditRuns([tournee({ id: "a", vehicle: null })]);
  check("une tournee sans fiche vehicule n'est pas accusee", !famille(r, "cout-vehicule-nul"));
}

{
  const r = auditRuns([tournee({ id: "a", cost_vehicle: 39.48 })]);
  check("une tournee qui porte deja son loyer n'est pas accusee", !famille(r, "cout-vehicule-nul"));
}

{
  // Le cas HJ-361-WC du 14/09 : 15 129 km et 3 288,87 EUR de vehicule.
  const r = auditRuns([tournee({ id: "a", km_total: 15129, cost_vehicle: 3288.87 })]);
  const f = famille(r, "km-total-aberrant");
  check("un km_total de 15 129 est signale", !!f);
  check("le montant en jeu est le cout vehicule gonfle", Math.abs((f!.amount ?? 0) - 3288.87) < 0.01);
  check("l'exemple cite le kilometrage", f!.samples[0].label.includes("15"));
}

{
  // Un km_total aberrant ne doit pas ETRE AUSSI accuse de cout vehicule nul :
  // sur un kilometrage faux, le loyer attendu n'a aucun sens.
  const r = auditRuns([tournee({ id: "a", km_total: 15129, cost_vehicle: 0 })]);
  check("un kilometrage aberrant releve de sa famille, pas du cout nul", !famille(r, "cout-vehicule-nul"));
  check("et il est bien signale comme aberrant", !!famille(r, "km-total-aberrant"));
}

{
  const r = auditRuns([tournee({ id: "a", km_total: 500 })]);
  check("500 km exactement reste acceptable", !famille(r, "km-total-aberrant"));
  const r2 = auditRuns([tournee({ id: "b", km_total: 501 })]);
  check("501 km bascule en aberrant", !!famille(r2, "km-total-aberrant"));
}

{
  // Deux vehicules differents le meme jour : chacun porte sa part fixe.
  const r = auditRuns([
    tournee({ id: "a", vehicle_id: "v1" }),
    tournee({ id: "b", vehicle_id: "v2" }),
  ]);
  check("deux vehicules distincts sont accuses chacun", famille(r, "cout-vehicule-nul")!.count === 2);
}

/* --------------------------------------------------------------------------
 * Le cout du jour peut etre porte par l'autre tournee. Fausses alertes
 * constatees le 25/12/2026 : l'ordre des tournees d'un meme jour est arbitraire.
 * ----------------------------------------------------------------------- */
{
  const jour = "2026-12-18T00:00:00.000Z";
  const zero = base({ id: "z", date: jour, cost_driver: 0, margin_net: 340 });
  const paye = base({ id: "p", date: jour });
  check("le forfait porte par la 2e tournee n'accuse pas la 1re",
    !famille(auditRuns([zero, paye]), "cout-chauffeur-nul"));
  check("ni dans l'autre ordre", !famille(auditRuns([paye, zero]), "cout-chauffeur-nul"));
  const aucun = famille(auditRuns([zero, { ...zero, id: "z2" }]), "cout-chauffeur-nul");
  check("deux tournees sans aucun forfait : une seule alerte, pour un forfait",
    aucun?.count === 1 && aucun?.amount === 150, JSON.stringify(aucun));
  check("le forfait de la veille ne couvre pas le jour",
    !!famille(auditRuns([zero, base({ id: "v", date: "2026-12-17T00:00:00.000Z" })]), "cout-chauffeur-nul"));

  const colis = { pay_mode: "per_package", worker_type: "independant", daily_base_cost: 0, cost_per_package: 1 };
  check("au colis, chaque tournee doit porter son cout",
    famille(auditRuns([{ ...zero, driver: colis }, { ...paye, driver: colis }]), "cout-chauffeur-nul")?.count === 1);

  check("le loyer porte par la 2e tournee n'accuse pas la 1re",
    !famille(auditRuns([tournee({ id: "a" }), tournee({ id: "b", cost_vehicle: 39.48 })]), "cout-vehicule-nul"));
  check("une simple penalite au km ne vaut pas le loyer",
    !!famille(auditRuns([tournee({ id: "a" }), tournee({ id: "b", cost_vehicle: 4 })]), "cout-vehicule-nul"));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
