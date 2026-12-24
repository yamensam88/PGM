/**
 * finance.ts — Source de verite UNIQUE pour le calcul de rentabilite des tournees.
 *
 * Regles metier (confirmees avec la Direction / le terrain) :
 *  - Le chiffre d'affaires est facture UNIQUEMENT sur les colis LIVRES. Le modele de
 *    reference est le formulaire "Creer une Nouvelle Tournee" : l'exploitant saisit
 *    DIRECTEMENT le nombre de colis livres (packages_delivered). Les colis charges,
 *    avises et retours ne servent qu'au suivi de performance, jamais a facturer.
 *  - Le cout chauffeur (salaire journalier) et le cout vehicule FIXE (mensualites
 *    lissees) sont des charges FIXES subies que le chauffeur/vehicule tourne ou non :
 *    ils sont imputes UNE SEULE FOIS PAR JOUR, sur la premiere tournee du jour.
 *  - Cout vehicule VARIABLE :
 *      owned  -> km x cout km interne
 *      rented -> penalite sur les km au-dela du forfait mensuel (defaut 4000 km/mois).
 *                On ne facture PAS le cout km interne sur un vehicule loue.
 *
 * Fonctions PURES (aucun acces DB), utilisees a l'identique par le flux live
 * (createRun / finishRun / updateRun / saveUnifiedDelivery) et par le retroactif.
 */

import { countWorkingDays } from "@/lib/calendar";

export const WORKING_DAYS_PER_MONTH = 25.33;
export const DEFAULT_MONTHLY_KM_LIMIT = 4000;
export const DEFAULT_EXTRA_KM_COST = 0.18;

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export interface RateLike {
  base_daily_flat?: unknown;
  unit_price_stop?: unknown;
  unit_price_package?: unknown;
  bonus_relay_point?: unknown;
  /**
   * Prix du kilometre parcouru. Certains donneurs d'ordre ne paient ni au colis
   * ni a l'arret, mais au kilometre : sans cette ligne, leur chiffre d'affaires
   * valait zero et toutes leurs tournees paraissaient deficitaires.
   */
  unit_price_km?: unknown;
}

export function resolveRateCard(run: any): RateLike | null {
  if (run?.rate_card) return run.rate_card;
  if (run?.client?.rate_cards?.length) return run.client.rate_cards[0];
  return null;
}

/**
 * DERIVATION UNIQUE des colis factures, a partir de ce que l'utilisateur saisit.
 *
 * ── La regle, etablie sur les donnees ───────────────────────────────────────
 *
 * LES COLIS RELAIS S'AJOUTENT AU CHARGEMENT. Ils ne sont pas preleves dessus.
 *
 * Ce n'est pas une interpretation : sur 1 159 tournees portant des relais,
 * 1 158 verifient directs + avises + retours = charges, les relais venant EN
 * PLUS. Exemple reel du 21/12 : 81 charges, 76 directs, 5 avises, 16 relais,
 * et un CA enregistre de 118,80 EUR = 76 x 1,50 + 16 x 0,30.
 *
 * ── L'erreur evitee ─────────────────────────────────────────────────────────
 *
 * J'avais conclu l'inverse, en me fiant au libelle << Colis relais (EUR) >> de
 * la grille : un prix et non un supplement, donc un colis preleve sur le
 * chargement. Le raisonnement etait coherent et il etait faux. Applique, il
 * aurait retire 16 colis des 76 directs de l'exemple ci-dessus : 94,80 EUR au
 * lieu de 118,80. Une SOUS-facturation de 24 EUR sur une tournee, repetee sur
 * 1 159 tournees.
 *
 * Un libelle d'interface ne vaut pas une mesure. La base disait l'inverse, et
 * c'est la base qui a raison.
 *
 * ── Ce que cette fonction fait ──────────────────────────────────────────────
 *
 * Elle reproduit l'arithmetique de la cloture dispatch, qui est celle qui a
 * produit vos 2 569 tournees. L'app chauffeur, elle, prelevait les relais sur
 * le chargement : elle SOUS-facturait. Elle n'a jamais servi (0 tournee), mais
 * le premier qui s'en serait servi aurait facture 20 % de moins sans le voir.
 */
export interface DeliveredInput {
  /** Colis directs charges au depart. Les relais ne sont PAS dedans. */
  loaded?: unknown;
  /** Colis confies pour un point relais, en plus du chargement direct. */
  relayPlanned?: unknown;
  /** Colis directs non remis (client absent). */
  advisedDirect?: unknown;
  /** Colis relais non remis. */
  advisedRelay?: unknown;
  /** Colis directs rentres au depot. */
  returned?: unknown;
}

export function deriveDeliveredPackages(input: DeliveredInput): {
  directDelivered: number;
  relayDelivered: number;
} {
  const loaded = Math.max(0, num(input.loaded));
  const relayPlanned = Math.max(0, num(input.relayPlanned));
  const advisedDirect = Math.max(0, num(input.advisedDirect));
  const advisedRelay = Math.max(0, num(input.advisedRelay));
  const returned = Math.max(0, num(input.returned));

  // Les deux flux sont independants : ce qui n'est pas remis en direct sort des
  // directs, ce qui n'est pas remis en relais sort des relais. Rien ne circule
  // de l'un a l'autre.
  const directDelivered = Math.max(0, loaded - advisedDirect - returned);
  const relayDelivered = Math.max(0, relayPlanned - advisedRelay);

  return { directDelivered, relayDelivered };
}

export function computeRunRevenue(run: any): number {
  const rc = resolveRateCard(run);
  const baseFlat = num(rc?.base_daily_flat);
  const priceStop = num(rc?.unit_price_stop);
  const priceParcel = num(rc?.unit_price_package);
  const bonusRelay = num(rc?.bonus_relay_point);
  // CA aligné sur la clôture (updateRun) : livrés DIRECTS = packages_delivered (déjà net),
  // relais livrés = packages_relay − packages_advised_relay, collectés = stops_completed.
  const priceKm = num(rc?.unit_price_km);
  const collected = num(run?.stops_completed);
  const directDelivered = Math.max(0, num(run?.packages_delivered));
  const relayDelivered = Math.max(0, num(run?.packages_relay) - num(run?.packages_advised_relay));
  const km = Math.max(0, num(run?.km_total));
  return (
    baseFlat +
    priceStop * collected +
    priceParcel * directDelivered +
    bonusRelay * relayDelivered +
    priceKm * km
  );
}

/**
 * Cout d'un chauffeur pour UNE tournee, selon son mode de remuneration :
 *  - "per_package" (au colis) : tarif x colis LIVRES sur la tournee. 100% variable,
 *    facture a chaque tournee (pas de logique "une fois par jour"), aucun cout a l'arret.
 *  - sinon "daily" (forfait journalier) : charge fixe imputee UNE SEULE FOIS par jour.
 */
export function driverCostFor(driver: any, deliveredPackages: number, isFirstDriverRunOfDay: boolean, isWorkingDay: boolean = true): number {
  if (!driver) return 0;
  if (driver.pay_mode === "per_package") {
    return num(driver.cost_per_package) * Math.max(0, num(deliveredPackages));
  }
  if (!isFirstDriverRunOfDay) return 0;
  // Forfait journalier. Le salaire d'un SALARIÉ est déjà lissé sur les jours ouvrés (÷ 25,33) :
  // on n'ajoute donc AUCUNE part fixe un dimanche / jour férié. Un INDÉPENDANT au forfait est
  // lui réellement payé chaque jour où il roule (dimanche/férié inclus).
  if (!isWorkingDay && driver.worker_type !== "independant") return 0;
  return num(driver.daily_base_cost);
}

export function computeDriverCost(run: any, isFirstDriverRunOfDay: boolean, isWorkingDay: boolean = true): number {
  return driverCostFor(run?.driver, num(run?.packages_delivered), isFirstDriverRunOfDay, isWorkingDay);
}

export function computeVehicleCost(
  run: any,
  opts: { isFirstVehicleRunOfDay: boolean; kmBeforeThisRun: number; isWorkingDay?: boolean }
): number {
  const v = run?.vehicle ?? {};
  // Part fixe (mensualités lissées) : déjà répartie sur les jours ouvrés -> pas de part fixe le dim/férié.
  const fixed = (opts.isFirstVehicleRunOfDay && opts.isWorkingDay !== false)
    ? (num(v.fixed_monthly_cost) + num(v.rental_monthly_cost) + num(v.insurance_monthly_cost)) /
      WORKING_DAYS_PER_MONTH
    : 0;
  const km = num(run?.km_total);
  let variable = 0;
  if (v.ownership_type === "rented") {
    // Aligné sur le calcul live : si AUCUNE limite km n'est configurée (<= 0),
    // on n'applique AUCUNE pénalité (0 = "pas de limite"), pas un défaut de 4000.
    const limit = num(v.monthly_km_limit);
    if (limit > 0) {
      const extra = num(v.extra_km_cost) || DEFAULT_EXTRA_KM_COST;
      const before = Math.max(0, num(opts.kmBeforeThisRun));
      if (before >= limit) {
        variable = km * extra;
      } else if (before + km > limit) {
        variable = (before + km - limit) * extra;
      } else {
        variable = 0;
      }
    } else {
      variable = 0;
    }
  } else {
    variable = km * num(v.internal_cost_per_km);
  }
  return fixed + variable;
}

export interface RunFinancialContext {
  isFirstDriverRunOfDay: boolean;
  isFirstVehicleRunOfDay: boolean;
  vehicleKmBeforeThisRun: number;
}

export interface RunFinancials {
  revenue: number;
  costDriver: number;
  costVehicle: number;
  costFuel: number;
  marginNet: number;
}

export function computeRunFinancials(run: any, ctx: RunFinancialContext): RunFinancials {
  const d = run?.date ? new Date(run.date) : null;
  const isWorkingDay = d ? countWorkingDays(d, d) > 0 : true;
  const revenue = computeRunRevenue(run);
  const costDriver = computeDriverCost(run, ctx.isFirstDriverRunOfDay, isWorkingDay);
  const costVehicle = computeVehicleCost(run, {
    isFirstVehicleRunOfDay: ctx.isFirstVehicleRunOfDay,
    kmBeforeThisRun: ctx.vehicleKmBeforeThisRun,
    isWorkingDay,
  });
  const costFuel = num(run?.cost_fuel);
  const marginNet = revenue - costDriver - costVehicle - costFuel;
  return { revenue, costDriver, costVehicle, costFuel, marginNet };
}

/**
 * DECOMPOSITION DU CA, ligne a ligne.
 *
 * Pourquoi : un total de 118,80 EUR ne se verifie pas. 76 x 1,50 + 16 x 0,30,
 * si. Tant que le calcul reste un nombre, personne ne peut le contredire — ni
 * l'exploitant qui connait sa tournee, ni le client dont la grille est peut-etre
 * mal saisie, ni le developpeur qui a cru comprendre la regle. Affiche en clair,
 * il se fait corriger le premier jour au lieu du troisieme mois.
 *
 * C'est aussi le controle que je n'avais pas : la regle des relais aurait saute
 * aux yeux sur une seule fiche.
 *
 * La fonction compare en outre le total RECALCULE au CA ENREGISTRE. Un ecart
 * signifie qu'une autre formule a produit ce chiffre — un ecran de cloture qui
 * ne suit pas la meme regle, ou une grille modifiee depuis. Dans les deux cas,
 * c'est exactement ce qu'il faut voir.
 */
export interface RevenueLine {
  label: string;
  /** Le calcul litteral, ex. « 76 x 1,50 € ». Vide pour un forfait. */
  detail: string;
  amount: number;
}

export interface RevenueExplanation {
  lines: RevenueLine[];
  /** Somme des lignes. */
  total: number;
  /** CA enregistre en base, s'il y en a un. */
  stored: number | null;
  /** stored - total. Non nul = une autre formule a produit le CA enregistre. */
  drift: number | null;
  /** Aucune grille tarifaire resolue : le CA ne peut pas etre explique. */
  missingRateCard: boolean;
}

const money = (x: number): string =>
  `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

export function explainRunRevenue(run: any): RevenueExplanation {
  const rc = resolveRateCard(run);
  const stored = run?.revenue_calculated === null || run?.revenue_calculated === undefined
    ? null
    : num(run.revenue_calculated);

  if (!rc) {
    return { lines: [], total: 0, stored, drift: null, missingRateCard: true };
  }

  const baseFlat = num(rc.base_daily_flat);
  const priceStop = num(rc.unit_price_stop);
  const priceParcel = num(rc.unit_price_package);
  const bonusRelay = num(rc.bonus_relay_point);
  const priceKm = num(rc.unit_price_km);

  const collected = Math.max(0, num(run?.stops_completed));
  const directDelivered = Math.max(0, num(run?.packages_delivered));
  const relayDelivered = Math.max(
    0,
    num(run?.packages_relay) - num(run?.packages_advised_relay)
  );

  const lines: RevenueLine[] = [];
  if (baseFlat !== 0) {
    lines.push({ label: "Forfait journalier", detail: "", amount: baseFlat });
  }
  if (collected > 0 || priceStop > 0) {
    lines.push({
      label: "Colis collectés",
      detail: `${collected} × ${money(priceStop)}`,
      amount: Math.round(collected * priceStop * 100) / 100,
    });
  }
  lines.push({
    label: "Colis livrés en direct",
    detail: `${directDelivered} × ${money(priceParcel)}`,
    amount: Math.round(directDelivered * priceParcel * 100) / 100,
  });
  if (relayDelivered > 0 || bonusRelay > 0) {
    lines.push({
      label: "Colis déposés en relais",
      detail: `${relayDelivered} × ${money(bonusRelay)}`,
      amount: Math.round(relayDelivered * bonusRelay * 100) / 100,
    });
  }
  const km = Math.max(0, num(run?.km_total));
  if (priceKm > 0) {
    lines.push({
      label: "Kilomètres parcourus",
      detail: `${km.toLocaleString("fr-FR")} km × ${money(priceKm)}`,
      amount: Math.round(km * priceKm * 100) / 100,
    });
  }

  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const drift = stored === null ? null : Math.round((stored - total) * 100) / 100;

  return { lines, total, stored, drift, missingRateCard: false };
}

/** Au-dela, l'ecart n'est plus un arrondi et merite d'etre montre. */
export const REVENUE_DRIFT_TOLERANCE = 0.02;
