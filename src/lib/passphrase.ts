/**
 * passphrase.ts — Proposer une phrase de passe, plutot que refuser un mot de passe.
 *
 * ── Pourquoi ────────────────────────────────────────────────────────────────
 *
 * Le 24/12/2026, cinq inscriptions de suite ont echoue sur la page /register :
 * deux fois << mot de passe trop previsible >>, puis << apparait dans une fuite
 * de donnees connue >>. Les regles etaient bonnes et le message etait clair.
 * Le probleme est ailleurs : on disait a quelqu'un ce qu'il ne fallait PAS
 * faire, au moment ou il decouvrait le produit, sans jamais lui dire quoi
 * faire. Un prospect refuse deux fois ferme l'onglet.
 *
 * Une phrase de passe tiree au hasard resout les trois refus d'un coup : elle
 * est longue, elle n'est pas previsible, et elle n'a jamais fuite puisqu'elle
 * vient d'etre creee.
 *
 * ── Ce que ca vaut ──────────────────────────────────────────────────────────
 *
 * 128 mots, cinq tirages, plus deux chiffres :
 *     log2(128^5 x 100) = 35 + 6,6 = environ 41,6 bits.
 *
 * Ce n'est pas une cle de chiffrement, et on ne pretend pas le contraire : c'est
 * un mot de passe de compte applicatif, derriere un hachage bcrypt et une
 * limitation des tentatives de connexion. A ce poste, 41 bits tires au hasard
 * valent infiniment mieux qu'un mot de passe choisi par un humain — c'est
 * precisement le genre que HaveIBeenPwned retrouve.
 *
 * ── Le tirage ───────────────────────────────────────────────────────────────
 *
 * crypto.getRandomValues, jamais Math.random : le generateur par defaut est
 * previsible, et proposer une phrase previsible serait pire que ne rien
 * proposer du tout. Le tirage est rejete puis recommence pour ecarter le biais
 * du modulo.
 *
 * Les mots sont courts, courants, sans accent ni homophone penible a retaper :
 * une phrase de passe qu'on n'arrive pas a saisir au clavier finit sur un
 * post-it.
 */

/** 128 mots exactement. Toute modification doit conserver ce compte. */
export const MOTS: readonly string[] = [
  "abri", "acier", "agneau", "aiguille", "amande", "ancre", "anneau", "argile",
  "armoire", "avoine", "balcon", "bambou", "banane", "barrage", "bassin", "bateau",
  "beton", "bijou", "biscuit", "bocal", "bougie", "boussole", "branche", "brique",
  "brume", "bureau", "cabane", "cactus", "cahier", "caillou", "canard", "carotte",
  "cascade", "casque", "cerise", "chaise", "chalet", "chapeau", "charbon", "chemin",
  "cheval", "cigale", "ciseaux", "citron", "clavier", "cloche", "colline", "comete",
  "copeau", "corail", "coude", "coussin", "crayon", "cuivre", "dauphin", "dessin",
  "diamant", "dossier", "echelle", "ecorce", "epingle", "erable", "etoile", "fenetre",
  "ferme", "feuille", "figue", "filet", "flacon", "flamme", "foret", "fougere",
  "fourmi", "fusee", "galet", "gant", "girafe", "givre", "grange", "grenier",
  "guitare", "hameau", "harpe", "hibou", "horizon", "image", "jardin", "jongleur",
  "journal", "laine", "lanterne", "lezard", "lierre", "limace", "lumiere", "lutin",
  "marteau", "menthe", "miroir", "moineau", "moulin", "navire", "nuage", "ombre",
  "orage", "ortie", "palmier", "panier", "papier", "phare", "piano", "pierre",
  "pinceau", "planche", "plume", "poivre", "pomme", "prairie", "quartz", "racine",
  "radeau", "renard", "rivage", "sablier", "saule", "tambour", "tortue", "velours",
];

/** Nombre de mots tires. Cinq : la limite raisonnable avant qu'on ne retienne plus. */
export const NB_MOTS = 5;

/** Separateur. Le tiret se tape partout, l'espace se perd au copier-coller. */
export const SEPARATEUR = "-";

/**
 * Entier aleatoire dans [0, max[, sans biais de modulo.
 *
 * Le modulo d'un octet par une borne qui ne divise pas 256 favorise les
 * premieres valeurs. On rejette donc les tirages de la zone en trop.
 */
function entierAleatoire(max: number): number {
  const limite = Math.floor(256 / max) * max;
  const tampon = new Uint8Array(1);
  const source = globalThis.crypto;
  if (!source?.getRandomValues) {
    // Pas de source sure : on refuse de proposer quoi que ce soit plutot que
    // de produire une phrase previsible avec Math.random.
    throw new Error("Aucun generateur aleatoire sur : impossible de proposer une phrase de passe.");
  }
  for (;;) {
    source.getRandomValues(tampon);
    if (tampon[0] < limite) return tampon[0] % max;
  }
}

/**
 * Une phrase de passe prete a l'emploi, du type :
 *     clavier-tortue-brume-sablier-galet-47
 *
 * Toujours plus longue que le minimum exige, jamais previsible, et introuvable
 * dans une fuite puisqu'elle vient d'etre tiree.
 */
export function genererPhraseDePasse(): string {
  const mots: string[] = [];
  for (let i = 0; i < NB_MOTS; i++) mots.push(MOTS[entierAleatoire(MOTS.length)]);
  const nombre = String(entierAleatoire(90) + 10); // 10 a 99 : jamais un seul chiffre
  return [...mots, nombre].join(SEPARATEUR);
}

/** Entropie annoncee, en bits. Affichee telle quelle : on ne survend pas. */
export function entropieBits(): number {
  return Math.round((NB_MOTS * Math.log2(MOTS.length) + Math.log2(90)) * 10) / 10;
}

export type Solidite = {
  /** 0 a 4. */
  niveau: number;
  label: string;
  /** Classe de couleur, pour l'affichage. */
  ton: "rouge" | "orange" | "ambre" | "vert";
};

/**
 * Solidite affichable, SANS appel reseau.
 *
 * Elle ne remplace pas les regles ni le controle des fuites : elle les precede.
 * Un mot de passe peut paraitre solide ici et etre refuse ensuite parce qu'il a
 * fuite — c'est dit explicitement sous le champ, pour ne pas promettre ce que
 * cette fonction ne sait pas.
 */
export function solidite(mdp: string): Solidite {
  if (!mdp) return { niveau: 0, label: "—", ton: "rouge" };

  let points = 0;
  if (mdp.length >= 12) points++;
  if (mdp.length >= 16) points++;
  if (mdp.length >= 24) points++;

  const familles =
    (/[a-z]/.test(mdp) ? 1 : 0) +
    (/[A-Z]/.test(mdp) ? 1 : 0) +
    (/[0-9]/.test(mdp) ? 1 : 0) +
    (/[^a-zA-Z0-9]/.test(mdp) ? 1 : 0);
  if (familles >= 3) points++;

  // Une repetition ou une suite de clavier annule le benefice de la longueur.
  if (/(.)\1{2,}/.test(mdp) || /(azer|qwer|1234|abcd)/i.test(mdp)) points = Math.min(points, 1);

  const niveau = Math.max(0, Math.min(4, points));
  const labels = ["Très faible", "Faible", "Correct", "Solide", "Excellent"];
  const tons: Solidite["ton"][] = ["rouge", "rouge", "orange", "ambre", "vert"];
  return { niveau, label: labels[niveau], ton: tons[niveau] };
}
