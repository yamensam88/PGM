import { countWorkingDays } from "./calendar";

/**
 * Forfait kilometrique : prevenir au lieu de constater.
 *
 * Un vehicule loue vient avec un forfait mensuel de kilometres. Au-dela, le
 * loueur facture chaque kilometre supplementaire. La facture arrive le mois
 * suivant, quand plus rien n'est rattrapable.
 *
 * L'ecran Vehicules signalait deja le depassement — mais seulement une fois
 * atteint, ou a 90 % du forfait. A 90 % un 12 du mois, il est deja trop tard
 * pour changer quoi que ce soit ; a 90 % un 28, il n'y a rien a signaler.
 * Le pourcentage consomme ne veut rien dire tant qu'on ne le rapporte pas au
 * temps restant.
 *
 * Ce module projette la fin du mois au rythme constate et dit la seule chose
 * actionnable : combien de kilometres par jour ouvre ce vehicule peut encore
 * faire sans depasser. C'est une consigne que le dispatcher peut appliquer
 * des demain en basculant les longues tournees sur un autre vehicule.
 *
 * Il ne projette rien tant qu'il n'a pas assez de jours pour le faire : une
 * projection batie sur deux jours crie au loup sur une tournee longue isolee,
 * et un outil qui crie au loup cesse d'etre lu.
 */

/** En deca, le rythme observe ne vaut pas une projection. */
export const MIN_WORKING_DAYS_FOR_TREND = 3;

export interface KmForfaitInput {
  /** Forfait mensuel en kilometres. 0 ou absent = pas de forfait. */
  limit?: number | null;
  /** Prix du kilometre hors forfait. */
  extraKmCost?: number | null;
  /** Kilometres deja parcourus dans le mois. */
  kmSoFar?: number | null;
  /** owned | rented. Seul un vehicule loue porte un forfait. */
  ownershipType?: string | null;
  /** Jour de reference. Par defaut aujourd'hui. */
  today?: Date;
}

export type KmForfaitStatus =
  /** Forfait deja depasse : la penalite est acquise. */
  | "depasse"
  /** Au rythme actuel, le forfait sera depasse avant la fin du mois. */
  | "risque"
  /** Le rythme actuel tient dans le forfait. */
  | "ok"
  /** Trop tot dans le mois pour projeter quoi que ce soit. */
  | "premature"
  /** Pas de forfait sur ce vehicule : rien a surveiller. */
  | "sans-objet";

export interface KmForfaitProjection {
  status: KmForfaitStatus;
  limit: number;
  kmSoFar: number;
  /** Kilometres par jour ouvre depuis le debut du mois. */
  pace: number;
  /** Kilometres attendus en fin de mois, au rythme actuel. */
  projected: number;
  /** Depassement projete, 0 si le forfait tient. */
  overrun: number;
  /** Cout du depassement projete. */
  penalty: number;
  /** Jours ouvres ecoules, aujourd'hui compris. */
  daysElapsed: number;
  /** Jours ouvres restants, aujourd'hui exclu. */
  daysLeft: number;
  /**
   * Kilometres a ne pas depasser par jour ouvre restant pour tenir le forfait.
   * null si le forfait est deja depasse, ou s'il ne reste aucun jour.
   */
  kmPerDayToStayWithin: number | null;
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

const utc = (d: Date): Date => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Projette la consommation du forfait a la fin du mois en cours.
 *
 * Les jours ouvres sont comptes comme partout ailleurs dans l'application :
 * dimanches et jours feries francais exclus. Un mois ne se divise pas en
 * trente jours egaux quand on ne roule pas le dimanche.
 */
export function projectKmForfait(input: KmForfaitInput): KmForfaitProjection {
  const limit = Math.max(0, n(input.limit));
  const kmSoFar = Math.max(0, n(input.kmSoFar));
  const extra = n(input.extraKmCost);
  const today = utc(input.today ?? new Date());

  const vide: KmForfaitProjection = {
    status: "sans-objet",
    limit,
    kmSoFar,
    pace: 0,
    projected: kmSoFar,
    overrun: 0,
    penalty: 0,
    daysElapsed: 0,
    daysLeft: 0,
    kmPerDayToStayWithin: null,
  };

  // Un vehicule en propriete n'a pas de forfait, et un forfait a 0 signifie
  // << pas de limite >> : c'est la convention retenue par le calcul des couts.
  if (limit <= 0) return vide;
  if (input.ownershipType != null && input.ownershipType !== "rented") return vide;

  const debut = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const fin = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));

  const daysElapsed = countWorkingDays(debut, today);
  const daysTotal = countWorkingDays(debut, fin);
  const daysLeft = Math.max(0, daysTotal - daysElapsed);

  // Depassement acquis : il n'y a plus rien a projeter, il y a une facture.
  if (kmSoFar >= limit) {
    const overrun = kmSoFar - limit;
    return {
      ...vide,
      status: "depasse",
      pace: daysElapsed > 0 ? kmSoFar / daysElapsed : 0,
      projected: kmSoFar,
      overrun,
      penalty: overrun * extra,
      daysElapsed,
      daysLeft,
      kmPerDayToStayWithin: null,
    };
  }

  const restant = limit - kmSoFar;
  const kmPerDayToStayWithin = daysLeft > 0 ? restant / daysLeft : null;

  if (daysElapsed < MIN_WORKING_DAYS_FOR_TREND) {
    return {
      ...vide,
      status: "premature",
      daysElapsed,
      daysLeft,
      kmPerDayToStayWithin,
    };
  }

  const pace = kmSoFar / daysElapsed;
  const projected = pace * daysTotal;
  const overrun = Math.max(0, projected - limit);

  return {
    status: overrun > 0 ? "risque" : "ok",
    limit,
    kmSoFar,
    pace,
    projected,
    overrun,
    penalty: overrun * extra,
    daysElapsed,
    daysLeft,
    kmPerDayToStayWithin,
  };
}

/** Phrase courte, actionnable, pour l'ecran Vehicules. */
export function kmForfaitMessage(p: KmForfaitProjection): string | null {
  const km = (x: number) => `${Math.round(x).toLocaleString("fr-FR")} km`;
  const eur = (x: number) =>
    `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

  switch (p.status) {
    case "depasse":
      return `Forfait dépassé de ${km(p.overrun)} : ${eur(p.penalty)} déjà dus.`;
    case "risque":
      return p.kmPerDayToStayWithin != null
        ? `À ce rythme : ${km(p.projected)} en fin de mois, soit ${km(p.overrun)} hors forfait (${eur(p.penalty)}). ` +
          `Pour tenir : ${km(p.kmPerDayToStayWithin)} par jour au maximum sur les ${p.daysLeft} jours restants.`
        : `À ce rythme : ${km(p.projected)} en fin de mois, soit ${km(p.overrun)} hors forfait (${eur(p.penalty)}).`;
    case "ok":
      return p.kmPerDayToStayWithin != null
        ? `Dans le forfait. Marge : ${km(p.kmPerDayToStayWithin)} par jour sur les ${p.daysLeft} jours restants.`
        : null;
    default:
      return null;
  }
}
