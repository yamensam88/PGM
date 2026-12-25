/**
 * legal.ts — Identite de l'editeur et liste des sous-traitants.
 *
 * Valeurs verifiees le 20/12/2026 au Registre National des Entreprises
 * (annuaire-entreprises.data.gouv.fr, sources INSEE / INPI) : SIREN 912 471 752,
 * NGBA (enseigne ADVICE), SAS au capital de 50 000 EUR, siege a Uxegney (88390),
 * en activite, code NAF 49.41B.
 *
 * Toute modification ici se repercute sur /mentions-legales, /cgv, /confidentialite
 * et /sous-traitance. Les sous-traitants listes plus bas refletent la configuration
 * reelle du projet : toute nouvelle integration doit y etre ajoutee.
 */

/**
 * Date de derniere revision des textes juridiques.
 *
 * Elle est enregistree dans cgv_version a chaque inscription : c'est la preuve
 * de QUELLE version le client a acceptee. Toute modification du contenu des
 * CGV doit donc la faire avancer, sinon deux clients ayant accepte des textes
 * differents porteraient la meme reference.
 *
 * 24/12/2026 : duree de l'essai ramenee de sept a cinq jours (article 2).
 * 25/12/2026 : adresse de contact remplacee par contact@pgm.supply (article 15).
 */
export const LEGAL_LAST_UPDATED = "2026-12-25";

export const EDITEUR = {
  /** Denomination sociale au RNE. Enseigne commerciale : ADVICE. SIRET du siege : 912 471 752 00051. */
  denomination: "NGBA",
  formeJuridique: "SAS, société par actions simplifiée",
  capitalSocial: "50 000 €",
  siren: "912 471 752",
  /** Greffe du siege social (Uxegney, Vosges). Verifier le libelle exact sur l'extrait Kbis. */
  rcs: "RCS Épinal 912 471 752",
  tvaIntracom: "FR93 912 471 752",
  adresse: "6 chemin de la Godelle, 88390 Uxegney, France",
  directeurPublication: "Sami Radhouani",
  email: "contact@pgm.supply",
  telephone: "",
} as const;

/** Verifie dans la configuration du projet (vercel.json, en-tetes de reponse). */
export const HEBERGEUR = {
  nom: "Vercel Inc.",
  adresse: "440 N Barranca Ave #4133, Covina, CA 91723, Etats-Unis",
  site: "https://vercel.com",
  region: "Region d'execution europeenne (Paris, cdg1)",
} as const;

/** Verifie dans DATABASE_URL : Supabase sur AWS eu-west-1 (Irlande). */
export const HEBERGEUR_DONNEES = {
  nom: "Supabase (infrastructure Amazon Web Services)",
  region: "eu-west-1 — Irlande, Union europeenne",
} as const;

export type SousTraitant = {
  nom: string;
  role: string;
  donnees: string;
  localisation: string;
  garantie: string;
};

/**
 * Liste etablie a partir des dependances et de la configuration reelles du projet.
 * Toute nouvelle integration doit etre ajoutee ici ET dans le contrat de sous-traitance.
 */
export const SOUS_TRAITANTS: SousTraitant[] = [
  {
    nom: "Vercel Inc.",
    role: "Hebergement de l'application",
    donnees: "Donnees techniques de connexion, contenu des requetes",
    localisation: "Execution en Union europeenne (Paris) ; societe etablie aux Etats-Unis",
    garantie: "Clauses contractuelles types de la Commission europeenne",
  },
  {
    nom: "Supabase (Amazon Web Services)",
    role: "Base de donnees",
    donnees: "Ensemble des donnees du compte client",
    localisation: "Irlande (eu-west-1), Union europeenne",
    garantie: "Traitement au sein de l'Union europeenne",
  },
  {
    nom: "Resend",
    role: "Envoi des e-mails transactionnels",
    donnees: "Adresse e-mail, nom, contenu du message",
    localisation: "Etats-Unis",
    garantie: "Clauses contractuelles types de la Commission europeenne",
  },
  {
    nom: "Stripe",
    role: "Encaissement des abonnements",
    donnees: "Donnees de facturation et de paiement",
    localisation: "Irlande / Etats-Unis",
    garantie: "Clauses contractuelles types ; PGM ne stocke aucune donnee de carte bancaire",
  },
  {
    nom: "Google (API Gemini)",
    role: "Redaction des rapports d'analyse",
    donnees:
      "Indicateurs chiffres uniquement. Les identites (noms de salaries, adresses e-mail, identifiants) sont remplacees par des jetons anonymes avant tout envoi et retablies apres reception : aucune donnee personnelle n'est transmise a ce sous-traitant.",
    localisation: "Etats-Unis",
    garantie: "Pseudonymisation systematique en amont (voir src/lib/ai-privacy.ts)",
  },
];

/** Adresse de contact pour l'exercice des droits RGPD. */
export const CONTACT_DONNEES = "contact@pgm.supply";
