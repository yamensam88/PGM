/**
 * password.ts — Politique de mot de passe, cote SERVEUR.
 *
 * Contexte : PGM heberge, pour le compte de ses clients, des grilles tarifaires, des couts de
 * revient et des donnees RH nominatives (dont des jours d'arret maladie = donnees de sante au
 * sens de l'art. 9 RGPD). L'art. 32 impose des mesures de securite adaptees a ce risque.
 * Avant ce fichier, un mot de passe de 2 caracteres etait accepte.
 *
 * Reference : recommandations CNIL / ANSSI — longueur minimale et verification contre les
 * bases de mots de passe compromis, plutot que des regles de complexite arbitraires.
 *
 * Les regles synchrones vivent dans password-rules.ts, importable cote client.
 */

import crypto from "crypto";

export {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  checkPasswordRules,
  type PasswordCheck,
} from "@/lib/password-rules";

import { checkPasswordRules } from "@/lib/password-rules";

/**
 * Verifie le mot de passe contre la base HaveIBeenPwned, en k-anonymat :
 * seuls les 5 premiers caracteres du SHA-1 quittent le serveur, jamais le mot de passe.
 *
 * Politique d'echec : OUVERTE. Si l'API est injoignable, on n'empeche pas l'utilisateur de
 * creer son compte — les regles locales s'appliquent toujours.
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
