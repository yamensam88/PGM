/**
 * Traduction des statuts Stripe vers les statuts internes de PGM.
 *
 * Ce module est pur et teste a part, parce qu'une erreur ici resilie des
 * clients qui viennent de payer -- c'est exactement ce qui est arrive le
 * 24/12/2026 : "incomplete" etait traduit par "canceled", et l'evenement
 * customer.subscription.created, qui transporte une photo prise AVANT
 * l'encaissement, arrivait apres checkout.session.completed et ecrasait
 * l'abonnement paye.
 *
 * Regle : on ne degrade jamais un compte sur une information incertaine.
 */

/** Les statuts que PGM considere comme payants (voir PAID_STATUSES). */
export const STATUTS_PAYANTS = ["active", "past_due"] as const;

/**
 * @returns le statut interne a ecrire, ou null pour "ne touche pas au statut".
 */
export function mapStatus(s: string | null | undefined): string | null {
  const v = (s || "").toLowerCase();
  if (v === "active" || v === "trialing") return "active";
  if (v === "past_due" || v === "unpaid") return "past_due";
  // "incomplete" = abonnement cree, premier paiement pas encore confirme.
  // Ce n'est pas une resiliation : c'est une absence d'information.
  if (v === "incomplete" || v === "") return null;
  // canceled, incomplete_expired, paused : la, c'est bien ferme.
  return "canceled";
}

/**
 * Decide du statut a appliquer pour un evenement customer.subscription.*.
 *
 * @param type   le type d'evenement Stripe
 * @param statut le statut porte par l'abonnement (relu chez Stripe de preference)
 */
export function statutPourEvenement(type: string, statut: string | null | undefined): string | null {
  if (type === "customer.subscription.deleted") return "canceled";
  return mapStatus(statut);
}
