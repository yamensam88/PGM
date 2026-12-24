/**
 * quota-flotte.ts — Combien de vehicules l'abonnement couvre-t-il, et peut-on
 * en ajouter un de plus ?
 *
 * ── Pourquoi ce module existe ───────────────────────────────────────────────
 *
 * Seul l'ESSAI avait un plafond. Un compte payant pouvait declarer autant de
 * vehicules qu'il voulait : il payait pour deux, il en exploitait dix, et la
 * seule reaction du produit etait une banniere en haut de page l'invitant a
 * mettre a jour son paiement.
 *
 * Une banniere n'est pas un garde-fou. Elle se ferme, elle s'ignore, et elle
 * place le client dans une situation fausse sans qu'il l'ait voulu : il utilise
 * un service qu'il ne paie pas, et le jour ou la facturation se realigne, c'est
 * lui qui a l'impression qu'on l'a piege.
 *
 * Mieux vaut refuser nettement, dire ce qui manque, et proposer de l'ajouter
 * en un geste.
 *
 * ── Ce que ce module s'interdit ─────────────────────────────────────────────
 *
 * IL NE BLOQUE JAMAIS SUR UNE DONNEE MANQUANTE. Si le nombre de vehicules
 * couverts est inconnu — abonnement ancien, webhook qui n'a pas pose la
 * quantite —, on laisse passer. Enfermer dehors un client qui paie, a cause
 * d'un champ vide, serait un defaut bien pire que celui qu'on corrige.
 */

/** Statuts Stripe consideres comme payants (cf. lib/plans.ts). */
const PAYANTS = ["active", "past_due"];

export type StatutFlotte =
  /** Periode d'essai : plafond de decouverte. */
  | "essai"
  /** Abonnement en cours : plafond = quantite facturee. */
  | "payant"
  /** Abonnement payant mais quantite facturee inconnue : on ne bloque pas. */
  | "inconnu"
  /** Ni essai ni abonnement : l'acces est ferme ailleurs. */
  | "ferme";

export interface EtatFlotte {
  statut: StatutFlotte;
  /** Vehicules couverts par l'abonnement. null quand la notion n'a pas de sens. */
  couverts: number | null;
  /** Vehicules actifs declares. */
  actifs: number;
  /** Places restantes. null si inconnu ou sans limite. */
  reste: number | null;
  /** Faut-il refuser un vehicule de plus ? */
  bloque: boolean;
  /** Phrase affichable telle quelle. */
  message: string;
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

export function etatFlotte(input: {
  subscriptionStatus?: string | null;
  /** settings_json.billed_vehicles, pose par le webhook Stripe. */
  billedVehicles?: unknown;
  /** Vehicules actifs reellement declares. */
  actifs?: unknown;
  /** Plafond de l'essai (TRIAL_LIMITS.vehicles). */
  limiteEssai: number;
}): EtatFlotte {
  const actifs = Math.max(0, n(input.actifs));
  const statutAbo = (input.subscriptionStatus || "").toLowerCase();

  if (statutAbo === "trialing") {
    const couverts = Math.max(0, input.limiteEssai);
    const reste = Math.max(0, couverts - actifs);
    return {
      statut: "essai",
      couverts,
      actifs,
      reste,
      bloque: actifs >= couverts,
      message:
        actifs >= couverts
          ? `L'essai couvre ${couverts} véhicule${couverts > 1 ? "s" : ""}, et vous en avez ${actifs}. Choisissez le nombre de véhicules à couvrir pour continuer.`
          : `Essai : ${reste} véhicule${reste > 1 ? "s" : ""} encore disponible${reste > 1 ? "s" : ""}.`,
    };
  }

  if (PAYANTS.includes(statutAbo)) {
    const couverts = n(input.billedVehicles);
    if (couverts <= 0) {
      // Quantite inconnue : on laisse passer, et on le dit. Bloquer ici
      // reviendrait a punir un client qui paie pour un champ vide.
      return {
        statut: "inconnu",
        couverts: null,
        actifs,
        reste: null,
        bloque: false,
        message:
          "Le nombre de véhicules couverts par votre abonnement n'est pas connu. Rien n'est bloqué, mais votre facturation mérite d'être vérifiée.",
      };
    }
    const reste = Math.max(0, couverts - actifs);
    return {
      statut: "payant",
      couverts,
      actifs,
      reste,
      bloque: actifs >= couverts,
      message:
        actifs >= couverts
          ? `Votre abonnement couvre ${couverts} véhicule${couverts > 1 ? "s" : ""}, et vous en avez déjà ${actifs}. Étendez-le pour en ajouter.`
          : `${reste} véhicule${reste > 1 ? "s" : ""} encore couvert${reste > 1 ? "s" : ""} par votre abonnement.`,
    };
  }

  return {
    statut: "ferme",
    couverts: null,
    actifs,
    reste: null,
    bloque: true,
    message: "Aucun abonnement actif. Choisissez une offre pour déclarer votre flotte.",
  };
}

/**
 * Combien de vehicules faut-il couvrir pour en ajouter `aAjouter` ?
 *
 * On part des vehicules ACTIFS et non des vehicules couverts : si le client en
 * exploite deja plus qu'il n'en paie (ce que l'ancienne version autorisait),
 * l'extension doit regulariser l'ecart, pas l'ignorer.
 */
export function cibleApresAjout(etat: EtatFlotte, aAjouter: number): number {
  const ajout = Math.max(1, Math.floor(n(aAjouter)));
  return Math.max(etat.actifs + ajout, (etat.couverts ?? 0) + ajout, 1);
}
