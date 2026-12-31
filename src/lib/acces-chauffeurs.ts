/**
 * Acces des chauffeurs a leur interface : identifiants courts et mots de passe
 * donnes par la Direction. Module sans dependance serveur, partage avec l'ecran.
 */

/** Minuscules, chiffres, point, tiret : ce qui se tape sans erreur sur un telephone. */
export const IDENTIFIANT_VALIDE = /^[a-z0-9][a-z0-9._-]{2,59}$/;

export function normaliserIdentifiant(brut: string): string {
  return brut.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, "");
}

/** « Le Goff » + « ngba » -> « legoff.ngba » */
export function proposerIdentifiant(nom: string, suffixe: string): string {
  const n = normaliserIdentifiant(nom).replace(/[^a-z0-9-]/g, ""), s = normaliserIdentifiant(suffixe).replace(/[^a-z0-9]/g, "");
  return s ? `${n}.${s}` : n;
}

/** Prefixe du mot de passe : la fin de l'identifiant, en capitales. « moulin.ngba » -> « NGBA » */
export function prefixeMotDePasse(identifiant: string): string {
  const fin = (identifiant.split("@")[0].split(".").slice(1).pop() || "").replace(/[^a-z]/gi, "").toUpperCase();
  return fin.length >= 2 && fin.length <= 8 ? fin : "PGM";
}

/**
 * Exemple : NGBA-4827-1953. Huit chiffres tires au hasard, jamais Math.random.
 * Avec cinq essais par quart d'heure et par compte, les deviner prendrait des siecles ;
 * trois chiffres tomberaient en deux jours.
 */
export function genererMotDePasse(prefixe: string): string {
  const chiffre = () => { const t = new Uint8Array(1); do globalThis.crypto.getRandomValues(t); while (t[0] >= 250); return t[0] % 10; };
  const bloc = () => Array.from({ length: 4 }, chiffre).join("");
  return `${prefixe}-${bloc()}-${bloc()}`;
}
