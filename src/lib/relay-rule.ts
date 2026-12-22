/**
 * relay-rule.ts — La regle de facturation des relais, verifiee sur les donnees
 * de chaque organisation plutot que supposee.
 *
 * ── Le probleme ─────────────────────────────────────────────────────────────
 *
 * PGM facture les colis relais EN PLUS du chargement :
 *
 *     directs livres = charges - avises - retours
 *     relais livres  = relais annonces - avises relais
 *
 * C'est vrai chez l'entreprise sur laquelle l'application a ete batie : sur
 * 1 159 tournees portant des relais, 1 157 ont ete calculees ainsi et aucune
 * autrement. Mais ce n'est pas une loi du metier, c'est une pratique
 * d'entreprise. Un autre sous-traitant peut parfaitement PRELEVER ses relais
 * sur le chargement — un colis depose en relais est alors un colis du
 * chargement qui change seulement de mode de remise.
 *
 * Si la regle du code ne correspond pas a la pratique du client, chaque facture
 * est fausse. De 20 % environ, dans un sens ou dans l'autre. Et rien ne le dit.
 *
 * ── Ce que ce module fait ───────────────────────────────────────────────────
 *
 * La regle est VERIFIABLE sur les releves eux-memes, par une identite simple :
 *
 *     relais en plus       ->  directs + avises + retours = charges
 *     relais preleves      ->  directs + relais + avises + retours = charges
 *
 * Chaque tournee vote. La majorite dit quelle pratique a cours chez ce client,
 * et l'application dit a voix haute si elle facture autrement.
 *
 * ── Ce que ce module s'interdit ─────────────────────────────────────────────
 *
 * Il ne change aucun calcul tout seul. Basculer la facturation d'un client sur
 * la foi d'une statistique, sans que personne ne l'ait valide, serait exactement
 * la faute qu'il est cense empecher. Il constate, il chiffre, il alerte. La
 * decision reste humaine.
 *
 * Il se tait aussi tant qu'il n'a pas de quoi parler : sous un seuil de
 * tournees, une majorite ne veut rien dire, et un outil qui se trompe une fois
 * n'est plus jamais lu.
 */

/** En deca, l'echantillon ne permet pas de conclure. */
export const MIN_RUNS_FOR_RELAY_RULE = 20;

/** Part de tournees concordantes a partir de laquelle une regle est etablie. */
export const RULE_CONFIDENCE = 0.9;

export interface RelayRunObservation {
  /** Colis charges au depart, tels que saisis. */
  loaded?: unknown;
  /** Colis directs livres, tels qu'enregistres. */
  direct?: unknown;
  /** Colis avises (non remis). */
  advised?: unknown;
  /** Colis rentres au depot. */
  returned?: unknown;
  /** Colis annonces pour un point relais. */
  relay?: unknown;
}

export type RelayRuleVerdict =
  /** Ce client n'utilise pas de relais : rien a verifier. */
  | "sans-relais"
  /** Trop peu de tournees avec relais pour conclure. */
  | "insuffisant"
  /** Les releves confirment la regle appliquee par PGM. */
  | "conforme"
  /** Les releves disent l'inverse : la facturation est probablement fausse. */
  | "contraire"
  /** Ni l'une ni l'autre ne ressort : les saisies ne sont pas coherentes. */
  | "incoherent";

export interface RelayRuleAudit {
  verdict: RelayRuleVerdict;
  /** Tournees exploitables (chargement et relais renseignes). */
  examined: number;
  /** Tournees ou les relais s'ajoutent au chargement. */
  additive: number;
  /** Tournees ou les relais sont preleves sur le chargement. */
  deducted: number;
  /** Tournees ne verifiant ni l'une ni l'autre identite. */
  neither: number;
  /** Part de la regle majoritaire, entre 0 et 1. null si rien a mesurer. */
  share: number | null;
  /** Constat, en une phrase affichable telle quelle. */
  message: string;
  /** Ce qu'il y a a faire, ou null quand il n'y a rien a faire. */
  action: string | null;
}

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

const pct = (x: number) => `${Math.round(x * 100)} %`;

/**
 * Confronte la regle appliquee par PGM aux releves d'une organisation.
 *
 * @param runs tournees terminees, de preference sur une periode large : la
 *             pratique d'un client peut avoir change, et seule la masse dit
 *             laquelle a cours aujourd'hui.
 */
export function auditRelayRule(runs: RelayRunObservation[]): RelayRuleAudit {
  let additive = 0;
  let deducted = 0;
  let neither = 0;

  for (const r of runs) {
    const loaded = n(r.loaded);
    const relay = n(r.relay);
    // Sans chargement ni relais, la tournee ne dit rien de la regle.
    if (loaded <= 0 || relay <= 0) continue;

    const sortis = n(r.direct) + n(r.advised) + n(r.returned);
    if (sortis === loaded) additive++;
    else if (sortis + relay === loaded) deducted++;
    else neither++;
  }

  const examined = additive + deducted + neither;

  if (examined === 0) {
    return {
      verdict: "sans-relais",
      examined: 0,
      additive,
      deducted,
      neither,
      share: null,
      message: "Aucune tournée avec relais : la règle de facturation des relais ne s'applique pas ici.",
      action: null,
    };
  }

  const partAdditive = additive / examined;
  const partDeducted = deducted / examined;
  const share = Math.max(partAdditive, partDeducted);

  if (examined < MIN_RUNS_FOR_RELAY_RULE) {
    return {
      verdict: "insuffisant",
      examined,
      additive,
      deducted,
      neither,
      share,
      message: `${examined} tournée(s) avec relais : trop peu pour vérifier la règle de facturation (${MIN_RUNS_FOR_RELAY_RULE} nécessaires).`,
      action: null,
    };
  }

  if (partAdditive >= RULE_CONFIDENCE) {
    return {
      verdict: "conforme",
      examined,
      additive,
      deducted,
      neither,
      share,
      message: `Règle des relais vérifiée sur ${examined} tournées : les colis relais s'ajoutent au chargement (${pct(partAdditive)} de concordance). C'est bien ce que l'application facture.`,
      action: null,
    };
  }

  if (partDeducted >= RULE_CONFIDENCE) {
    return {
      verdict: "contraire",
      examined,
      additive,
      deducted,
      neither,
      share,
      message: `Vos relevés disent l'inverse de ce que l'application facture : sur ${examined} tournées avec relais, ${deducted} montrent des colis relais PRÉLEVÉS sur le chargement (${pct(partDeducted)}), alors que la facturation les ajoute. Chaque tournée avec relais est donc surfacturée.`,
      action:
        "Ne facturez pas ces tournées avant vérification. Comparez une tournée récente avec le bon de livraison correspondant, puis signalez-le : la règle doit être changée pour votre société, elle ne peut pas l'être automatiquement.",
    };
  }

  return {
    verdict: "incoherent",
    examined,
    additive,
    deducted,
    neither,
    share,
    message: `Sur ${examined} tournées avec relais, ${additive} ajoutent les relais au chargement, ${deducted} les en prélèvent et ${neither} ne vérifient ni l'un ni l'autre. Aucune règle ne se dégage : les relevés de colis ne sont pas saisis de la même façon d'une tournée à l'autre.`,
    action:
      "Fixez une convention de saisie avec votre exploitation : le champ « Relais » compte-t-il des colis EN PLUS du chargement, ou DÉJÀ COMPRIS dedans ? Tant que les deux cohabitent, le chiffre d'affaires de ces tournées n'est pas fiable.",
  };
}
