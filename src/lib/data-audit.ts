import { MAX_KM_PER_DAY, SUSPICIOUS_KM_PER_DAY } from "./run-validation";
import { driverCostFor, WORKING_DAYS_PER_MONTH } from "./finance";
import { getFrenchHolidays } from "./calendar";

/**
 * Controle des tournees DEJA enregistrees.
 *
 * run-validation.ts arrete les fautes de saisie a l'entree, mais seulement
 * depuis qu'il existe. Les tournees anterieures n'ont jamais ete controlees :
 * elles portent des couts manquants et des kilometrages impossibles qui
 * faussent silencieusement chaque classement et chaque moyenne.
 *
 * Ce module relit l'historique et nomme ce qui cloche, avec le montant en jeu.
 * Il ne corrige rien : une ecriture automatique sur des donnees comptables se
 * ferait sans temoin. Il rend le probleme visible et chiffre, la decision reste
 * humaine.
 */

export type AuditSeverity =
  /** Le chiffre affiche est faux tant que ce n'est pas corrige. */
  | "fausse"
  /** Le total reste juste, mais une comparaison est biaisee. */
  | "biaise"
  /** Rien de casse, mais la trace manque. */
  | "surveiller";

/** Fiche du chauffeur, pour recalculer ce que la tournee AURAIT du couter. */
export interface AuditDriver {
  pay_mode?: string | null;
  worker_type?: string | null;
  daily_base_cost?: unknown;
  cost_per_package?: unknown;
}

/**
 * Fiche du vehicule, pour savoir si un cout vehicule nul est anormal.
 * Seule la part fixe est reconstituee ici : la penalite de depassement de
 * forfait depend des kilometres du mois, que ce controle ne reconstitue pas.
 * Le montant annonce est donc un plancher, jamais un maximum.
 */
export interface AuditVehicle {
  ownership_type?: string | null;
  fixed_monthly_cost?: unknown;
  insurance_monthly_cost?: unknown;
  rental_monthly_cost?: unknown;
}

export interface AuditRun {
  id: string;
  date: Date | string | null;
  status?: string | null;
  driver_id?: string | null;
  /** Fiche du chauffeur rattache, si elle existe. */
  driver?: AuditDriver | null;
  vehicle_id?: string | null;
  /** Fiche du vehicule rattache, si elle existe. */
  vehicle?: AuditVehicle | null;
  km_start?: number | null;
  km_end?: number | null;
  km_total?: number | null;
  packages_loaded?: number | null;
  packages_delivered?: number | null;
  packages_advised?: number | null;
  packages_returned?: number | null;
  revenue_calculated?: number | null;
  cost_driver?: number | null;
  cost_vehicle?: number | null;
  cost_fuel?: number | null;
  margin_net?: number | null;
  rate_card_id?: string | null;
  driver_name?: string | null;
  vehicle_plate?: string | null;
}

export interface AuditSample {
  id: string;
  date: string;
  label: string;
}

export interface AuditFinding {
  id: string;
  label: string;
  /** Ce que l'anomalie fausse concretement, en une phrase. */
  why: string;
  /** Ce qu'il faut faire. */
  fix: string;
  severity: AuditSeverity;
  count: number;
  /** Montant en jeu, ou null si la notion n'a pas de sens ici. */
  amount: number | null;
  amountLabel: string | null;
  samples: AuditSample[];
}

export interface AuditResult {
  scanned: number;
  findings: AuditFinding[];
  /** Nombre de tournees portant au moins une anomalie. */
  affected: number;
  clean: boolean;
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

const asDate = (d: Date | string | null | undefined): Date | null => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? null : x;
};

const fmtDate = (d: Date | string | null | undefined): string => {
  const x = asDate(d);
  if (!x) return "sans date";
  return `${String(x.getUTCDate()).padStart(2, "0")}/${String(x.getUTCMonth() + 1).padStart(2, "0")}/${x.getUTCFullYear()}`;
};

const who = (r: AuditRun): string =>
  [r.driver_name, r.vehicle_plate].filter(Boolean).join(" · ") || "sans chauffeur";

/** Au plus 5 exemples : de quoi verifier, pas de quoi noyer. */
const MAX_SAMPLES = 5;

/** Tolerance comptable sur l'invariant de marge, en euros. */
export const MARGIN_TOLERANCE = 0.01;

/**
 * Relit les tournees terminees et renvoie les anomalies groupees, les plus
 * couteuses d'abord.
 */
/** Un dimanche ou un jour ferie francais n'est pas un jour ouvre. */
function isWorkingDay(d: Date | string | null | undefined): boolean {
  const x = asDate(d);
  if (!x) return true;
  if (x.getUTCDay() === 0) return false;
  const iso = `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${String(x.getUTCDate()).padStart(2, "0")}`;
  return !getFrenchHolidays(x.getUTCFullYear()).has(iso);
}

export function auditRuns(runs: AuditRun[]): AuditResult {
  const completed = runs.filter((r) => (r.status ?? "") === "completed");
  const affected = new Set<string>();

  // Ce que chaque tournee AURAIT du couter, selon la formule de l'application.
  //
  // Sans ce calcul, le controle hurlait sur 235 tournees parfaitement saines :
  // la 2e tournee d'un chauffeur dans la meme journee ne porte aucun forfait,
  // celui-ci etant deja impute sur la premiere ; et un salarie au forfait ne
  // coute rien un dimanche, son salaire etant lisse sur les jours ouvres.
  // Un controle qui crie au loup sur du normal ne sert plus a rien : on cesse
  // de le lire, et la vraie anomalie passe avec les autres.
  const premiereDuJour = new Map<string, boolean>();
  const vus = new Set<string>();
  for (const r of [...completed].sort(
    (a, b) => (asDate(a.date)?.getTime() ?? 0) - (asDate(b.date)?.getTime() ?? 0)
  )) {
    const cle = `${r.driver_id ?? "?"}|${fmtDate(r.date)}`;
    premiereDuJour.set(r.id, !vus.has(cle));
    vus.add(cle);
  }
  // Meme raisonnement pour le vehicule : la part fixe du loyer est lissee sur
  // les jours ouvres et imputee une seule fois par jour. Une 2e tournee du
  // meme vehicule, ou un dimanche, ne doit donc rien porter.
  const premiereVehiculeDuJour = new Map<string, boolean>();
  const vusVehicule = new Set<string>();
  for (const r of [...completed].sort(
    (a, b) => (asDate(a.date)?.getTime() ?? 0) - (asDate(b.date)?.getTime() ?? 0)
  )) {
    const cle = `${r.vehicle_id ?? "?"}|${fmtDate(r.date)}`;
    premiereVehiculeDuJour.set(r.id, !vusVehicule.has(cle));
    vusVehicule.add(cle);
  }
  // Le rang dans la journee ne suffit pas : toutes les tournees d'un jour ont la
  // meme date, sans heure, et leur ordre ici n'est pas celui de la saisie. Le
  // forfait peut donc etre porte par la << 2e >>. Constate le 25/12/2026 : les
  // cinq exemples affiches a l'ecran etaient de fausses alertes, le cout etant
  // sur l'autre tournee du jour. On regarde donc ce que la JOURNEE porte deja.
  const coutChauffeurDuJour = new Map<string, number>();
  const coutVehiculeDuJour = new Map<string, number>();
  for (const r of completed) {
    const jour = fmtDate(r.date);
    const kc = `${r.driver_id ?? "?"}|${jour}`;
    coutChauffeurDuJour.set(kc, n(coutChauffeurDuJour.get(kc)) + n(r.cost_driver));
    const kv = `${r.vehicle_id ?? "?"}|${jour}`;
    coutVehiculeDuJour.set(kv, n(coutVehiculeDuJour.get(kv)) + n(r.cost_vehicle));
  }
  /** Part fixe du loyer imputable a cette tournee. 0 si elle n'en porte pas. */
  const loyerAttendu = (r: AuditRun): number => {
    const v = r.vehicle;
    if (!v) return 0;
    if (premiereVehiculeDuJour.get(r.id) !== true) return 0;
    if (!isWorkingDay(r.date)) return 0;
    const mensuel = n(v.fixed_monthly_cost) + n(v.insurance_monthly_cost) + n(v.rental_monthly_cost);
    if (mensuel <= 0) return 0;
    const parJour = mensuel / WORKING_DAYS_PER_MONTH;
    // Deja porte par une autre tournee du jour. La marge de 10 % absorbe une
    // petite revision du loyer ; une simple penalite au km ne suffit pas.
    const dejaPorte = n(coutVehiculeDuJour.get(`${r.vehicle_id ?? "?"}|${fmtDate(r.date)}`));
    if (dejaPorte >= parJour * 0.9) return 0;
    return parJour;
  };

  const coutAttendu = (r: AuditRun): number => {
    if (!r.driver) return 0;
    // Un forfait deja porte par une autre tournee du jour n'est pas du deux
    // fois. Au colis, chaque tournee porte son propre cout : la formule ignore
    // ce drapeau, et l'anomalie reste signalee.
    const forfaitPorte = n(coutChauffeurDuJour.get(`${r.driver_id ?? "?"}|${fmtDate(r.date)}`)) > 0;
    const doitLeForfait = premiereDuJour.get(r.id) === true && !forfaitPorte;
    try {
      return n(
        driverCostFor(r.driver, n(r.packages_delivered), doitLeForfait, isWorkingDay(r.date))
      );
    } catch {
      return 0;
    }
  };

  const groups: Array<{
    id: string;
    label: string;
    why: string;
    fix: string;
    severity: AuditSeverity;
    amountLabel: string | null;
    hit: (r: AuditRun) => boolean;
    /** Montant impute a cette tournee, pour le cumul. */
    weigh?: (r: AuditRun) => number;
    describe: (r: AuditRun) => string;
  }> = [
    {
      id: "cout-chauffeur-nul",
      label: "Tournées facturées sans aucun coût chauffeur",
      why: "Ces tournées paraissent intégralement bénéficiaires alors que la fiche du chauffeur porte bien un tarif. Le chauffeur concerné remonte en tête de votre classement de rentabilité sans l'avoir mérité, et la moyenne de tous les autres s'en trouve rabaissée.",
      fix: "Rouvrir la tournée et l'enregistrer à nouveau pour forcer le recalcul du coût.",
      severity: "fausse",
      amountLabel: "de coût chauffeur manquant",
      // Seulement quand la formule de l'application produirait un coût non nul.
      // Un coût nul légitime (2e tournée du jour, dimanche d'un salarié au
      // forfait) n'est pas une anomalie et ne doit jamais être signalé.
      hit: (r) => n(r.revenue_calculated) > 0 && n(r.cost_driver) <= 0 && coutAttendu(r) > 0,
      weigh: (r) => coutAttendu(r),
      describe: (r) =>
        `${n(r.revenue_calculated).toFixed(2)} € facturés, 0 € de chauffeur au lieu de ${coutAttendu(r).toFixed(2)} €`,
    },
    {
      id: "cout-vehicule-nul",
      label: "Tournées sans aucun coût de véhicule",
      why: "Le véhicule porte un loyer mensuel, mais ces tournées n'en supportent rien. Leur marge contient un camion gratuit. C'est ce qui arrive quand le loyer est renseigné sur la fiche APRES la clôture des tournées : le calcul ne revient jamais en arrière tout seul.",
      fix: "Relancer le recalcul du coût véhicule sur ces tournées, après avoir vérifié que le loyer actuel valait déjà pour la période concernée.",
      severity: "fausse",
      amountLabel: "de loyer non imputé, au minimum",
      // Un coût nul est LEGITIME sur une 2e tournee du meme vehicule dans la
      // journee, et un dimanche : la part fixe est deja imputee ailleurs, ou
      // n'a pas lieu d'etre. loyerAttendu() le sait, et renvoie 0.
      // Un kilometrage aberrant est ecarte : il relevera de sa propre famille.
      hit: (r) =>
        n(r.revenue_calculated) > 0 &&
        n(r.cost_vehicle) <= 0 &&
        n(r.km_total) <= MAX_KM_PER_DAY &&
        loyerAttendu(r) > 0,
      weigh: (r) => loyerAttendu(r),
      describe: (r) =>
        `0 € de véhicule au lieu d'au moins ${loyerAttendu(r).toFixed(2)} €`,
    },
    {
      id: "km-total-aberrant",
      label: "Kilométrage de tournée aberrant",
      why: "Le kilométrage saisi pour la tournée elle-même dépasse ce qu'une journée de distribution permet. Contrairement à un simple compteur mal recopié, celui-ci entre directement dans le calcul : il déclenche la pénalité de dépassement de forfait et gonfle le coût du véhicule, parfois de plusieurs milliers d'euros sur une seule journée.",
      fix: "Reprendre la valeur sur le carnet de bord. La médiane du même véhicule sur le mois donne l'ordre de grandeur, elle ne remplace pas le relevé.",
      severity: "fausse",
      amountLabel: "de coût véhicule gonflé",
      hit: (r) => n(r.km_total) > MAX_KM_PER_DAY,
      weigh: (r) => n(r.cost_vehicle),
      describe: (r) =>
        `${n(r.km_total).toLocaleString("fr-FR")} km sur la tournée, ${n(r.cost_vehicle).toFixed(2)} € de véhicule`,
    },
    {
      id: "km-impossible",
      label: "Kilométrages impossibles",
      why: "Un compteur saisi en entier au lieu de la différence. Le kilométrage gonfle le coût du véhicule par la pénalité de dépassement, et écrase la marge du jour.",
      fix: "Corriger les compteurs de début et de fin sur la tournée.",
      severity: "fausse",
      amountLabel: "de coût véhicule en jeu",
      hit: (r) => {
        const a = r.km_start, b = r.km_end;
        if (a == null || b == null) return false;
        const d = n(b) - n(a);
        return d < 0 || d > MAX_KM_PER_DAY;
      },
      weigh: (r) => n(r.cost_vehicle),
      describe: (r) => {
        const d = n(r.km_end) - n(r.km_start);
        return d < 0
          ? `compteur de fin inférieur au départ (${d.toLocaleString("fr-FR")} km)`
          : `${d.toLocaleString("fr-FR")} km en une journée`;
      },
    },
    {
      id: "marge-incoherente",
      label: "Marges qui ne se recalculent pas",
      why: "La marge enregistrée ne correspond pas à chiffre d'affaires moins coûts. Un élément a changé après le calcul, ou le calcul a échoué à mi-chemin.",
      fix: "Rouvrir la tournée et l'enregistrer à nouveau pour forcer le recalcul.",
      severity: "fausse",
      amountLabel: "d'écart cumulé",
      hit: (r) => {
        const attendu = n(r.revenue_calculated) - n(r.cost_driver) - n(r.cost_vehicle) - n(r.cost_fuel);
        return Math.abs(attendu - n(r.margin_net)) > MARGIN_TOLERANCE;
      },
      weigh: (r) =>
        Math.abs(n(r.revenue_calculated) - n(r.cost_driver) - n(r.cost_vehicle) - n(r.cost_fuel) - n(r.margin_net)),
      describe: (r) => {
        const attendu = n(r.revenue_calculated) - n(r.cost_driver) - n(r.cost_vehicle) - n(r.cost_fuel);
        return `marge enregistrée ${n(r.margin_net).toFixed(2)} €, recalculée ${attendu.toFixed(2)} €`;
      },
    },
    {
      id: "colis-incoherent",
      label: "Plus de colis traités que de colis chargés",
      why: "Livrés, avisés et retours dépassent le chargement. Votre taux de livraison devient supérieur à 100 % et ne veut plus rien dire.",
      fix: "Corriger le nombre de colis chargés, ou la répartition.",
      severity: "biaise",
      amountLabel: null,
      hit: (r) => {
        const charges = n(r.packages_loaded);
        if (charges <= 0) return false;
        return n(r.packages_delivered) + n(r.packages_advised) + n(r.packages_returned) > charges;
      },
      describe: (r) =>
        `${n(r.packages_delivered) + n(r.packages_advised) + n(r.packages_returned)} traités pour ${n(r.packages_loaded)} chargés`,
    },
    {
      id: "carburant-absent",
      label: "Tournées roulées sans carburant saisi",
      why: "Le carburant n'est compté que le jour du plein. Sur un mois le total est juste, mais comparer deux chauffeurs ou deux zones revient à comparer qui a fait le plein, pas qui consomme.",
      fix: "Rien à corriger rétroactivement. Pour l'avenir : saisir les litres à chaque plein, ou passer à une imputation au kilomètre.",
      severity: "biaise",
      amountLabel: "de kilomètres sans carburant imputé",
      hit: (r) => n(r.km_total) > 0 && n(r.cost_fuel) <= 0,
      weigh: (r) => n(r.km_total),
      describe: (r) => `${n(r.km_total).toLocaleString("fr-FR")} km, aucun carburant`,
    },
    {
      id: "km-eleve",
      label: "Kilométrages très élevés mais possibles",
      why: "Au-delà de ce seuil, une journée de dernier kilomètre devient rare. À vérifier, sans certitude d'erreur.",
      fix: "Confirmer le compteur, ou corriger.",
      severity: "surveiller",
      amountLabel: null,
      hit: (r) => {
        const a = r.km_start, b = r.km_end;
        if (a == null || b == null) return false;
        const d = n(b) - n(a);
        return d > SUSPICIOUS_KM_PER_DAY && d <= MAX_KM_PER_DAY;
      },
      describe: (r) => `${(n(r.km_end) - n(r.km_start)).toLocaleString("fr-FR")} km`,
    },
    {
      id: "sans-grille",
      label: "Tournées facturées sans grille tarifaire rattachée",
      why: "Le chiffre d'affaires a été calculé, mais rien n'indique selon quel tarif. Si un client conteste une facture, la tournée ne porte pas sa propre justification.",
      fix: "Rattacher une grille au client, puis recalculer. Les montants ne bougeront que s'ils étaient faux.",
      severity: "surveiller",
      amountLabel: "de chiffre d'affaires non justifié",
      hit: (r) => n(r.revenue_calculated) > 0 && !r.rate_card_id,
      weigh: (r) => n(r.revenue_calculated),
      describe: (r) => `${n(r.revenue_calculated).toFixed(2)} € sans grille`,
    },
    {
      id: "dimanche",
      label: "Tournées un dimanche",
      why: "Le coût fixe des véhicules est réparti sur les jours ouvrés, dimanche exclu. Une tournée dominicale absorbe donc une journée de loyer qui a déjà été imputée ailleurs.",
      fix: "Vérifier que ces dates sont réelles et non une erreur de saisie.",
      severity: "surveiller",
      amountLabel: null,
      hit: (r) => {
        const d = asDate(r.date);
        return d !== null && d.getUTCDay() === 0;
      },
      describe: (r) => `dimanche ${fmtDate(r.date)}`,
    },
  ];

  const findings: AuditFinding[] = [];

  for (const g of groups) {
    const matches = completed.filter(g.hit);
    if (matches.length === 0) continue;
    for (const m of matches) affected.add(m.id);

    const amount = g.weigh ? matches.reduce((s, r) => s + g.weigh!(r), 0) : null;
    // Les exemples les plus lourds d'abord : ce sont ceux qui meritent l'effort.
    const ordered = g.weigh
      ? [...matches].sort((a, b) => g.weigh!(b) - g.weigh!(a))
      : [...matches].sort((a, b) => (asDate(b.date)?.getTime() ?? 0) - (asDate(a.date)?.getTime() ?? 0));

    findings.push({
      id: g.id,
      label: g.label,
      why: g.why,
      fix: g.fix,
      severity: g.severity,
      count: matches.length,
      amount,
      amountLabel: g.amountLabel,
      samples: ordered.slice(0, MAX_SAMPLES).map((r) => ({
        id: r.id,
        date: fmtDate(r.date),
        label: `${who(r)} — ${g.describe(r)}`,
      })),
    });
  }

  const rank: Record<AuditSeverity, number> = { fausse: 0, biaise: 1, surveiller: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count);

  return {
    scanned: completed.length,
    findings,
    affected: affected.size,
    clean: findings.length === 0,
  };
}

/* -------------------------------------------------------------------------
 * Controle des FICHES salarie.
 *
 * auditRuns relit les tournees. Mais une partie des anomalies de tournees a sa
 * cause dans la fiche, pas dans la tournee : deux fiches au meme nom, et les
 * tournees se repartissent entre les deux ; une fiche sans tarif, et toutes
 * ses tournees paraissent gratuites.
 *
 * Ce controle-la ne chiffre pas un montant : il nomme la cause, pour qu'on
 * arrete de corriger des symptomes.
 * ---------------------------------------------------------------------- */

export interface AuditDriverRecord {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  status?: string | null;
  employment_type?: string | null;
  worker_type?: string | null;
  pay_mode?: string | null;
  daily_base_cost?: unknown;
  cost_per_package?: unknown;
  hourly_cost?: unknown;
  user_id?: string | null;
  deleted_at?: Date | string | null;
  /** Nombre de tournees rattachees a CETTE fiche. */
  run_count?: number | null;
}

export interface DriverIssue {
  kind: "doublon" | "sans-tarif";
  /** Nom affiche, tel qu'il apparait dans l'effectif. */
  name: string;
  /** Une ligne par fiche concernee. */
  records: {
    id: string;
    detail: string;
    runs: number;
    hasRate: boolean;
  }[];
  why: string;
  fix: string;
  severity: AuditSeverity;
}

const nom = (d: AuditDriverRecord): string =>
  `${(d.first_name ?? "").trim()} ${(d.last_name ?? "").trim()}`.trim() || "sans nom";

const cle = (d: AuditDriverRecord): string =>
  `${(d.first_name ?? "").trim().toLowerCase()}|${(d.last_name ?? "").trim().toLowerCase()}`;

/** Une fiche porte un tarif des qu'un des trois modes de remuneration est renseigne. */
export function hasRate(d: AuditDriverRecord): boolean {
  return n(d.daily_base_cost) > 0 || n(d.cost_per_package) > 0 || n(d.hourly_cost) > 0;
}

const detail = (d: AuditDriverRecord): string => {
  const bits = [
    d.status ?? "statut inconnu",
    d.employment_type ?? "contrat inconnu",
    d.worker_type ?? "",
    d.pay_mode === "per_package" ? "au colis" : d.pay_mode === "daily" ? "forfait jour" : "",
  ].filter(Boolean);
  const tarif = hasRate(d)
    ? `tarif renseigne (${n(d.daily_base_cost) > 0 ? `${n(d.daily_base_cost)} EUR/jour` : `${n(d.cost_per_package)} EUR/colis`})`
    : "AUCUN tarif";
  return `${bits.join(" · ")} — ${tarif}`;
};

/**
 * Relit l'effectif et nomme les fiches qui expliquent des anomalies de tournees.
 * Les fiches archivees (deleted_at) sont ignorees : elles ne faussent plus rien.
 */
export function auditDrivers(drivers: AuditDriverRecord[]): DriverIssue[] {
  const vivantes = drivers.filter((d) => !d.deleted_at);
  const issues: DriverIssue[] = [];

  // --- deux fiches pour une meme personne ---------------------------------
  const groupes = new Map<string, AuditDriverRecord[]>();
  for (const d of vivantes) {
    const k = cle(d);
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k)!.push(d);
  }
  for (const fiches of groupes.values()) {
    if (fiches.length < 2) continue;
    const avecTarif = fiches.filter(hasRate).length;
    issues.push({
      kind: "doublon",
      name: nom(fiches[0]),
      records: fiches.map((d) => ({
        id: d.id,
        detail: detail(d),
        runs: n(d.run_count),
        hasRate: hasRate(d),
      })),
      why:
        avecTarif === fiches.length
          ? "Deux fiches actives pour la meme personne, toutes deux tarifees. Ses tournees se repartissent entre les deux : chaque classement de rentabilite la compte deux fois, avec la moitie de son activite chacun."
          : "Deux fiches actives pour la meme personne, dont une sans tarif. Les tournees tombees sur la fiche vide paraissent gratuites, et leur marge est surevaluee d'autant.",
      fix:
        avecTarif === fiches.length
          ? "Decidez laquelle fait foi, puis reaffectez les tournees de l'autre avant de l'archiver."
          : "Reaffectez les tournees de la fiche vide vers la fiche tarifee, puis archivez la fiche vide. Ne supprimez pas : archivez.",
      severity: "fausse",
    });
  }

  // --- une fiche sans tarif, qui sert pourtant ----------------------------
  const doublonnees = new Set(issues.flatMap((i) => i.records.map((r) => r.id)));
  for (const d of vivantes) {
    if (hasRate(d) || doublonnees.has(d.id)) continue;
    if (n(d.run_count) <= 0) continue;
    issues.push({
      kind: "sans-tarif",
      name: nom(d),
      records: [{ id: d.id, detail: detail(d), runs: n(d.run_count), hasRate: false }],
      why: `${n(d.run_count)} tournee(s) rattachee(s) a cette fiche n'ont aucun cout chauffeur, faute de tarif sur la fiche. Leur marge est surevaluee de tout le salaire.`,
      fix: "Renseignez le forfait journalier ou le prix au colis sur la fiche, puis relancez la correction des tournees.",
      severity: "fausse",
    });
  }

  return issues.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "doublon" ? -1 : 1));
}
