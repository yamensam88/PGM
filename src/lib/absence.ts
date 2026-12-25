/**
 * absence.ts — Regles de saisie et de lecture des absences (conges, maladie,
 * absence injustifiee, presence manuelle).
 *
 * Pourquoi : le 25/12/2026, la fiche d'un chauffeur affichait 60 jours de
 * conges sur une periode de 30, soit 7 106,40 EUR de cout fantome. Deux de ses
 * conges, du 1er mai et du 17 octobre, n'avaient pas de date de fin. Le champ
 * etait facultatif, et le calcul lisait << pas de fin >> comme << toujours en
 * cours >>, alors que le reste de l'application le lit comme << un seul jour >>.
 *
 * Deux regles, donc :
 *  - a la SAISIE, la date de fin est obligatoire ;
 *  - a la LECTURE, une ancienne ligne sans date de fin vaut un seul jour,
 *    partout de la meme facon.
 *
 * Fonctions pures, sans acces base.
 */

/** Statuts qui disent que le chauffeur ne travaille pas ce jour-la. */
export const TYPES_NON_TRAVAILLES = ["vacation", "sick_leave", "absence"] as const;

export function estNonTravaille(eventType: string | null | undefined): boolean {
  return (TYPES_NON_TRAVAILLES as readonly string[]).includes(eventType ?? "");
}

/** Une date << AAAA-MM-JJ >> qui existe vraiment : le 31 fevrier est refuse. */
function dateValide(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Message a afficher si la periode saisie est refusee, ou null si elle passe. */
export function periodeAbsenceRefusee(
  debut: string | null | undefined,
  fin: string | null | undefined
): string | null {
  const d = (debut ?? "").trim();
  const f = (fin ?? "").trim();
  if (!d) return "La date de début est obligatoire.";
  if (!f) {
    return "La date de fin est obligatoire. Pour une seule journée, indiquez la même date que le début.";
  }
  if (!dateValide(d)) return "La date de début n'est pas valide.";
  if (!dateValide(f)) return "La date de fin n'est pas valide.";
  // Le format AAAA-MM-JJ se compare directement comme du texte.
  if (f < d) return "La date de fin ne peut pas être antérieure à la date de début.";
  return null;
}

/** Fin effective d'un evenement : sans date de fin, il n'a dure qu'un jour. */
export function finEffective(evt: { start_date: Date; end_date?: Date | null }): Date {
  return evt.end_date ?? evt.start_date;
}
