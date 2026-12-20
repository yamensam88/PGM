/**
 * fuel.ts — Repartition du carburant au kilometre, et fiabilite du modele de cout.
 *
 * PROBLEME CORRIGE. Le carburant est enregistre au PLEIN : il est impute a la tournee
 * pendant laquelle le chauffeur est passe a la pompe. Sur un total mensuel c'est exact
 * — 845 pleins, 72 260 EUR, tout y est. Mais sur une tournee isolee c'est faux :
 *
 *   - la tournee du plein affiche une marge catastrophique ;
 *   - les cinq suivantes paraissent excellentes.
 *
 * Or le produit met precisement en avant la rentabilite PAR chauffeur, PAR zone et un
 * radar d'anomalies conducteurs. Ces trois classements etaient donc pilotes par
 * « qui a fait le plein », pas par « qui travaille bien ». Un bon chauffeur pouvait
 * etre signale en anomalie parce qu'il avait rempli le reservoir.
 *
 * On repartit donc le carburant de la periode au prorata des kilometres parcourus.
 * Le TOTAL est rigoureusement conserve : seule sa repartition entre tournees change.
 */

export type FuelRunLike = { id: string; km_total?: unknown; cost_fuel?: unknown };

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export type FuelAllocation = {
  /** Carburant attribue a chaque tournee, en euros. */
  byRun: Map<string, number>;
  /** Total reparti — identique a la somme des couts carburant saisis. */
  total: number;
  /** Kilometres totaux de la periode. */
  totalKm: number;
  /** Cout moyen au kilometre constate sur la periode. */
  costPerKm: number;
  /** true si la repartition a pu etre faite (sinon on garde les valeurs d'origine). */
  applied: boolean;
};

/**
 * Repartit le carburant de la periode au prorata des kilometres.
 * Si aucun kilometre n'est renseigne, on ne touche a rien : mieux vaut une imputation
 * imparfaite qu'une imputation inventee.
 */
export function allocateFuelPerKm(runs: FuelRunLike[]): FuelAllocation {
  const total = runs.reduce((s, r) => s + num(r.cost_fuel), 0);
  const totalKm = runs.reduce((s, r) => s + Math.max(0, num(r.km_total)), 0);
  const byRun = new Map<string, number>();

  if (totalKm <= 0 || total <= 0) {
    for (const r of runs) byRun.set(r.id, num(r.cost_fuel));
    return { byRun, total, totalKm, costPerKm: 0, applied: false };
  }

  const costPerKm = total / totalKm;
  // On attribue au prorata, puis on donne l'arrondi residuel a la tournee la plus longue
  // pour que la somme redistribuee egale le total au centime pres.
  let cumule = 0;
  let plusLongue: { id: string; km: number } | null = null;
  for (const r of runs) {
    const km = Math.max(0, num(r.km_total));
    const part = Math.round(km * costPerKm * 100) / 100;
    byRun.set(r.id, part);
    cumule += part;
    if (!plusLongue || km > plusLongue.km) plusLongue = { id: r.id, km };
  }
  const residu = Math.round((total - cumule) * 100) / 100;
  if (residu !== 0 && plusLongue) {
    byRun.set(plusLongue.id, Math.round(((byRun.get(plusLongue.id) || 0) + residu) * 100) / 100);
  }

  return { byRun, total, totalKm, costPerKm, applied: true };
}

/* ────────────────────────── Fiabilite du modele de cout ────────────────────────── */

export type VehicleLike = { id: string; plate_number?: string | null; internal_cost_per_km?: unknown };

export type CostModelGap = {
  /** Identifiant du poste manquant. */
  key: string;
  /** Libelle affichable. */
  label: string;
  /** Estimation basse et haute du cout absent, en euros sur la periode. */
  lowEuro: number;
  highEuro: number;
  /** Explication courte, destinee a l'utilisateur. */
  detail: string;
};

/** Fourchette de reference pour l'usure d'un vehicule utilitaire leger, en EUR/km. */
export const WEAR_COST_PER_KM_RANGE = { low: 0.05, high: 0.1 } as const;

/**
 * Detecte les postes de cout absents du calcul et chiffre ce qu'ils representent.
 *
 * Raison d'etre : PGM promet « aucun calcul fantome ». Un poste non renseigne ne doit
 * pas disparaitre en silence — il doit apparaitre comme MANQUANT et dire de combien il
 * fausse la marge. Constat a l'origine : les 18 vehicules avaient un cout kilometrique
 * a 0,000 EUR/km pour 315 923 km parcourus, soit 15 800 a 31 600 EUR d'usure absente.
 */
export function detectCostModelGaps(params: {
  vehicles: VehicleLike[];
  totalKm: number;
  totalFuel: number;
}): { gaps: CostModelGap[]; filled: number; expected: number } {
  const { vehicles, totalKm, totalFuel } = params;
  const gaps: CostModelGap[] = [];

  const sansUsure = vehicles.filter((v) => num(v.internal_cost_per_km) <= 0);
  const expected = 2; // usure au km, carburant
  let filled = 0;

  if (totalKm > 0 && sansUsure.length > 0) {
    const part = sansUsure.length / Math.max(1, vehicles.length);
    const kmConcernes = totalKm * part;
    gaps.push({
      key: "wear_per_km",
      label: "Usure et entretien au kilomètre",
      lowEuro: Math.round(kmConcernes * WEAR_COST_PER_KM_RANGE.low),
      highEuro: Math.round(kmConcernes * WEAR_COST_PER_KM_RANGE.high),
      detail:
        sansUsure.length === vehicles.length
          ? `Aucun de vos ${vehicles.length} véhicules n'a de coût kilométrique renseigné : pneus, entretien et révisions ne sont comptés nulle part.`
          : `${sansUsure.length} véhicule(s) sur ${vehicles.length} n'ont pas de coût kilométrique renseigné.`,
    });
  } else if (totalKm > 0) {
    filled++;
  }

  if (totalKm > 0 && totalFuel <= 0) {
    gaps.push({
      key: "fuel",
      label: "Carburant",
      lowEuro: Math.round(totalKm * 0.2),
      highEuro: Math.round(totalKm * 0.26),
      detail: `${Math.round(totalKm).toLocaleString("fr-FR")} km parcourus sans aucun carburant enregistré sur la période.`,
    });
  } else if (totalKm > 0) {
    filled++;
  }

  return { gaps, filled, expected };
}
