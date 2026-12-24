/**
 * readiness.ts — Fiabilite des chiffres : ce qui manque, et ce que ca coute.
 *
 * PGM promet « aucun calcul fantome ». Mais un espace neuf, ou mal renseigne,
 * affiche des marges calculees sur des couts a zero : des chiffres faux, presentes
 * avec le meme aplomb que des chiffres justes. C'est le defaut le plus grave que
 * puisse avoir un outil de pilotage, et il frappe exactement au moment ou un
 * nouveau client se fait une opinion.
 *
 * Ce module repond a une seule question, a partir des donnees de l'organisation :
 * « a quel point peut-on croire la marge affichee, et que faut-il saisir pour
 * qu'elle devienne vraie ? »
 *
 * Aucune dependance a Prisma ni au reseau : des entrees simples, une sortie pure,
 * testable.
 */

export type StepStatus = "ok" | "manquant" | "incomplet";

export interface ReadinessStep {
  id: string;
  /** Intitule court, a l'imperatif. */
  label: string;
  /** Pourquoi ce poste compte, en une phrase, du point de vue du resultat. */
  why: string;
  status: StepStatus;
  /** Detail chiffre quand il y en a un (« 14 vehicules sur 18 »). */
  detail?: string;
  /** Ou aller pour le corriger. */
  href: string;
  /**
   * Poids dans la fiabilite de la marge, de 0 a 1. Les postes qui faussent
   * directement le calcul pesent plus que ceux qui ne font que l'enrichir.
   */
  weight: number;
  /** true : tant que ce poste manque, la marge affichee est FAUSSE, pas juste incomplete. */
  distortsMargin: boolean;
}

export interface ReadinessInput {
  vehicles: Array<{
    /** Immatriculation, pour nommer le vehicule fautif au lieu d'un ratio. */
    plate_number?: string | null;
    status?: string | null;
    /** "owned" ou "rented". Decide si l'usure au km est applicable. */
    ownership_type?: string | null;
    internal_cost_per_km?: unknown;
    fixed_monthly_cost?: unknown;
    rental_monthly_cost?: unknown;
    insurance_monthly_cost?: unknown;
    /** Forfait kilometrique mensuel du contrat de location. */
    monthly_km_limit?: unknown;
  }>;
  drivers: Array<{
    status?: string | null;
    worker_type?: string | null;
    pay_mode?: string | null;
    daily_base_cost?: unknown;
    cost_per_package?: unknown;
  }>;
  clientsCount: number;
  rateCards: Array<{
    status?: string | null;
    pricing_mode?: string | null;
    unit_price_stop?: unknown;
    unit_price_package?: unknown;
    base_daily_flat?: unknown;
    unit_price_km?: unknown;
  }>;
  completedRunsCount: number;
  /** Charges fixes d'exploitation mensuelles (loyer, bureau, logiciels...). */
  monthlyFixedCosts: number;
  /** Statut d'abonnement de l'organisation. */
  subscriptionStatus?: string | null;
}

export interface ReadinessReport {
  steps: ReadinessStep[];
  /** 0 a 100 : part des poids satisfaits. */
  score: number;
  /** Les postes manquants qui faussent reellement la marge. */
  distorting: ReadinessStep[];
  /** true si la marge affichee peut etre presentee comme fiable. */
  trustworthy: boolean;
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

/** Un chauffeur a-t-il un cout exploitable, selon son mode de remuneration ? */
export function driverHasCost(d: ReadinessInput["drivers"][number]): boolean {
  return d.pay_mode === "per_package" ? n(d.cost_per_package) > 0 : n(d.daily_base_cost) > 0;
}

/**
 * Une grille porte-t-elle au moins un prix, selon son mode de facturation ?
 *
 * Le prix au kilometre en fait partie : un donneur d'ordre qui paie la distance
 * a une grille parfaitement complete sans aucun prix au colis. L'omettre ici
 * aurait signale sa grille comme << sans tarif >> dans la Mise en route, et un
 * controle qui crie au loup cesse d'etre lu.
 */
export function rateCardHasPrice(r: ReadinessInput["rateCards"][number]): boolean {
  return (
    n(r.unit_price_package) > 0 ||
    n(r.unit_price_stop) > 0 ||
    n(r.base_daily_flat) > 0 ||
    n(r.unit_price_km) > 0
  );
}

export function computeReadiness(input: ReadinessInput): ReadinessReport {
  const activeVehicles = input.vehicles.filter((v) => (v.status ?? "active") === "active");
  const activeDrivers = input.drivers.filter((d) => (d.status ?? "active") === "active");
  const activeCards = input.rateCards.filter((r) => (r.status ?? "active") === "active");

  // L'usure au kilometre ne s'applique qu'aux vehicules EN PROPRIETE. Pour un
  // vehicule loue, le calcul de marge force deja ce cout a zero (l'entretien est
  // cense etre porte par le loueur) et le formulaire ne propose meme pas le champ.
  // Le reclamer serait demander l'impossible.
  const ownedVehicles = activeVehicles.filter((v) => (v.ownership_type ?? "owned") === "owned");
  const vehiclesWithWear = ownedVehicles.filter((v) => n(v.internal_cost_per_km) > 0);
  const vehiclesWithFixed = activeVehicles.filter(
    (v) => n(v.fixed_monthly_cost) + n(v.rental_monthly_cost) + n(v.insurance_monthly_cost) > 0
  );
  const driversWithCost = activeDrivers.filter(driverHasCost);
  const plate = (v: { plate_number?: string | null }) => (v.plate_number || "sans immatriculation").trim();
  /** Nomme les fautifs plutot que de renvoyer un ratio a chercher soi-meme. */
  const nameThem = (list: Array<{ plate_number?: string | null }>, max = 3) =>
    list.length === 0
      ? ""
      : " — " +
        list.slice(0, max).map(plate).join(", ") +
        (list.length > max ? ` et ${list.length - max} autre${list.length - max > 1 ? "s" : ""}` : "");
  const vehiclesMissingFixed = activeVehicles.filter((v) => !vehiclesWithFixed.includes(v));
  // Un vehicule loue sans forfait km declare ne peut JAMAIS declencher de
  // penalite de depassement : le surcout factur\u00e9 par le loueur reste invisible.
  const rentedVehicles = activeVehicles.filter((v) => (v.ownership_type ?? "owned") === "rented");
  const rentedWithLimit = rentedVehicles.filter((v) => n(v.monthly_km_limit) > 0);
  const rentedMissingLimit = rentedVehicles.filter((v) => !rentedWithLimit.includes(v));
  const cardsWithPrice = activeCards.filter(rateCardHasPrice);

  const part = (done: number, total: number): StepStatus =>
    total === 0 ? "manquant" : done === 0 ? "manquant" : done < total ? "incomplet" : "ok";

  const steps: ReadinessStep[] = [
    {
      id: "vehicules",
      label: "Déclarer vos véhicules",
      why: "Sans véhicule actif, aucune tournée ne peut être rattachée à un coût de flotte.",
      status: activeVehicles.length > 0 ? "ok" : "manquant",
      detail: `${activeVehicles.length} véhicule${activeVehicles.length > 1 ? "s" : ""} actif${activeVehicles.length > 1 ? "s" : ""}`,
      href: "/dispatch/runs?tab=vehicles",
      weight: 1,
      distortsMargin: true,
    },
    {
      id: "cout-fixe-vehicule",
      label: "Renseigner le coût mensuel de chaque véhicule",
      why: "Sur la fiche de chaque véhicule : loyer ou mensualité, et assurance. À ne pas confondre avec vos charges d'exploitation globales, qui se saisissent dans Paramètres. Ces montants sont absorbés chaque jour ouvré, que le véhicule roule ou non.",
      status: part(vehiclesWithFixed.length, activeVehicles.length),
      detail: `${vehiclesWithFixed.length} sur ${activeVehicles.length}${nameThem(vehiclesMissingFixed)}`,
      href: "/dispatch/runs?tab=vehicles",
      weight: 1.5,
      distortsMargin: true,
    },
    {
      id: "usure-km",
      label: "Renseigner le coût d'usure au kilomètre",
      why:
        ownedVehicles.length === 0
          ? "Sans objet : toute votre flotte est en location, et l'entretien d'un véhicule loué est porté par le loueur. Ce que vous payez malgré tout (pneus, casse) se saisit en intervention sur la tournée concernée."
          : "Pneus, entretien et révisions de vos véhicules en propriété. À zéro, votre marge est surestimée de tout ce que coûte réellement l'usure.",
      status: ownedVehicles.length === 0 ? "ok" : part(vehiclesWithWear.length, ownedVehicles.length),
      detail:
        ownedVehicles.length === 0
          ? "sans objet — flotte en location"
          : `${vehiclesWithWear.length} sur ${ownedVehicles.length} en propriété`,
      href: "/dispatch/runs?tab=vehicles",
      weight: ownedVehicles.length === 0 ? 0.01 : 1.5,
      distortsMargin: ownedVehicles.length > 0,
    },
    {
      id: "forfait-km",
      label: "Déclarer le forfait kilométrique de vos véhicules loués",
      why:
        rentedVehicles.length === 0
          ? "Sans objet : vous n'avez aucun véhicule en location."
          : "Sur la fiche du véhicule : le nombre de km inclus par mois dans le contrat, et le prix du km au-delà. Sans ce forfait, aucun dépassement ne peut être facturé dans vos marges — le surcoût du loueur arrive sur la facture sans jamais apparaître dans l'application.",
      status: rentedVehicles.length === 0 ? "ok" : part(rentedWithLimit.length, rentedVehicles.length),
      detail:
        rentedVehicles.length === 0
          ? "sans objet — aucun véhicule loué"
          : `${rentedWithLimit.length} sur ${rentedVehicles.length} loué${rentedVehicles.length > 1 ? "s" : ""}${nameThem(rentedMissingLimit)}`,
      href: "/dispatch/runs?tab=vehicles",
      weight: rentedVehicles.length === 0 ? 0.01 : 1,
      distortsMargin: rentedMissingLimit.length > 0,
    },
    {
      id: "chauffeurs",
      label: "Déclarer vos chauffeurs",
      why: "L'effectif conditionne la masse salariale et le coût des chauffeurs à l'arrêt.",
      status: activeDrivers.length > 0 ? "ok" : "manquant",
      detail: `${activeDrivers.length} chauffeur${activeDrivers.length > 1 ? "s" : ""} actif${activeDrivers.length > 1 ? "s" : ""}`,
      href: "/dispatch/drivers",
      weight: 1,
      distortsMargin: true,
    },
    {
      id: "cout-chauffeur",
      label: "Renseigner le coût de chaque chauffeur",
      why: "Forfait journalier pour un salarié, tarif au colis pour un indépendant. Sans lui, le chauffeur travaille gratuitement dans vos calculs.",
      status: part(driversWithCost.length, activeDrivers.length),
      detail: `${driversWithCost.length} sur ${activeDrivers.length}`,
      href: "/dispatch/drivers",
      weight: 2,
      distortsMargin: true,
    },
    {
      id: "clients",
      label: "Déclarer vos donneurs d'ordre",
      why: "Chaque tournée se rattache à un client : c'est lui qui porte la grille tarifaire.",
      status: input.clientsCount > 0 ? "ok" : "manquant",
      detail: `${input.clientsCount} client${input.clientsCount > 1 ? "s" : ""}`,
      href: "/dispatch/settings?tab=finances",
      weight: 1,
      distortsMargin: true,
    },
    {
      id: "grilles",
      label: "Saisir vos grilles tarifaires",
      why: "C'est le chiffre d'affaires. Sans prix, toutes vos tournées rapportent zéro et toutes vos marges sont négatives.",
      status: part(cardsWithPrice.length, Math.max(activeCards.length, input.clientsCount > 0 ? 1 : 0)),
      detail:
        activeCards.length === 0
          ? "aucune grille"
          : `${cardsWithPrice.length} sur ${activeCards.length}`,
      href: "/dispatch/settings?tab=finances",
      weight: 2.5,
      distortsMargin: true,
    },
    {
      id: "charges-fixes",
      label: "Renseigner vos charges fixes d'exploitation",
      why: "Loyer des locaux, salaires du bureau, logiciels, honoraires — dans Paramètres, « Coûts d'Exploitation Globaux ». Ce sont elles qui séparent une marge de tournée d'un vrai résultat d'entreprise.",
      status: input.monthlyFixedCosts > 0 ? "ok" : "manquant",
      detail: input.monthlyFixedCosts > 0 ? `${Math.round(input.monthlyFixedCosts)} € / mois` : "non renseignées",
      href: "/dispatch/settings?tab=finances",
      weight: 1.5,
      distortsMargin: true,
    },
    {
      id: "tournees",
      label: "Clôturer une première tournée",
      why: "Le calcul de marge démarre à la première tournée clôturée. Avant cela, le tableau de bord n'a rien à montrer.",
      status: input.completedRunsCount > 0 ? "ok" : "manquant",
      detail: `${input.completedRunsCount} tournée${input.completedRunsCount > 1 ? "s" : ""} clôturée${input.completedRunsCount > 1 ? "s" : ""}`,
      href: "/dispatch/runs?tab=runs",
      weight: 1,
      distortsMargin: false,
    },
    {
      id: "abonnement",
      label: "Activer votre abonnement",
      why: "À la fin de l'essai, l'accès est suspendu. Vos données restent exportables trente jours.",
      status: ["active", "past_due"].includes((input.subscriptionStatus || "").toLowerCase()) ? "ok" : "manquant",
      detail: input.subscriptionStatus || "aucun",
      href: "/dispatch/settings/billing",
      weight: 0.5,
      distortsMargin: false,
    },
  ];

  const totalWeight = steps.reduce((s, x) => s + x.weight, 0);
  const doneWeight = steps.reduce(
    (s, x) => s + (x.status === "ok" ? x.weight : x.status === "incomplet" ? x.weight / 2 : 0),
    0
  );
  const score = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;

  const distorting = steps.filter((x) => x.distortsMargin && x.status !== "ok");

  return { steps, score, distorting, trustworthy: distorting.length === 0 };
}
