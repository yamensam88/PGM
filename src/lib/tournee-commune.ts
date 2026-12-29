/**
 * Tournee commune : une seule tournee qui melange les colis de plusieurs clients.
 *
 * Le calcul se fait dans le navigateur (public/dispatch/optimisation/outil.html,
 * sources dans scripts/outil-tournee). Ce fichier definit ce qui en sort, et
 * verifie tout avant enregistrement : le contenu vient du navigateur.
 *
 * Stockage : une ligne de events_log par tournee (event_type ci-dessous,
 * event_timestamp = jour de la tournee, contenu dans metadata_json). Aucune
 * table a creer. Les adresses des destinataires sont des donnees personnelles :
 * ni nom ni telephone n'est accepte, et tout est efface au bout de sept jours.
 */
export const EVENT_TOURNEE = "tournee_commune";
export const JOURS_CONSERVATION = 7;

export type StatutArret = "livre" | "non_livre";
export type ClientTournee = { nom: string; col: string; txt: string };
export type PointTournee = { label: string; lat: number; lon: number };
export type ArretTournee = {
  a: string;
  lat: number;
  lon: number;
  /** ok | numero (rue bonne, numero inconnu) | verifier (rue douteuse) */
  s: "ok" | "numero" | "verifier";
  /** Heure estimee, en minutes depuis minuit. */
  t: number;
  /** [indice du client, numero de colis] */
  p: [number, string][];
};
export type Tournee = {
  v: 1;
  mode: "loin" | "boucle" | "choix";
  km: number;
  fin: number;
  depot: PointTournee;
  arrivee: PointTournee | null;
  clients: ClientTournee[];
  stops: ArretTournee[];
};
export type Avancement = Record<string, { s: StatutArret; at: string }>;
export type TourneeEnregistree = Tournee & { date: string; done: Avancement; publie_le: string };

const MAX_ARRETS = 1000;
const MAX_COLIS = 3000;

const texte = (v: unknown, max: number) =>
  // Caracteres de controle retires : ce texte est affiche et partage.
  String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const nombre = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new Error("Tournée illisible : une valeur est hors limites.");
  return n;
};
const couleur = (v: unknown, repli: string) => (/^#[0-9a-f]{3,8}$/i.test(String(v)) ? String(v) : repli);
const point = (v: unknown): PointTournee => {
  const o = (v ?? {}) as Record<string, unknown>;
  return { label: texte(o.label, 200), lat: nombre(o.lat, -90, 90), lon: nombre(o.lon, -180, 180) };
};

/** Relit ce que le navigateur envoie et n'en garde que les champs connus. */
export function lireTournee(brut: unknown): Tournee {
  const o = (brut ?? {}) as Record<string, unknown>;
  const clientsBruts = Array.isArray(o.clients) ? o.clients : [];
  const stopsBruts = Array.isArray(o.stops) ? o.stops : [];
  if (!clientsBruts.length || clientsBruts.length > 10) throw new Error("Tournée illisible : clients manquants.");
  if (!stopsBruts.length) throw new Error("La tournée est vide.");
  if (stopsBruts.length > MAX_ARRETS) throw new Error(`Tournée trop longue : ${MAX_ARRETS} arrêts au maximum.`);

  const clients = clientsBruts.map((c, i) => {
    const x = (c ?? {}) as Record<string, unknown>;
    return { nom: texte(x.nom, 60) || `Client ${i + 1}`, col: couleur(x.col, "#334155"), txt: couleur(x.txt, "#ffffff") };
  });
  let colis = 0;
  const stops = stopsBruts.map((s): ArretTournee => {
    const x = (s ?? {}) as Record<string, unknown>;
    const p = (Array.isArray(x.p) ? x.p : []).map((q): [number, string] => {
      const [i, ref] = Array.isArray(q) ? q : [];
      if (!Number.isInteger(i) || i < 0 || i >= clients.length) throw new Error("Tournée illisible : client inconnu.");
      return [i, texte(ref, 60)];
    });
    if (!p.length) throw new Error("Tournée illisible : arrêt sans colis.");
    colis += p.length;
    if (colis > MAX_COLIS) throw new Error(`Tournée trop lourde : ${MAX_COLIS} colis au maximum.`);
    return {
      a: texte(x.a, 200),
      lat: nombre(x.lat, -90, 90),
      lon: nombre(x.lon, -180, 180),
      s: x.s === "numero" || x.s === "verifier" ? x.s : "ok",
      t: Math.round(nombre(x.t, 0, 100000)),
      p,
    };
  });
  return {
    v: 1,
    mode: o.mode === "loin" || o.mode === "choix" ? o.mode : "boucle",
    km: Math.round(nombre(o.km, 0, 5000) * 100) / 100,
    fin: Math.round(nombre(o.fin, 0, 100000)),
    depot: point(o.depot),
    arrivee: o.arrivee ? point(o.arrivee) : null,
    clients,
    stops,
  };
}

/** Relit une tournee stockee ; null si la ligne est abimee, plutot qu'une page en erreur. */
export function relireTournee(json: unknown): TourneeEnregistree | null {
  try {
    const o = (json ?? {}) as Record<string, unknown>;
    const done: Avancement = {};
    for (const [k, v] of Object.entries((o.done ?? {}) as Record<string, { s?: string; at?: string }>)) {
      if (/^\d+$/.test(k) && (v?.s === "livre" || v?.s === "non_livre")) done[k] = { s: v.s, at: String(v.at ?? "") };
    }
    return { ...lireTournee(o), date: String(o.date ?? ""), publie_le: String(o.publie_le ?? ""), done };
  } catch {
    return null;
  }
}

export function resumeAvancement(t: Pick<TourneeEnregistree, "stops" | "done">) {
  let livres = 0, echecs = 0, dernier = "";
  t.stops.forEach((_, i) => {
    const d = t.done[String(i)];
    if (!d) return;
    if (d.s === "livre") livres++; else echecs++;
    if (d.at > dernier) dernier = d.at;
  });
  const total = t.stops.length;
  return { total, livres, echecs, restants: total - livres - echecs, dernier: dernier || null, pct: total ? Math.round(((livres + echecs) / total) * 100) : 0 };
}

/** Jour civil a Paris : le serveur tourne en UTC, « aujourd'hui » n'y est pas le meme le soir. */
export function jourParis(quand: Date = new Date(), decalage = 0): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(quand);
  if (!decalage) return p;
  const d = new Date(`${p}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + decalage);
  return d.toISOString().slice(0, 10);
}
/** La tournee se prepare la veille : a partir de 14 h on propose le lendemain. */
export function jourPropose(quand: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(quand));
  return jourParis(quand, h >= 14 ? 1 : 0);
}
export const heure = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;

/** Lien officiel Waze. Adresse sure : guidage immediat. Sinon Waze cherche, le chauffeur choisit. */
export function lienWaze(p: { lat: number; lon: number; label: string; sure: boolean }): string {
  return p.sure
    ? `https://waze.com/ul?ll=${p.lat.toFixed(6)}%2C${p.lon.toFixed(6)}&navigate=yes`
    : `https://waze.com/ul?q=${encodeURIComponent(p.label)}`;
}

const nu = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Retrouve l'arret d'un colis a partir du code-barres lu. -1 si le colis n'est pas dans la tournee. */
export function trouverArret(stops: ArretTournee[], code: string): { arret: number; client: number; ref: string } | null {
  const c = nu(code);
  if (c.length < 3) return null;
  const tous = stops.flatMap((s, arret) => s.p.map(([client, ref]) => ({ arret, client, ref }))).filter((x) => x.ref && !/^ligne \d+$/.test(x.ref));
  const exact = tous.find((x) => nu(x.ref) === c);
  if (exact) return exact;
  // L'etiquette contient parfois plus que le numero : on n'accepte qu'une correspondance unique.
  const proches = tous.filter((x) => { const r = nu(x.ref); return Math.min(r.length, c.length) >= 8 && (c.includes(r) || r.includes(c)); });
  return new Set(proches.map((x) => nu(x.ref))).size === 1 ? proches[0] : null;
}
