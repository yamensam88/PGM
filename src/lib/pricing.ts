/**
 * pricing.ts — Tarification PGM au véhicule, dégressive par tranche.
 *
 * Une seule offre, toutes les fonctions incluses. Le prix suit la flotte.
 *
 *   1er au 5e véhicule    : 29 €/mois chacun
 *   6e au 15e véhicule    : 22 €/mois chacun
 *   16e et au-delà        : 16 €/mois chacun
 *
 * En annuel, la même grille est facturée dix mois (deux mois offerts) :
 * 290 / 220 / 160 € par véhicule et par an.
 *
 * Tarification PAR TRANCHE (graduated), pas par palier : le passage d'un
 * véhicule à l'autre ne change jamais le prix des véhicules précédents.
 * L'ancienne grille créait une marche de +151 % entre 5 et 6 véhicules
 * (99 € puis 249 €), qui frappait exactement le sous-traitant le plus fragile.
 *
 * Repères : 1 → 29 €, 5 → 145 €, 6 → 167 €, 10 → 255 €, 15 → 365 €,
 *           20 → 445 €, 50 → 925 €.
 *
 * Ce fichier est la SEULE source de vérité du prix : landing, page de
 * facturation, super-admin et Stripe en dépendent tous.
 */

export interface PricingBand {
  /** Dernier véhicule couvert par la tranche (inclus). */
  upTo: number;
  /** Prix mensuel HT d'un véhicule dans cette tranche. */
  unitPrice: number;
}

export const PRICING_BANDS: readonly PricingBand[] = [
  { upTo: 5, unitPrice: 29 },
  { upTo: 15, unitPrice: 22 },
  { upTo: Number.POSITIVE_INFINITY, unitPrice: 16 },
] as const;

/**
 * Remise annuelle : l'année est facturée DIX mois, soit deux mois offerts.
 *
 * C'est ce que dit l'article 3 des CGV (« le montant correspond à dix mois de
 * l'abonnement mensuel ») et c'est le barème posé dans Stripe
 * (290 / 220 / 160 € par véhicule et par an).
 *
 * Jusqu'au 22/12/2026 ce fichier appliquait −20 % (soit 12 × 0,8 = 9,6 mois) :
 * l'application annonçait 3 965 € à un client de 18 véhicules que Stripe
 * prélevait 4 130 €. L'écart se découvrait à l'écran de paiement.
 */
export const ANNUAL_MONTHS_BILLED = 10;

/** Remise réelle qui en découle : 1 − 10/12, soit 16,67 %. Pour l'affichage. */
export const ANNUAL_DISCOUNT = 1 - ANNUAL_MONTHS_BILLED / 12;

/** Un véhicule au minimum : un espace sans véhicule n'est pas facturable. */
export const MIN_BILLED_VEHICLES = 1;

/** Nombre de véhicules facturés pour une flotte donnée. */
export function billedVehicles(vehicles: number): number {
  const n = Math.floor(Number(vehicles) || 0);
  return Math.max(MIN_BILLED_VEHICLES, n);
}

export interface PricingLine {
  /** Libellé de la tranche, ex. « Véhicules 6 à 15 ». */
  label: string;
  from: number;
  to: number;
  /** Nombre de véhicules de la flotte tombant dans cette tranche. */
  count: number;
  unitPrice: number;
  /** count × unitPrice. */
  subtotal: number;
}

/**
 * Détail du calcul, tranche par tranche.
 * Rien n'est arrondi : tous les montants sont des entiers d'euros par construction.
 */
export function priceBreakdown(vehicles: number): {
  vehicles: number;
  lines: PricingLine[];
  monthlyTotal: number;
  /** Prix moyen réellement payé par véhicule. */
  effectiveUnitPrice: number;
} {
  const n = billedVehicles(vehicles);
  const lines: PricingLine[] = [];
  let previousBound = 0;
  let total = 0;

  for (const band of PRICING_BANDS) {
    if (n <= previousBound) break;
    const upper = Math.min(n, band.upTo);
    const count = upper - previousBound;
    if (count > 0) {
      const subtotal = count * band.unitPrice;
      total += subtotal;
      lines.push({
        label:
          band.upTo === Number.POSITIVE_INFINITY
            ? `Véhicules ${previousBound + 1} et au-delà`
            : previousBound + 1 === band.upTo
              ? `Véhicule ${band.upTo}`
              : `Véhicules ${previousBound + 1} à ${band.upTo}`,
        from: previousBound + 1,
        to: band.upTo === Number.POSITIVE_INFINITY ? n : band.upTo,
        count,
        unitPrice: band.unitPrice,
        subtotal,
      });
    }
    previousBound = band.upTo;
  }

  return {
    vehicles: n,
    lines,
    monthlyTotal: total,
    effectiveUnitPrice: n > 0 ? Math.round((total / n) * 100) / 100 : 0,
  };
}

/** Montant mensuel HT pour une flotte donnée. */
export function monthlyPriceForVehicles(vehicles: number): number {
  return priceBreakdown(vehicles).monthlyTotal;
}

/** Montant annuel HT : dix mensualités. Entier par construction. */
export function annualPriceForVehicles(vehicles: number): number {
  return monthlyPriceForVehicles(vehicles) * ANNUAL_MONTHS_BILLED;
}

/** Équivalent mensuel de l'offre annuelle, arrondi à l'euro. */
export function annualMonthlyEquivalent(vehicles: number): number {
  return Math.round(annualPriceForVehicles(vehicles) / 12);
}

/**
 * Prix du véhicule SUIVANT. Affiché sur la page de facturation pour que le
 * client sache ce que coûte une camionnette de plus avant de l'ajouter.
 */
export function nextVehiclePrice(vehicles: number): number {
  const n = billedVehicles(vehicles);
  return monthlyPriceForVehicles(n + 1) - monthlyPriceForVehicles(n);
}

/** Montant à facturer selon la périodicité. */
export function priceFor(vehicles: number, interval: "monthly" | "annual"): number {
  return interval === "annual" ? annualPriceForVehicles(vehicles) : monthlyPriceForVehicles(vehicles);
}

/**
 * TVA française, en pourcentage. Tous les prix de ce fichier sont HT ; la TVA
 * s'y ajoute au paiement (article 3 des CGV). Stripe lit cette même valeur
 * (cf. vatRateId dans lib/stripe.ts) : l'écran et le prélèvement ne peuvent pas
 * annoncer deux taux différents.
 */
export const VAT_PERCENT = 20;

/** Montant de TVA d'un prix HT, au centime. */
export function vatOf(amountHT: number): number {
  return Math.round(amountHT * VAT_PERCENT) / 100;
}

/** Prix TTC, au centime : c'est ce que le client paie réellement. */
export function withVat(amountHT: number): number {
  return Math.round((amountHT + vatOf(amountHT)) * 100) / 100;
}

/** Formatage euros avec centimes, pour les montants TTC. */
export function formatEurosCents(amount: number): string {
  return `${amount.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

/** Formatage euros sans décimales, pour l'affichage. */
export function formatEuros(amount: number): string {
  return `${Math.round(amount).toLocaleString("fr-FR")} €`;
}
