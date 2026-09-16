/**
 * worker.ts — Salarie ou independant : une seule verite.
 *
 * PROBLEME CORRIGE : le modele permettait « CDI » et « Independant » sur la meme fiche,
 * et l'interface les affichait cote a cote. Juridiquement c'est impossible — un travailleur
 * est salarie OU independant — et une application qui archive, horodate et centralise ce
 * melange constitue exactement le faisceau d'indices qu'examine l'URSSAF pour requalifier
 * une sous-traitance en contrat de travail (art. L8221-6 du Code du travail).
 *
 * Consequences pratiques de la distinction, appliquees partout dans l'application :
 *   - un SALARIE  : masse salariale, conges payes, retenues pour absence, primes ;
 *   - un INDEPENDANT : charge externe, factures, aucun conge paye, aucune retenue,
 *     aucune prime d'assiduite — lui en appliquer serait un indice de subordination.
 */

export type WorkerType = "salarie" | "independant";

/** Contrats de travail possibles pour un salarie. */
export const SALARIE_CONTRACTS = ["CDI", "CDD", "Interim", "Apprentissage"] as const;

/** Formes de collaboration possibles pour un independant. */
export const INDEPENDANT_CONTRACTS = ["Sous-traitance", "Prestation ponctuelle"] as const;

export type DriverLike = {
  worker_type?: string | null;
  employment_type?: string | null;
} | null | undefined;

export function workerTypeOf(d: DriverLike): WorkerType {
  return (d?.worker_type || "").toLowerCase() === "independant" ? "independant" : "salarie";
}

export function isIndependant(d: DriverLike): boolean {
  return workerTypeOf(d) === "independant";
}

export function isSalarie(d: DriverLike): boolean {
  return workerTypeOf(d) === "salarie";
}

/** Contrats proposables pour un type de travailleur donne. */
export function contractOptionsFor(worker: WorkerType): readonly string[] {
  return worker === "independant" ? INDEPENDANT_CONTRACTS : SALARIE_CONTRACTS;
}

/**
 * Normalise le couple (worker_type, employment_type) avant ecriture en base.
 * Un independant ne peut pas porter un contrat de travail, et inversement.
 * Retourne aussi un avertissement quand la valeur fournie a du etre corrigee,
 * pour que l'interface puisse l'expliquer plutot que de corriger en silence.
 */
export function normalizeWorker(input: {
  worker_type?: string | null;
  employment_type?: string | null;
}): { worker_type: WorkerType; employment_type: string; corrected: string | null } {
  const worker = workerTypeOf(input);
  const raw = (input.employment_type || "").trim();
  const allowed = contractOptionsFor(worker);

  const match = allowed.find((c) => c.toLowerCase() === raw.toLowerCase());
  if (match) return { worker_type: worker, employment_type: match, corrected: null };

  const fallback = allowed[0];
  const corrected = raw
    ? worker === "independant"
      ? `« ${raw} » est un contrat de travail : incompatible avec un prestataire indépendant. Remplacé par « ${fallback} ».`
      : `« ${raw} » n'est pas un contrat de travail valide. Remplacé par « ${fallback} ».`
    : null;
  return { worker_type: worker, employment_type: fallback, corrected };
}

/** Libelle unique et coherent, a afficher partout. */
export function contractLabel(d: DriverLike): string {
  const worker = workerTypeOf(d);
  const contract = (d?.employment_type || "").trim();
  if (worker === "independant") {
    const known = INDEPENDANT_CONTRACTS.find((c) => c.toLowerCase() === contract.toLowerCase());
    return known ? `Indépendant · ${known}` : "Indépendant · Sous-traitance";
  }
  const known = SALARIE_CONTRACTS.find((c) => c.toLowerCase() === contract.toLowerCase());
  return known ? `Salarié · ${known}` : "Salarié · CDI";
}

/** Un independant n'acquiert pas de conges payes. */
export function accruesPaidLeave(d: DriverLike): boolean {
  return isSalarie(d);
}

/** Une retenue sur salaire ne concerne qu'un salarie. */
export function canHaveSalaryDeduction(d: DriverLike): boolean {
  return isSalarie(d);
}

/**
 * Une prime d'assiduite versee a un independant est un indice de subordination.
 * Elle ne doit jamais lui etre appliquee.
 */
export function eligibleForAttendanceBonus(d: DriverLike): boolean {
  return isSalarie(d);
}

/** Cote analytique : masse salariale ou charge externe de sous-traitance. */
export function costCategoryOf(d: DriverLike): "masse_salariale" | "charge_externe" {
  return isIndependant(d) ? "charge_externe" : "masse_salariale";
}
