/**
 * fuel-measured.ts — Le cout carburant REELLEMENT constate, face a la valeur saisie.
 *
 * Pourquoi : le champ « Cout estime carburant/km » de Parametres n'entre PAS dans
 * le calcul de marge — celui-ci utilise les pleins reellement saisis (litres x prix
 * au litre). Ce champ ne sert qu'au SIMULATEUR d'appel d'offres. Une valeur trop
 * haute y gonfle le cout de revient et fait perdre des appels d'offres ; une valeur
 * trop basse fait signer a perte. Dans les deux cas, personne ne s'en apercoit,
 * parce que rien ne confronte l'estimation a la realite.
 *
 * Ce module fait cette confrontation, a partir des pleins deja enregistres.
 */

export interface FuelMeasurement {
  /** Nombre de pleins ayant servi a la mesure. */
  fillUps: number;
  litres: number;
  cost: number;
  km: number;
  /** EUR par litre reellement paye. */
  pricePerLitre: number | null;
  /** EUR par kilometre reellement depense. */
  costPerKm: number | null;
  /** Litres aux 100 km. */
  consumption: number | null;
  /** Assez de donnees pour que la mesure soit opposable ? */
  reliable: boolean;
}

/** En deca, la mesure n'est pas presentee comme une reference. */
export const MIN_FILL_UPS = 20;
export const MIN_KM = 5000;

export function measureFuel(input: {
  fillUps: number;
  litres: number;
  cost: number;
  km: number;
}): FuelMeasurement {
  const num = (v: unknown) => {
    const x = Number(v ?? 0);
    return Number.isFinite(x) && x > 0 ? x : 0;
  };
  const litres = num(input.litres);
  const cost = num(input.cost);
  const km = num(input.km);
  const fillUps = num(input.fillUps);

  return {
    fillUps,
    litres,
    cost,
    km,
    pricePerLitre: litres > 0 ? Math.round((cost / litres) * 1000) / 1000 : null,
    costPerKm: km > 0 ? Math.round((cost / km) * 1000) / 1000 : null,
    consumption: km > 0 ? Math.round((litres / km) * 100 * 100) / 100 : null,
    reliable: fillUps >= MIN_FILL_UPS && km >= MIN_KM && litres > 0,
  };
}

/**
 * L'ecart entre la valeur saisie et la mesure justifie-t-il d'alerter ?
 * En deca de 15 %, l'ecart releve du bruit (prix du gasoil, saison, charge).
 */
export const SIGNIFICANT_GAP = 0.15;

export function fuelGap(entered: number | null | undefined, measured: number | null): {
  gap: number | null;
  /** Positif : la valeur saisie SURESTIME le cout. */
  overestimates: boolean;
  significant: boolean;
} {
  const e = Number(entered ?? 0);
  if (!measured || !Number.isFinite(e) || e <= 0) {
    return { gap: null, overestimates: false, significant: false };
  }
  const gap = (e - measured) / measured;
  return { gap, overestimates: gap > 0, significant: Math.abs(gap) >= SIGNIFICANT_GAP };
}
