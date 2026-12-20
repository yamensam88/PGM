/**
 * password-rules.ts — Regles de mot de passe SANS dependance Node.
 *
 * Ce module est importable depuis un composant client : c'est ce qui permet au
 * formulaire de changement de mot de passe d'afficher un retour immediat. Le controle
 * des fuites connues (HaveIBeenPwned) reste dans password.ts, cote serveur uniquement,
 * car il exige `crypto` et un appel reseau.
 */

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

