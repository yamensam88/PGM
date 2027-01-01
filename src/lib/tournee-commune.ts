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

/**
 * Preparation : les colis deja places et leur partage entre chauffeurs, avant tout envoi.
 * Elle permet de preparer sur un ordinateur et de reprendre sur un telephone. Effacee
 * au bout de sept jours comme les tournees.
 */
export const EVENT_PREPARATION = "tournee_preparation";
/** [client, numero, adresse cherchee, ville, code postal, lat, lon, adresse trouvee, statut] */
export type ColisPrepare = [number, string, string, string, string, number | null, number | null, string, string];
export type Preparation = {
  v: 1; mode: Tournee["mode"]; depot: PointTournee; arrivee: PointTournee | null;
  depart: string; svc: number; nb: string; maxh: number;
  clients: { nom: string; col: number }[]; tours: ColisPrepare[][]; hors: ColisPrepare[];
};
export type ResumePreparation = { titre: string; par: string; le: string };

export function lirePreparation(brut: unknown): Preparation {
  const o = (brut ?? {}) as Record<string, unknown>;
  const clients = (Array.isArray(o.clients) ? o.clients : []).map((c, i) => {
    const x = (c ?? {}) as Record<string, unknown>;
    return { nom: texte(x.nom, 60) || `Client ${i + 1}`, col: Math.round(nombre(x.col, 0, 6)) };
  });
  if (!clients.length || clients.length > 6) throw new Error("Préparation illisible : clients manquants.");
  let n = 0;
  const colis = (v: unknown): ColisPrepare => {
    const q = Array.isArray(v) ? v : [];
    if (!Number.isInteger(q[0]) || q[0] < 0 || q[0] >= clients.length) throw new Error("Préparation illisible : client inconnu.");
    if (++n > MAX_COLIS) throw new Error(`Préparation trop lourde : ${MAX_COLIS} colis au maximum.`);
    const place = q[5] !== null && q[5] !== undefined;
    return [q[0], texte(q[1], 60), texte(q[2], 200), texte(q[3], 80), texte(q[4], 10), place ? nombre(q[5], -90, 90) : null, place ? nombre(q[6], -180, 180) : null, texte(q[7], 200),
      ["ok", "numero", "verifier", "introuvable"].includes(q[8]) ? q[8] : "verifier"];
  };
  const tours = (Array.isArray(o.tours) ? o.tours : []).map((t) => (Array.isArray(t) ? t : []).map(colis));
  if (!tours.length || tours.length > 20 || tours.some((t) => !t.length || t.some((c) => c[5] === null))) throw new Error("La préparation est vide ou incomplète.");
  return {
    v: 1, mode: o.mode === "loin" || o.mode === "choix" ? o.mode : "boucle",
    depot: point(o.depot), arrivee: o.mode === "choix" ? point(o.arrivee) : null,
    depart: /^\d{2}:\d{2}$/.test(String(o.depart)) ? String(o.depart) : "10:30",
    svc: nombre(o.svc, 0, 60), nb: /^(min|\d{1,2})$/.test(String(o.nb)) ? String(o.nb) : "1", maxh: nombre(o.maxh, 1, 24),
    clients, tours, hors: (Array.isArray(o.hors) ? o.hors : []).map(colis),
  };
}
export function titrePreparation(p: Preparation): string {
  const tous = [...p.tours.flat(), ...p.hors];
  const noms = p.clients.filter((_, i) => tous.some((c) => c[0] === i)).map((c) => c.nom).join(", ");
  return `${noms} : ${tous.length} colis, ${p.tours.length} tournée${p.tours.length > 1 ? "s" : ""}`;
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

/**
 * Applis ou le chauffeur scanne le colis, une par client. Aucune n'a de lien public
 * vers un colis precis : on ouvre l'appli, le chauffeur y est deja connecte et scanne.
 *   iPhone  : fiche App Store, qui affiche « Ouvrir » (pas de lien direct connu).
 *   Android : lancement direct ; sinon Play Store, ou retour sur PGM pour Cainiao,
 *             dont l'appli n'est pas au Play Store. Son nom technique est deduit de la
 *             version espagnole (com.cainiao.cs.global.es) : A CONFIRMER sur un telephone.
 */
const APPLIS = [
  { cle: /ca[iï]niao/i, nom: "Cainiao", ios: "https://apps.apple.com/fr/app/lds-epod-fr/id6701999059", android: "com.cainiao.cs.global.fr", playStore: false },
  { cle: /gofo/i, nom: "GoFo", ios: "https://apps.apple.com/fr/app/gofo-courier-fr/id6451254755", android: "com.cps.courier.android", playStore: true },
];
/** Lien qui ouvre l'appli du client sur ce telephone ; null si client inconnu ou ordinateur. */
export function lienAppli(client: string, userAgent: string, retour: string): { nom: string; href: string } | null {
  const a = APPLIS.find((x) => x.cle.test(client));
  if (!a) return null;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return { nom: a.nom, href: a.ios };
  if (!/Android/i.test(userAgent)) return null;
  const repli = a.playStore ? `https://play.google.com/store/apps/details?id=${a.android}` : retour;
  return { nom: a.nom, href: `intent:#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=${a.android};S.browser_fallback_url=${encodeURIComponent(repli)};end` };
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
