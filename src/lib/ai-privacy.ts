/**
 * ai-privacy.ts — Pseudonymisation avant tout appel a un modele d'IA tiers.
 *
 * PROBLEME CORRIGE : les rapports « Directeur Technique IA » et « Synthese executive »
 * envoyaient a l'API Google Gemini le contenu brut des tournees, noms et prenoms des
 * chauffeurs compris (le prompt demandait explicitement « avec les noms de chauffeurs »).
 * C'est un transfert de donnees personnelles de salaries vers un sous-traitant tiers,
 * non declare aux personnes concernees et absent de toute politique de confidentialite.
 *
 * SOLUTION : les identites sont remplacees par des jetons stables avant l'envoi
 * (« Chauffeur 1 », « Client 2 »...), puis retablies dans le texte renvoye. Le
 * dirigeant lit les vrais noms ; le modele tiers ne les voit jamais.
 *
 * Cela ne dispense pas d'informer les clients de l'usage d'un sous-traitant IA, mais
 * cela retire les donnees personnelles du perimetre du transfert.
 */

/** Cles dont la valeur est traitee comme une identite a pseudonymiser. */
const PERSON_KEYS = new Set([
  "first_name",
  "last_name",
  "full_name",
  "name",
  "driver_name",
  "employee_name",
  "chauffeur",
  "email",
  "phone",
  "plate",
  "license_plate",
  "immatriculation",
]);

/** Cles dont la valeur est un identifiant technique, remplace par un jeton court. */
const ID_KEYS = new Set(["id", "driver_id", "user_id", "vehicle_id", "client_id", "organization_id"]);

export type Pseudonymized = {
  /** Donnees nettoyees, sures a envoyer a un modele tiers. */
  data: any;
  /** Retablit les vrais libelles dans le texte renvoye par le modele. */
  restore: (text: string) => string;
  /** Nombre d'identites remplacees (utile pour journaliser sans exposer les valeurs). */
  replacedCount: number;
};

function labelFor(kind: string, index: number): string {
  const nice: Record<string, string> = {
    driver: "Chauffeur",
    client: "Client",
    vehicle: "Vehicule",
    person: "Personne",
    contact: "Contact",
  };
  return `${nice[kind] || "Element"} ${index}`;
}

function kindForKey(key: string): string {
  if (key.includes("driver") || key.includes("chauffeur") || key.includes("employee")) return "driver";
  if (key.includes("client")) return "client";
  if (key.includes("vehicle") || key.includes("plate") || key.includes("immatric")) return "vehicle";
  if (key === "email" || key === "phone") return "contact";
  return "person";
}

/**
 * Remplace toute identite par un jeton stable, en profondeur.
 * Un meme nom reel donne toujours le meme jeton dans un meme appel, pour que le modele
 * puisse raisonner sur « le meme chauffeur » d'une ligne a l'autre.
 */
export function pseudonymize(input: any): Pseudonymized {
  const forward = new Map<string, string>(); // valeur reelle -> jeton
  const counters: Record<string, number> = {};

  const tokenFor = (value: string, key: string): string => {
    const existing = forward.get(value);
    if (existing) return existing;
    const kind = kindForKey(key);
    counters[kind] = (counters[kind] || 0) + 1;
    const token = labelFor(kind, counters[kind]);
    forward.set(value, token);
    return token;
  };

  const walk = (node: any, parentKey = ""): any => {
    if (node === null || node === undefined) return node;
    if (Array.isArray(node)) return node.map((n) => walk(n, parentKey));
    if (typeof node === "object") {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        const lower = k.toLowerCase();
        if (ID_KEYS.has(lower) && typeof v === "string") {
          out[k] = "ref-" + v.slice(0, 4); // suffisant pour distinguer, insuffisant pour identifier
        } else if (PERSON_KEYS.has(lower) && typeof v === "string" && v.trim()) {
          out[k] = tokenFor(v.trim(), lower);
        } else {
          out[k] = walk(v, lower);
        }
      }
      // Un objet { first_name, last_name } produit deux jetons distincts ; on l'aplatit
      // en une seule identite lisible pour le modele.
      if ("first_name" in out && "last_name" in out) {
        const real = `${(node as any).first_name || ""} ${(node as any).last_name || ""}`.trim();
        if (real) {
          const token = tokenFor(real, parentKey || "driver");
          out.first_name = token;
          out.last_name = "";
          forward.set(real, token);
        }
      }
      return out;
    }
    return node;
  };

  const data = walk(input);

  // Retablissement : jeton -> valeur reelle, du jeton le plus long au plus court
  // pour eviter que « Chauffeur 1 » n'ecrase le debut de « Chauffeur 10 ».
  const reverse = [...forward.entries()]
    .map(([real, token]) => ({ real, token }))
    .sort((a, b) => b.token.length - a.token.length);

  const restore = (text: string): string => {
    if (!text) return text;
    let out = text;
    for (const { real, token } of reverse) {
      out = out.split(token).join(real);
    }
    return out;
  };

  return { data, restore, replacedCount: forward.size };
}
