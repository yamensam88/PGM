/**
 * period.ts — Source de verite UNIQUE pour la periode analysee.
 *
 * Avant ce fichier, chaque ecran (Direction, Exploitation, RH, Cockpit) recalculait sa propre
 * fenetre de dates a partir des searchParams. Les defauts divergeaient (RH tournait sur 30 jours
 * pendant que la Direction tournait sur la journee) et le selecteur de dates affichait, lui,
 * un troisieme libelle. Resultat : trois effectifs differents pour la meme journee.
 *
 * Regle : un seul defaut ('daily'), une seule resolution, un seul libelle.
 * Tout ecran qui affiche un chiffre de periode DOIT passer par resolvePeriod().
 */

export type PeriodFilter = "daily" | "weekly" | "monthly";

/** Defaut unique, partage par le serveur ET par le selecteur de dates (DateRangePicker). */
export const DEFAULT_PERIOD_FILTER: PeriodFilter = "daily";

export type PeriodParams = {
  filter?: string;
  from?: string;
  to?: string;
  /** Ancien parametre encore utilise par l'Exploitation. */
  date?: string;
};

export type ResolvedPeriod = {
  startDate: Date;
  endDate: Date;
  /** Jour de reference pour les etats instantanes (present / absent / conge). */
  referenceDate: Date;
  /** Filtre effectivement applique, ou null si la periode est personnalisee. */
  filter: PeriodFilter | null;
  /** true si la periode couvre une seule journee civile. */
  isSingleDay: boolean;
  /** Libelle affichable, identique partout : "16 sept. 2026" ou "18 aout 2026 - 16 sept. 2026". */
  label: string;
};

/** Date du jour au sens de l'utilisateur (Europe/Paris), ancree a minuit UTC. */
export function parisToday(): Date {
  const parisDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return new Date(`${parisDateStr}T00:00:00.000Z`);
}

/** Debut de journee UTC (evite les decalages quand le runtime n'est pas en UTC). */
function startOfDayUTC(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

/** Fin de journee UTC. */
function endOfDayUTC(d: Date): Date {
  const x = new Date(d);
  x.setUTCHours(23, 59, 59, 999);
  return x;
}

function isValidDate(d: Date): boolean {
  return d instanceof Date && !isNaN(d.getTime());
}

function formatDay(d: Date): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

/**
 * Resout la periode a partir des parametres d'URL.
 * Le defaut est le MEME sur tous les ecrans : la journee en cours.
 */
export function resolvePeriod(params: PeriodParams | undefined): ResolvedPeriod {
  const today = parisToday();
  let startDate = startOfDayUTC(today);
  let endDate = endOfDayUTC(today);
  let filter: PeriodFilter | null = DEFAULT_PERIOD_FILTER;

  const from = params?.from;
  const to = params?.to;
  const legacyDate = params?.date;

  if (from || to) {
    const parsedFrom = from ? new Date(from) : null;
    const parsedTo = to ? new Date(to) : null;
    if (parsedFrom && isValidDate(parsedFrom)) startDate = startOfDayUTC(parsedFrom);
    if (parsedTo && isValidDate(parsedTo)) endDate = endOfDayUTC(parsedTo);
    // Une seule borne fournie : la periode est la journee de cette borne.
    if (parsedFrom && isValidDate(parsedFrom) && !(parsedTo && isValidDate(parsedTo))) {
      endDate = endOfDayUTC(parsedFrom);
    }
    filter = null;
  } else if (legacyDate) {
    const parsed = new Date(legacyDate);
    if (isValidDate(parsed)) {
      startDate = startOfDayUTC(parsed);
      endDate = endOfDayUTC(parsed);
    }
    filter = null;
  } else {
    const raw = params?.filter;
    const active: PeriodFilter =
      raw === "weekly" || raw === "monthly" || raw === "daily" ? raw : DEFAULT_PERIOD_FILTER;
    filter = active;
    if (active === "weekly") {
      startDate = startOfDayUTC(new Date(today.getTime() - 6 * 86400000));
    } else if (active === "monthly") {
      startDate = startOfDayUTC(new Date(today.getTime() - 29 * 86400000));
    }
  }

  // Garde-fou : une periode inversee casserait silencieusement tous les calculs.
  if (startDate > endDate) {
    const swap = startDate;
    startDate = startOfDayUTC(endDate);
    endDate = endOfDayUTC(swap);
  }

  const isSingleDay =
    startDate.getUTCFullYear() === endDate.getUTCFullYear() &&
    startDate.getUTCMonth() === endDate.getUTCMonth() &&
    startDate.getUTCDate() === endDate.getUTCDate();

  // Jour de reference : aujourd'hui s'il tombe dans la periode, sinon le dernier jour de la periode.
  const referenceDate = today >= startDate && today <= endDate ? today : startOfDayUTC(endDate);

  const label = isSingleDay ? formatDay(startDate) : `${formatDay(startDate)} - ${formatDay(endDate)}`;

  return { startDate, endDate, referenceDate, filter, isSingleDay, label };
}
