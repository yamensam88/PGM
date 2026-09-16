/**
 * password.ts — Politique de mot de passe UNIQUE pour toute l'application.
 *
 * Contexte : PGM heberge, pour le compte de ses clients, des grilles tarifaires, des couts de
 * revient et des donnees RH nominatives (dont des jours d'arret maladie = donnees de sante au
 * sens de l'art. 9 RGPD). L'art. 32 impose des mesures de securite adaptees a ce risque.
 * Avant ce fichier, un mot de passe de 2 caracteres etait accepte.
 *
 * Reference : recommandations CNIL / ANSSI — longueur minimale et verification contre les
 * bases de mots de passe compromis, plutot que des regles de complexite arbitraires.
 */

import crypto from "crypto";

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** Suites triviales refusees quelle que soit leur longueur. */
const TRIVIAL_PATTERNS = [
  /^(.)\1+$/, // aaaaaaaaaaaa
  /^0?123456789?0?$/,
  /^(azerty|qwerty|motdepasse|password|transport|chauffeur|logistique)/i,
];

export type PasswordCheck = { ok: true } | { ok: false; error: string };

/**
 * Regles locales (synchrones) — utilisables cote client pour un retour immediat.
 * Ne remplace pas assertStrongPassword(), qui ajoute le controle des fuites connues.
 */
export function checkPasswordRules(password: string, context: { email?: string | null; firstName?: string | null; lastName?: string | null; companyName?: string | null } = {}): PasswordCheck {
  if (!password) return { ok: false, error: "Mot de passe requis." };
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, error: `Le mot de passe doit faire au moins ${PASSWORD_MIN_LENGTH} caracteres.` };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, error: `Le mot de passe ne peut pas depasser ${PASSWORD_MAX_LENGTH} caracteres.` };
  }
  if (password.trim() !== password) {
    return { ok: false, error: "Le mot de passe ne doit pas commencer ni finir par un espace." };
  }
  for (const re of TRIVIAL_PATTERNS) {
    if (re.test(password)) {
      return { ok: false, error: "Ce mot de passe est trop previsible. Choisissez une phrase de passe." };
    }
  }
  const lowered = password.toLowerCase();
  for (const raw of [context.email, context.firstName, context.lastName, context.companyName]) {
    const part = (raw || "").split("@")[0].trim().toLowerCase();
    if (part.length >= 4 && lowered.includes(part)) {
      return { ok: false, error: "Le mot de passe ne doit pas contenir votre nom, votre identifiant ni celui de votre entreprise." };
    }
  }
  return { ok: true };
}

/**
 * Verifie le mot de passe contre la base HaveIBeenPwned, en k-anonymat :
 * seuls les 5 premiers caracteres du SHA-1 quittent le serveur, jamais le mot de passe.
 *
 * Politique d'echec : OUVERTE. Si l'API est injoignable, on n'empeche pas l'utilisateur de
 * creer son compte — les regles locales ci-dessus s'appliquent toujours.
 */
export async function isPasswordBreached(password: string): Promise<boolean> {
  try {
    const sha1 = crypto.createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      signal: controller.signal,
      headers: { "Add-Padding": "true", "User-Agent": "PGM-SaaS" },
      cache: "no-store",
    });
    clearTimeout(timeout);
    if (!res.ok) return false;

    const body = await res.text();
    for (const line of body.split("\n")) {
      const [hashSuffix, countStr] = line.trim().split(":");
      if (hashSuffix === suffix && Number(countStr) > 0) return true;
    }
    return false;
  } catch {
    return false; // fail-open volontaire
  }
}

/**
 * Controle complet. Leve une Error avec un message affichable si le mot de passe est refuse.
 * A appeler AVANT tout bcrypt.hash(), partout : inscription, creation d'utilisateur,
 * reinitialisation, changement de mot de passe.
 */
export async function assertStrongPassword(
  password: string,
  context: { email?: string | null; firstName?: string | null; lastName?: string | null; companyName?: string | null } = {}
): Promise<void> {
  const rules = checkPasswordRules(password, context);
  if (!rules.ok) throw new Error(rules.error);

  if (await isPasswordBreached(password)) {
    throw new Error(
      "Ce mot de passe apparait dans une fuite de donnees connue. Choisissez-en un autre."
    );
  }
}
