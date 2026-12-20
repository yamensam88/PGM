/**
 * legal.ts — Identite de l'editeur et liste des sous-traitants.
 *
 * ⚠️ A COMPLETER AVANT MISE EN LIGNE. Les valeurs marquees TODO sont des espaces reserves :
 * elles doivent etre remplacees par les informations reelles de la societe qui edite PGM.
 * Publier des mentions legales incompletes ou inexactes est une infraction a la LCEN
 * (art. 6-III) — ne pas en publier du tout en est une aussi.
 *
 * Les informations NON marquees TODO ont ete verifiees dans la configuration du projet
 * et sont exactes en l'etat (hebergeur, base de donnees, sous-traitants).
 */

export const LEGAL_LAST_UPDATED = "2026-09-16";

export const EDITEUR = {
  /** TODO — denomination sociale exacte figurant au Kbis. */
  denomination: "TODO — raison sociale (ex. PGM SAS)",
  /** TODO — SAS, SASU, SARL, EI... */
  formeJuridique: "TODO — forme juridique",
  /** TODO — montant du capital social. Non applicable pour une entreprise individuelle. */
  capitalSocial: "TODO — capital social",
  /** TODO — numero SIREN a 9 chiffres. */
  siren: "TODO — SIREN",
  /** TODO — ville du greffe + numero RCS. */
  rcs: "TODO — RCS (ville + numero)",
  /** TODO — numero de TVA intracommunautaire reel. La page facturation affichait FR123456789, qui est fictif. */
  tvaIntracom: "TODO — n° TVA intracommunautaire",
  /** TODO — adresse complete du siege social. */
  adresse: "TODO — adresse du siege social",
  /** TODO — nom du representant legal (directeur de la publication). */
  directeurPublication: "TODO — nom du directeur de la publication",
  /** TODO — adresse e-mail de contact reellement relevee, sur un domaine que vous controlez. */
  email: "TODO — contact@votre-domaine.fr",
  /** TODO — telephone (facultatif mais fortement conseille pour vendre en B2B). */
  telephone: "TODO — telephone",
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

/** Adresse de contact pour l'exercice des droits RGPD. TODO si differente du contact general. */
export const CONTACT_DONNEES = "TODO — donnees@votre-domaine.fr";
