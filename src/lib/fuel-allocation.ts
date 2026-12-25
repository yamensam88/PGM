import { MAX_KM_PER_DAY } from "./run-validation";
import { measureFuel, MIN_FILL_UPS, MIN_KM, type FuelMeasurement } from "./fuel-measured";

/**
 * fuel-allocation.ts — Le carburant reparti au kilometre, et l'ecart qui en sort.
 *
 * ── Pourquoi changer ────────────────────────────────────────────────────────
 *
 * Le cout carburant d'une tournee valait les litres saisis x le prix au litre.
 * Mais un plein ne coincide pas avec une tournee : 60 litres mis mardi couvrent
 * mardi, mercredi et la moitie de jeudi. Tout etait impute a mardi. Mardi
 * paraissait desastreux, mercredi excellent, et aucun des deux n'etait vrai.
 * Une tournee sans plein affichait meme ZERO carburant.
 *
 * On repartit donc au kilometre, qui est ce qui cause reellement la depense.
 *
 * ── Ce que ce chiffre est, et n'est pas ─────────────────────────────────────
 *
 * C'est une REPARTITION, pas une depense. La depense, ce sont les pleins, et
 * eux seuls vont au compte de resultat. Confondre les deux reviendrait a
 * compter le gasoil deux fois.
 *
 * ── L'ecart est le produit ──────────────────────────────────────────────────
 *
 *   Reparti : ce que les tournees auraient du couter.
 *   Reel    : ce qui a ete paye a la pompe.
 *   L'ecart : ce que personne ne sait expliquer.
 *
 * Un ecart positif durable sur un vehicule, c'est un moteur qui s'use, un pneu
 * sous-gonfle, une conduite couteuse — ou du carburant qui part ailleurs.
 *
 * ── Ce que ce module s'interdit ─────────────────────────────────────────────
 *
 * Il ne parle jamais de vol. Un ecart de 5 % est du bruit : meteo, charge,
 * trafic, un plein fait a moitie. Il exige un minimum de pleins et de
 * kilometres avant d'avancer quoi que ce soit, ecarte les kilometrages
 * aberrants, et nomme ce qu'il trouve un ECART A EXPLIQUER. Un outil qui
 * accuse a tort fait cesser la saisie des pleins — et le systeme entier repose
 * sur cette saisie.
 */

/** Au-dela, le kilometrage d'une journee n'est pas croyable et fausserait la norme. */
export const MAX_KM_PER_RUN = MAX_KM_PER_DAY;

/** En deca, on ne dit rien d'un ecart : le bruit domine. */
export const NOISE_THRESHOLD = 0.1;

/** Ecart soutenu a partir duquel la question merite d'etre posee. */
export const EXPLAIN_THRESHOLD = 0.2;

/** Nombre de pleins minimum sur la periode avant de commenter un ecart. */
export const MIN_FILL_UPS_FOR_GAP = 4;

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

export interface FuelHistory {
  /** Pleins du vehicule : nombre, litres, cout total. */
  fillUps: number;
  litres: number;
  cost: number;
  /** Kilometres parcourus sur la meme periode, kilometrages aberrants exclus. */
  km: number;
}

export interface FuelRate {
  /** EUR par kilometre a repartir. */
  costPerKm: number;
  /** D'ou vient ce taux : le vehicule lui-meme, la flotte, ou rien. */
  source: "vehicule" | "flotte" | "aucune";
  /** La mesure d'origine, pour pouvoir la montrer. */
  measurement: FuelMeasurement | null;
}

/**
 * Taux de repartition d'un vehicule.
 *
 * Le taux du vehicule prime quand il repose sur assez de donnees : un gros
 * fourgon et un petit utilitaire n'ont pas la meme norme, et une moyenne de
 * flotte accuserait le mauvais. A defaut, celui de la flotte. A defaut, aucun
 * taux — et surtout pas une valeur par defaut inventee, qui serait fausse pour
 * tout le monde sans que personne ne le sache.
 */
export function resolveFuelRate(
  vehicle: FuelHistory | null | undefined,
  fleet: FuelHistory | null | undefined
): FuelRate {
  const duVehicule = vehicle ? measureFuel(vehicle) : null;
  if (duVehicule?.reliable && duVehicule.costPerKm) {
    return { costPerKm: duVehicule.costPerKm, source: "vehicule", measurement: duVehicule };
  }
  const deLaFlotte = fleet ? measureFuel(fleet) : null;
  if (deLaFlotte?.reliable && deLaFlotte.costPerKm) {
    return { costPerKm: deLaFlotte.costPerKm, source: "flotte", measurement: deLaFlotte };
  }
  return { costPerKm: 0, source: "aucune", measurement: duVehicule ?? deLaFlotte };
}

/**
 * Carburant reparti sur une tournee.
 *
 * Renvoie null quand on ne sait pas : pas de taux fiable, ou un kilometrage
 * invraisemblable. Dans ce cas l'appelant conserve le calcul aux litres plutot
 * que d'ecrire un chiffre invente. Mieux vaut un cout manquant, que le
 * controle des donnees signale, qu'un cout faux que personne ne questionne.
 */
export function allocateFuelCost(km: unknown, rate: FuelRate): number | null {
  const d = n(km);
  if (rate.source === "aucune" || rate.costPerKm <= 0) return null;
  if (d <= 0 || d > MAX_KM_PER_RUN) return null;
  return Math.round(d * rate.costPerKm * 100) / 100;
}

export type GapVerdict =
  /** Pas assez de pleins ou de kilometres pour dire quoi que ce soit. */
  | "insuffisant"
  /** L'ecart tient dans le bruit habituel. */
  | "conforme"
  /** Ecart notable, a surveiller sur la duree. */
  | "surveiller"
  /** Ecart soutenu : il y a une question a poser. */
  | "a-expliquer";

export interface FuelReconciliation {
  /** Kilometres retenus. */
  km: number;
  /** Ce que la repartition annonce. */
  allocated: number;
  /** Ce qui a ete paye a la pompe. */
  actual: number;
  /** actual - allocated. Positif : on a paye plus que prevu. */
  gap: number;
  /** L'ecart rapporte au reparti. null si rien a repartir. */
  gapRate: number | null;
  /** Consommation constatee, litres aux 100 km. */
  consumption: number | null;
  /** Consommation de reference. */
  reference: number | null;
  fillUps: number;
  verdict: GapVerdict;
  /** Phrase prete a afficher. Jamais une accusation. */
  message: string;
}

const eur = (x: number) =>
  `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/**
 * Confronte ce qui a ete reparti a ce qui a ete paye, sur une periode.
 *
 * La comparaison se fait sur une FENETRE, jamais sur une tournee : un plein est
 * grumeleux par nature, et un reservoir rempli le dernier jour du mois ferait
 * crier n'importe quel calcul au kilometre.
 */
export function reconcileFuel(input: {
  km: unknown;
  litres: unknown;
  cost: unknown;
  fillUps: unknown;
  rate: FuelRate;
}): FuelReconciliation {
  const km = Math.max(0, n(input.km));
  const litres = Math.max(0, n(input.litres));
  const actual = Math.max(0, n(input.cost));
  const fillUps = Math.max(0, n(input.fillUps));
  const allocated = Math.round(km * input.rate.costPerKm * 100) / 100;
  const gap = Math.round((actual - allocated) * 100) / 100;
  const gapRate = allocated > 0 ? gap / allocated : null;
  const consumption = km > 0 && litres > 0 ? Math.round((litres / km) * 100 * 100) / 100 : null;
  const reference = input.rate.measurement?.consumption ?? null;

  let verdict: GapVerdict;
  if (input.rate.source === "aucune" || fillUps < MIN_FILL_UPS_FOR_GAP || km <= 0 || gapRate === null) {
    verdict = "insuffisant";
  } else if (Math.abs(gapRate) < NOISE_THRESHOLD) {
    verdict = "conforme";
  } else if (Math.abs(gapRate) < EXPLAIN_THRESHOLD) {
    verdict = "surveiller";
  } else {
    verdict = "a-expliquer";
  }

  const pct = gapRate === null ? "" : `${gapRate >= 0 ? "+" : ""}${(gapRate * 100).toFixed(0)} %`;
  let message: string;
  switch (verdict) {
    case "insuffisant":
      message =
        input.rate.source === "aucune"
          ? `Pas encore assez de pleins pour établir une référence (${MIN_FILL_UPS} pleins et ${MIN_KM.toLocaleString("fr-FR")} km nécessaires).`
          : `Trop peu de pleins sur la période (${fillUps}) pour conclure quoi que ce soit.`;
      break;
    case "conforme":
      message = `Consommation conforme à la référence (${pct}).`;
      break;
    case "surveiller":
      message =
        gap > 0
          ? `${eur(Math.abs(gap))} de carburant au-delà du réparti (${pct}). À surveiller sur le mois suivant avant d'en tirer quoi que ce soit.`
          : `${eur(Math.abs(gap))} de carburant en deçà du réparti (${pct}). Souvent un plein à cheval sur la période.`;
      break;
    default:
      message =
        gap > 0
          ? `Écart à expliquer : ${eur(Math.abs(gap))} de plus que le réparti (${pct}). Un entretien, une conduite, un pneu — ou du carburant qui ne sert pas aux tournées.`
          : `Écart à expliquer : ${eur(Math.abs(gap))} de moins que le réparti (${pct}). Pleins non saisis, ou kilométrages surévalués.`;
  }

  return { km, allocated, actual, gap, gapRate, consumption, reference, fillUps, verdict, message };
}
