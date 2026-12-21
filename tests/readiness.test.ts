/**
 * Fiabilite des chiffres : ce que l'ecran a le droit d'affirmer.
 *
 * Ce que ces tests protegent : qu'un espace mal renseigne ne soit JAMAIS declare
 * fiable. Un outil de pilotage qui presente une marge fausse avec le meme aplomb
 * qu'une marge juste est pire qu'un outil qui n'affiche rien.
 *
 * Lancer : npx tsx tests/readiness.test.ts
 */
import { computeReadiness, driverHasCost, rateCardHasPrice } from "../src/lib/readiness";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const vide = {
  vehicles: [],
  drivers: [],
  clientsCount: 0,
  rateCards: [],
  completedRunsCount: 0,
  monthlyFixedCosts: 0,
  subscriptionStatus: "trialing",
};

// --- Espace neuf -----------------------------------------------------------
const neuf = computeReadiness(vide);
check("un espace vide n'est jamais declare fiable", neuf.trustworthy === false);
check("un espace vide a un score nul", neuf.score === 0, String(neuf.score));
check(
  "un espace vide liste les postes faussant la marge (l'usure est sans objet : aucun véhicule en propriété)",
  neuf.distorting.length === 7,
  neuf.distorting.map((d) => d.id).join(", ")
);

// --- Espace complet --------------------------------------------------------
const complet = computeReadiness({
  vehicles: [
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0.1, fixed_monthly_cost: 300, rental_monthly_cost: 0, insurance_monthly_cost: 80 },
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0.12, fixed_monthly_cost: 0, rental_monthly_cost: 450, insurance_monthly_cost: 90 },
  ],
  drivers: [
    { status: "active", worker_type: "salarie", pay_mode: "daily", daily_base_cost: 150 },
    { status: "active", worker_type: "independant", pay_mode: "per_package", cost_per_package: 0.85 },
  ],
  clientsCount: 2,
  rateCards: [{ status: "active", pricing_mode: "per_package", unit_price_package: 1.5 }],
  completedRunsCount: 120,
  monthlyFixedCosts: 4500,
  subscriptionStatus: "active",
});
check("un espace complet est declare fiable", complet.trustworthy === true,
  complet.distorting.map((d) => d.id).join(", "));
check("un espace complet atteint 100", complet.score === 100, String(complet.score));

// --- Le cas reel de NGBA : tout est la SAUF l'usure au km ------------------
const sansUsure = computeReadiness({
  ...complet ? {} : {},
  vehicles: [
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0, fixed_monthly_cost: 300, rental_monthly_cost: 0, insurance_monthly_cost: 80 },
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0, fixed_monthly_cost: 0, rental_monthly_cost: 450, insurance_monthly_cost: 90 },
  ],
  drivers: [{ status: "active", pay_mode: "daily", daily_base_cost: 150 }],
  clientsCount: 1,
  rateCards: [{ status: "active", unit_price_package: 1.5 }],
  completedRunsCount: 2500,
  monthlyFixedCosts: 4500,
  subscriptionStatus: "active",
});
check("un parc sans cout d'usure n'est pas fiable", sansUsure.trustworthy === false);
check("le poste signale est bien l'usure au km",
  sansUsure.distorting.length === 1 && sansUsure.distorting[0].id === "usure-km",
  sansUsure.distorting.map((d) => d.id).join(", "));
check("le score reste eleve mais pas parfait", sansUsure.score > 70 && sansUsure.score < 100, String(sansUsure.score));

// --- Saisie partielle ------------------------------------------------------
const partiel = computeReadiness({
  ...vide,
  vehicles: [
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0.1, fixed_monthly_cost: 300 },
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0, fixed_monthly_cost: 0 },
  ],
  drivers: [{ status: "active", pay_mode: "daily", daily_base_cost: 150 }],
  clientsCount: 1,
  rateCards: [{ status: "active", unit_price_package: 1.5 }],
});
const usure = partiel.steps.find((s) => s.id === "usure-km")!;
check("une saisie partielle est marquee incomplete, pas manquante", usure.status === "incomplet", usure.status);
check("le detail dit combien sur combien", usure.detail === "1 sur 2 en propriété", String(usure.detail));

// --- Vehicules et chauffeurs inactifs : hors perimetre ---------------------
const avecInactifs = computeReadiness({
  ...vide,
  vehicles: [
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0.1, fixed_monthly_cost: 300 },
    { status: "inactive", ownership_type: "owned", internal_cost_per_km: 0, fixed_monthly_cost: 0 },
  ],
  drivers: [
    { status: "active", pay_mode: "daily", daily_base_cost: 150 },
    { status: "archived", pay_mode: "daily", daily_base_cost: 0 },
  ],
});
const u2 = avecInactifs.steps.find((s) => s.id === "usure-km")!;
const c2 = avecInactifs.steps.find((s) => s.id === "cout-chauffeur")!;
check("un vehicule inactif ne compte pas comme manquant", u2.status === "ok", u2.detail || "");
check("un chauffeur archive ne compte pas comme manquant", c2.status === "ok", c2.detail || "");

// --- Mode de remuneration --------------------------------------------------
check("un independant paye au colis est valide par cost_per_package",
  driverHasCost({ pay_mode: "per_package", cost_per_package: 0.85 }) === true);
check("un independant au colis sans tarif est invalide",
  driverHasCost({ pay_mode: "per_package", cost_per_package: 0 }) === false);
check("un salarie est valide par son forfait journalier",
  driverHasCost({ pay_mode: "daily", daily_base_cost: 150 }) === true);
check("un salarie dont seul le tarif au colis est rempli reste invalide",
  driverHasCost({ pay_mode: "daily", daily_base_cost: 0, cost_per_package: 2 }) === false);

// --- Grilles ---------------------------------------------------------------
check("une grille au forfait journalier est valide", rateCardHasPrice({ base_daily_flat: 180 }) === true);
check("une grille a l'arret est valide", rateCardHasPrice({ unit_price_stop: 2.2 }) === true);
check("une grille entierement a zero est invalide", rateCardHasPrice({ unit_price_package: 0 }) === false);

// --- Robustesse ------------------------------------------------------------
const sale = computeReadiness({
  ...vide,
  vehicles: [{ internal_cost_per_km: "abc", fixed_monthly_cost: null }] as any,
  drivers: [{ daily_base_cost: undefined }] as any,
});
check("une valeur non numerique ne casse pas le calcul", Number.isFinite(sale.score));
check("un vehicule sans statut est considere actif", (sale.steps.find((s) => s.id === "vehicules")!).status === "ok");


// --- Flotte entierement LOUEE : l'usure au km est sans objet ---------------
// Cas reel de NGBA : 18 vehicules actifs, tous en location. Le calcul de marge
// exclut deja l'usure d'un vehicule loue, et le formulaire ne propose meme pas
// le champ. Reclamer sa saisie reviendrait a demander l'impossible.
const flotteLouee = computeReadiness({
  vehicles: [
    { status: "active", ownership_type: "rented", internal_cost_per_km: 0, rental_monthly_cost: 450, insurance_monthly_cost: 90 },
    { status: "active", ownership_type: "rented", internal_cost_per_km: 0, rental_monthly_cost: 500, insurance_monthly_cost: 95 },
  ],
  drivers: [{ status: "active", pay_mode: "daily", daily_base_cost: 150 }],
  clientsCount: 1,
  rateCards: [{ status: "active", unit_price_package: 1.5 }],
  completedRunsCount: 2500,
  monthlyFixedCosts: 18450,
  subscriptionStatus: "active",
});
const usureLouee = flotteLouee.steps.find((s) => s.id === "usure-km")!;
check("flotte 100 % louee : l'usure au km est sans objet", usureLouee.status === "ok", usureLouee.status);
check("flotte 100 % louee : l'usure ne fausse plus la marge", usureLouee.distortsMargin === false);
check("flotte 100 % louee : le detail le dit explicitement",
  (usureLouee.detail || "").includes("sans objet"), String(usureLouee.detail));
check("flotte 100 % louee entierement renseignee : espace fiable", flotteLouee.trustworthy === true,
  flotteLouee.distorting.map((d) => d.id).join(", "));

// --- Flotte mixte : seuls les vehicules en propriete comptent -------------
const mixte = computeReadiness({
  ...vide,
  vehicles: [
    { status: "active", ownership_type: "rented", internal_cost_per_km: 0, rental_monthly_cost: 450 },
    { status: "active", ownership_type: "owned", internal_cost_per_km: 0, fixed_monthly_cost: 300 },
  ],
});
const usureMixte = mixte.steps.find((s) => s.id === "usure-km")!;
check("flotte mixte : seul le vehicule en propriete est reclame",
  usureMixte.status === "manquant" && (usureMixte.detail || "").includes("sur 1"), String(usureMixte.detail));

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
