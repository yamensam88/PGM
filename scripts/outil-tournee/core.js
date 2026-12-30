// ---------- Moteur : aucune dépendance, testable seul ----------
const ROAD_FACTOR = 1.35; // route / ligne droite, mesuré autour d'Épinal (31 trajets)

function haversine(a, b) {
  const t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLon = (b.lon - a.lon) * t;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s)));
}
const pairKey = (a, b) => {
  const f = (p) => p.lat.toFixed(5) + "," + p.lon.toFixed(5);
  const x = f(a), y = f(b);
  return x < y ? x + "|" + y : y + "|" + x;
};
// Distance de route connue si on l'a, sinon estimation.
function roadKm(a, b, known) {
  if (a.lat === b.lat && a.lon === b.lon) return 0;
  const k = known ? known.get(pairKey(a, b)) : undefined;
  return k !== undefined ? k : haversine(a, b) * ROAD_FACTOR;
}
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Ordre de passage. depot : point de départ ; stops : arrêts ; retour : revient-on au dépôt ?
 * Recherche locale (2-opt + déplacement de segments), relancée depuis des perturbations.
 */
function optimise(depot, stops, { retour = true, end = null, known = null, budgetMs = 900, seed = 7 } = {}) {
  const n0 = stops.length;
  if (!n0) return { order: [], km: 0 };
  const pts = end ? [depot, ...stops, end] : [depot, ...stops];
  const open = !!end || !retour; // le dernier point est l'arrivée : imposée (end) ou libre (point fictif)
  const n = n0 + 1 + (open ? 1 : 0);
  const D = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) D[i][j] = D[j][i] = roadKm(pts[i], pts[j], known);
  const BIG = 1e5;
  if (open) { const f = n - 1; D[f][0] = D[0][f] = -BIG; } // point fictif : fin de tournée libre, collé au dépôt
  const len = (T) => { let s = 0; for (let i = 0; i < n; i++) s += D[T[i]][T[(i + 1) % n]]; return s; };

  function local(T) {
    let better = true;
    while (better) {
      better = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = T[i], b = T[i + 1], c = T[j], d = T[(j + 1) % n];
          if (a === d || b === c) continue;
          if (D[a][c] + D[b][d] - D[a][b] - D[c][d] < -1e-9) {
            for (let x = i + 1, y = j; x < y; x++, y--) { const t = T[x]; T[x] = T[y]; T[y] = t; }
            better = true;
          }
        }
      }
      for (let L = 1; L <= 3; L++) for (let i = 0; i < n && n > L + 2; i++) {
        const seg = []; for (let k = 0; k < L; k++) seg.push(T[(i + k) % n]);
        const p = T[(i - 1 + n) % n], q = T[(i + L) % n];
        const gain = D[p][seg[0]] + D[seg[L - 1]][q] - D[p][q];
        if (gain < 1e-9) continue;
        const rest = []; for (let k = 0; k < n - L; k++) rest.push(T[(i + L + k) % n]);
        let best = -1e-9, at = -1, rev = false;
        for (let k = 0; k < rest.length - 1; k++) {
          const u = rest[k], v = rest[k + 1], base = -D[u][v] - gain;
          const d1 = D[u][seg[0]] + D[seg[L - 1]][v] + base, d2 = D[u][seg[L - 1]] + D[seg[0]][v] + base;
          if (d1 < best) { best = d1; at = k; rev = false; }
          if (d2 < best) { best = d2; at = k; rev = true; }
        }
        if (at >= 0) { if (rev) seg.reverse(); rest.splice(at + 1, 0, ...seg); for (let k = 0; k < n; k++) T[k] = rest[k]; better = true; }
      }
    }
    return T;
  }
  // Départ : plus proche voisin
  const left = new Set(); for (let i = 1; i < n; i++) left.add(i);
  const T0 = [0]; if (open) { left.delete(n - 1); }
  while (left.size) { const c = T0[T0.length - 1]; let b = -1, bd = Infinity; for (const x of left) if (D[c][x] < bd) { bd = D[c][x]; b = x; } T0.push(b); left.delete(b); }
  if (open) T0.push(n - 1);
  let best = local(T0.slice()), bl = len(best), cur = best.slice(), cl = bl;
  const R = rng(seed), t0 = Date.now(), maxIt = n < 6 ? 5 : 40000;
  for (let it = 0; it < maxIt && Date.now() - t0 < budgetMs && n > 7; it++) {
    const w = Math.min(n - 1, 50), s = Math.floor(R() * n); // perturbation locale : 4 morceaux voisins recollés autrement
    const rot = cur.slice(s).concat(cur.slice(0, s));
    const c = [0, 0, 0].map(() => 1 + Math.floor(R() * (w - 1))).sort((a, b) => a - b);
    const T = local([...rot.slice(0, c[0]), ...rot.slice(c[1], c[2]), ...rot.slice(c[0], c[1]), ...rot.slice(c[2])]);
    const l = len(T);
    if (l < cl + 1e-9) { cur = T; cl = l; if (l < bl - 1e-9) { best = T.slice(); bl = l; } }
  }
  const z = best.indexOf(0); let r = best.slice(z).concat(best.slice(0, z));
  if (open) { if (r[1] === n - 1) r = [0, ...r.slice(1).reverse()]; r = r.filter((x) => x !== n - 1); }
  const order = r.slice(1).map((i) => i - 1);
  return { order, km: tourKm(depot, order.map((i) => stops[i]), end || retour, known) };
}
// retour : true = revenir au départ, un point = finir là, false = finir au dernier arrêt
function tourKm(depot, seq, retour, known) {
  let s = 0, p = depot; for (const x of seq) { s += roadKm(p, x, known); p = x; }
  return seq.length && retour ? s + roadKm(p, retour === true ? depot : retour, known) : s;
}
// Du plus près au plus loin : on finit par l'arrêt le plus éloigné du départ, par le chemin le plus court.
function nearToFar(depot, stops, opt) {
  if (stops.length < 2) return optimise(depot, stops, { ...opt, retour: false });
  let f = 0; stops.forEach((s, i) => { if (haversine(depot, s) > haversine(depot, stops[f])) f = i; });
  const idx = stops.map((_, i) => i).filter((i) => i !== f), r = optimise(depot, idx.map((i) => stops[i]), { ...opt, end: stops[f] });
  return { order: [...r.order.map((i) => idx[i]), f], km: r.km };
}
// Paires utiles à mesurer : chaque point avec ses plus proches voisins.
function neighbourPairs(points, k, known) {
  const out = new Map();
  points.forEach((a, i) => {
    points.map((b, j) => [j, i === j ? Infinity : haversine(a, b)]).sort((x, y) => x[1] - y[1]).slice(0, k)
      .forEach(([j, d]) => { if (d > 0 && d < Infinity) { const key = pairKey(a, points[j]); if (!known.has(key)) out.set(key, [a, points[j]]); } });
  });
  return [...out.entries()];
}

// ---------- Lecture des fichiers ----------
const plain = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function parseCsv(text) {
  text = text.replace(/^\ufeff/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const sep = ["\t", ";", ",", "|"].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0];
  if (sep[1] < 2) return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => [l.trim()]);
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === "") q = true;
    else if (c === sep[0]) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
async function readXlsx(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let e = buf.byteLength - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("Ce n'est pas un fichier Excel .xlsx. Enregistre-le en .xlsx ou en .csv.");
  const files = {}; let p = dv.getUint32(e + 16, true);
  for (let i = dv.getUint16(e + 10, true); i > 0; i--) {
    const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
    files[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl))] = { m, cs, off };
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  const get = async (name) => {
    const f = files[name]; if (!f) return null;
    const s = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true), d = u8.subarray(s, s + f.cs);
    if (f.m === 0) return new TextDecoder().decode(d);
    return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
  const xml = (t) => new DOMParser().parseFromString(t, "application/xml");
  const texts = (el) => [...el.getElementsByTagNameNS("*", "t")].filter((t) => t.parentNode.localName !== "rPh").map((t) => t.textContent).join("");
  const ss = await get("xl/sharedStrings.xml");
  const shared = ss ? [...xml(ss).getElementsByTagNameNS("*", "si")].map(texts) : [];
  let best = [];
  for (const name of Object.keys(files).filter((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f)).sort()) {
    const rows = [...xml(await get(name)).getElementsByTagNameNS("*", "row")].map((r) => {
      const out = []; let next = 0;
      for (const c of r.getElementsByTagNameNS("*", "c")) {
        const ref = (c.getAttribute("r") || "").replace(/\d+/g, "");
        let col = next; if (ref) { col = 0; for (const ch of ref) col = col * 26 + ch.charCodeAt(0) - 64; col--; }
        next = col + 1;
        const t = c.getAttribute("t"), v = c.getElementsByTagNameNS("*", "v")[0];
        out[col] = t === "inlineStr" ? texts(c) : v ? (t === "s" ? shared[+v.textContent] ?? "" : v.textContent) : "";
      }
      return Array.from(out, (x) => x ?? "");
    }).filter((r) => r.some((x) => String(x).trim()));
    if (rows.length > best.length) best = rows;
  }
  return best;
}
const FIELDS = {
  adresse: ["adresse de livraison", "adresse destinataire", "adresse complete", "delivery address", "receiver address", "adresse", "address", "rue", "street", "voie", "adr"],
  cp: ["code postal", "codepostal", "postal code", "postcode", "zip code", "zipcode", "zip", "cp"],
  ville: ["ville", "city", "commune", "localite", "town"],
  colis: ["numero de commande commerciale", "numero de suivi", "n de suivi", "tracking number", "tracking", "numero de colis", "n colis", "ref colis", "reference colis", "waybill", "barcode", "code barre", "colis", "parcel", "reference", "ref"],
};
// Colonnes qui ressemblent aux bonnes sans l'être : expéditeur, retour, alertes, corrections (traitées à part).
const PIEGE = /\b(?:shipper|return|expediteur|invalide|abnormal|abnormale|etiquette|modified|destination zip)\b/;
const GPS = /latitude.*longitude/, CORRIGE = { adresse: "modified detail address", cp: "modified zip code", ville: "modified city" };
function lirePosition(s) {
  const m = String(s ?? "").match(/^\s*\(?(-?\d+\.\d+)\s*[,;]\s*(-?\d+\.\d+)\)?\s*$/); if (!m) return null;
  const [a, b] = [+m[1], +m[2]], fr = (la, lo) => la > 41 && la < 51.5 && lo > -5.5 && lo < 10;
  return fr(a, b) ? { lat: a, lon: b } : fr(b, a) ? { lat: b, lon: a } : null;
}
// Fichier sans titres (Colis Privé) : on reconnaît le code postal, la ville et le numéro de colis à leur contenu.
function devineColonnes(rows, adresse) {
  const w = Math.max(...rows.map((r) => r.length)), n = rows.length, map = { adresse, cp: -1, ville: -1, colis: -1 }; if (n < 5) return map;
  const col = (c) => rows.map((r) => String(r[c] ?? "").trim()), part = (v, re) => v.filter((x) => re.test(x)).length / n;
  for (let c = 0; c < w; c++) {
    if (c === adresse) continue; const v = col(c);
    if (map.cp < 0 && part(v, /^\d{5}$/) > 0.9 && new Set(v).size < n * 0.6) map.cp = c;
    else if (map.colis < 0 && part(v, /^(?=.*\d{5})[A-Z0-9-]{8,30}$/i) > 0.9 && new Set(v).size > n * 0.95) map.colis = c;
  }
  if (map.cp >= 0) for (const c of [map.cp - 1, map.cp + 1]) if (map.ville < 0 && c >= 0 && c < w && c !== adresse && c !== map.colis && part(col(c), /^[^\d]{2,}$/) > 0.9) map.ville = c;
  return map;
}
// Trouve la ligne d'en-tête et les colonnes utiles. Les autres colonnes (nom, téléphone…) sont ignorées.
function detectColumns(rows) {
  let best = { head: -1, map: { adresse: -1, cp: -1, ville: -1, colis: -1 }, score: 0 };
  rows.slice(0, 15).forEach((r, i) => {
    const cells = r.map((c, k) => (/\d/.test(c) || PIEGE.test(plain(c)) || (rows.length > i + 1 && !rows.slice(i + 1).some((x) => String(x[k] ?? "").trim())) ? "" : plain(c))), map = {}, used = new Set(); let score = 0;
    for (const [f, names] of Object.entries(FIELDS)) {
      map[f] = -1;
      for (const exact of [true, false]) {
        for (const nm of names) {
          const at = cells.findIndex((c, k) => !used.has(k) && c && c.length < 45 && (exact ? c === nm : (" " + c + " ").includes(" " + nm + " ")));
          if (at >= 0) { map[f] = at; break; }
        }
        if (map[f] >= 0) break;
      }
      if (map[f] >= 0) { used.add(map[f]); score += f === "adresse" ? 3 : 1; }
    }
    if (map.adresse >= 0 && score > best.score) best = { head: i, map, score };
  });
  if (best.head < 0 && rows.length) {
    // Pas d'en-tête : la colonne qui ressemble le plus à des adresses
    const w = Math.max(...rows.map((r) => r.length)); let bc = 0, bs = -1;
    for (let c = 0; c < w; c++) { const s = rows.filter((r) => /\b\d{5}\s+(?!x$)[a-z]|(^|\s)(rue|avenue|av|route|place|chemin|impasse|allee|lotissement|bd|boulevard)\s/i.test(plain(r[c]) + " x")).length; if (s > bs) { bs = s; bc = c; } }
    best.map = devineColonnes(rows, bc);
  }
  return best;
}
function rowsToParcels(rows, det, client) {
  const { map, head } = det, out = [], titres = head >= 0 ? rows[head].map(plain) : [];
  const gps = titres.findIndex((t) => GPS.test(t)), neuf = Object.fromEntries(Object.entries(CORRIGE).map(([f, t]) => [f, titres.indexOf(t)]));
  rows.slice(head + 1).forEach((r, i) => {
    const c = (k) => (k >= 0 ? String(r[k] ?? "").trim() : ""), corrige = !!c(neuf.adresse);
    const g = (f) => (corrige && f in neuf && c(neuf[f])) || c(map[f]);
    let cp = g("cp").replace(/\.0$/, ""); if (/^\d{4}$/.test(cp)) cp = "0" + cp;
    const adresse = g("adresse"), ville = g("ville");
    if (!adresse && !cp && !ville) return;
    let q = adresse.replace(/\s+/g, " ");
    if (cp && !q.includes(cp)) q += " " + cp;
    if (ville && !plain(q).includes(plain(ville))) q += " " + ville;
    out.push({ client, ref: g("colis") || `ligne ${head + 2 + i}`, query: q.trim(), ville, gps: corrige ? null : lirePosition(c(gps)), cp: cp || (q.match(/\b\d{5}\b/g) || []).pop() || "" });
  });
  return out;
}
// Étage, appartement, bâtiment… : utiles au chauffeur, gênants pour trouver la rue. L'adresse affichée reste entière.
function streetOnly(q) {
  return q.replace(/^[^\d,]{2,40},\s*(?=\d+\s*(?:bis|ter|[a-z]\b)?\s*,?\s*[a-zà-ÿ])/i, "").replace(/,?\s*\b(?:FRA|France)\s*$/i, "").replace(/[,;(\-]?\s*\b(?:\d+\s*(?:er|e|è?me|eme)|rdc|rez)\s*(?:[ée]tage|de chauss[ée]e|[ée]t\b)\)?/gi, " ")
    .replace(/[,;(\-]?\s*\b(?:app|apt|appt|aprt|appart|appartement|logement|logt|bat|b[âa]t|b[âa]timent|esc|escalier|porte|interphone|digicode)\b\.?\s*(?:n°?\s*)?(?:[a-z]?\d{1,4}[a-z]?|[a-z])\b(?!['’])\)?/gi, " ")
    .replace(/\s+,/g, ",").replace(/\s+/g, " ").trim();
}
const TYPES = { rue: "rue", r: "rue", avenue: "avenue", av: "avenue", ave: "avenue", boulevard: "boulevard", bd: "boulevard", bld: "boulevard", place: "place", pl: "place", route: "route", rte: "route", chemin: "chemin", che: "chemin", chem: "chemin", ch: "chemin", impasse: "impasse", imp: "impasse", allee: "allee", all: "allee", quai: "quai", square: "square", faubourg: "faubourg", fg: "faubourg" };
const SHORT = { st: "saint", ste: "sainte", gal: "general", dr: "docteur", mal: "marechal", pdt: "president" };
const SMALL = new Set("de du des la le les l d a au aux et en sur sous bis ter quater n no".split(" "));
function streetWords(s) {
  const w = plain(s).split(" "), type = w.map((x) => TYPES[x]).find(Boolean) || "";
  return { type, words: w.filter((x) => x && !TYPES[x] && !SMALL.has(x) && !/^\d+[a-z]?$/.test(x)).map((x) => SHORT[x] || x) };
}
function near(a, b) {
  if (a === b) return true; const max = Math.min(a.length, b.length) > 7 ? 2 : Math.min(a.length, b.length) > 3 ? 1 : 0;
  if (Math.abs(a.length - b.length) > max) return false;
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const r = [i]; for (let k = 1; k <= b.length; k++) r[k] = Math.min(p[k] + 1, r[k - 1] + 1, p[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)); p = r; }
  return p[b.length] <= max;
}
// Sans code postal, la commune fait la preuve. « St Dié » vaut « Saint-Dié-des-Vosges » ; « Nancy » ne vaut pas « Épinal ».
function sameTown(a, b) {
  const w = (s) => plain(s).split(" ").filter((x) => x && !SMALL.has(x) && x !== "cedex" && !/^\d+$/.test(x)).map((x) => SHORT[x] || x);
  const [c, l] = [w(a), w(b)].sort((x, y) => x.length - y.length);
  return c.length > 0 && c.every((x) => l.some((y) => near(x, y))) && near(c[0], l[0]);
}
const rueSeule = (query, ville) => {
  const q = query.replace(/\b\d{5}\b.*$/, ""); if (q !== query || !ville) return q;
  return q.toLowerCase().endsWith(ville.toLowerCase()) ? q.slice(0, -ville.length) : q;
};
// Quand l'adresse complète ne donne rien, on réessaie sans ce qui est écrit pour le livreur (« maison », « à droite », « tout au-dessus »…).
function courte(q, ville) {
  let s = rueSeule(q.replace(/(\b\d{5}\b).*$/, "$1"), ville).replace(/[’`]/g, "'").trim();
  const c = s.replace(/[\s,;(\-]+(?:maison|logement|r[ée]sidence|immeuble|droite|gauche|chez|derri[èe]re|face|au fond|tout au|en face|portail|sonnette|bo[iî]te|[ée]tage|b[âa]timent|b[âa]t|appartement|apt|appt|aprt)\b.*$/i, "");
  if (streetWords(c).words.length) s = c;
  return (s.replace(/[\s,]+$/, "") + " " + ((q.match(/\b\d{5}\b/) || [""])[0]) + " " + (ville || "")).replace(/\s+/g, " ").trim();
}
function sameStreet(query, name, ville) {
  const q = streetWords(rueSeule(query, ville)), h = streetWords(name);
  if (!h.words.length || (q.type && h.type && q.type !== h.type)) return false;
  const hit = h.words.map((x) => q.words.some((y) => near(x, y)));
  return hit[hit.length - 1] && hit.filter(Boolean).length * 2 >= hit.length;
}
// ok : sûre. numero : bonne rue, numéro absent de la base. verifier : la rue trouvée n'est pas celle demandée, ou la commune est douteuse.
function judge(parcel, hit) {
  if (!hit) return "introuvable";
  if (hit.doute) return "verifier";
  if (!sameStreet(parcel.query, hit.name || "", parcel.ville)) return "verifier";
  if (parcel.cp && hit.cp && parcel.cp !== hit.cp && !(" " + plain(parcel.query) + " ").includes(" " + plain(hit.city || "?") + " ")) return "verifier";
  if (!parcel.cp && parcel.ville && ![hit.city, hit.oldcity].some((v) => v && sameTown(parcel.ville, v))) return "verifier";
  if (hit.type === "housenumber") return "ok";
  return /^\D{0,12}\d/.test(rueSeule(streetOnly(parcel.query), parcel.ville)) ? "numero" : "ok";
}
function groupStops(parcels) {
  const m = new Map();
  for (const p of parcels) {
    if (p.lat === undefined) continue;
    const k = p.status === "ok" ? p.lat.toFixed(5) + "," + p.lon.toFixed(5) : "?" + plain(p.query);
    if (!m.has(k)) m.set(k, { lat: p.lat, lon: p.lon, label: p.status === "ok" ? p.label : p.query, found: p.label, status: p.status, parcels: [] });
    m.get(k).parcels.push(p);
  }
  return [...m.values()];
}
const legMinutes = (km) => (km <= 0 ? 0 : (km / (km < 1 ? 18 : km < 4 ? 32 : 48)) * 60);
// ---------- Plusieurs chauffeurs ----------
/** Durée d'une suite d'arrêts, en minutes : route, arrêts, retour éventuel. */
function dureeTournee(depot, seq, end, { known = null, svc = 2 } = {}) {
  let t = 0, p = depot; for (const s of seq) { t += legMinutes(roadKm(p, s, known)) + svc + 0.5 * (s.parcels.length - 1); p = s; }
  return end && seq.length ? t + legMinutes(roadKm(p, end, known)) : t;
}
/**
 * Partage les arrêts entre k chauffeurs, avec des journées les plus égales possible.
 * On range d'abord tous les arrêts sur une grande boucle, puis on la coupe en k morceaux :
 * chaque chauffeur garde ainsi un secteur d'un seul tenant.
 */
function repartir(depot, stops, k, end, opt = {}) {
  if (k <= 1 || stops.length <= k) return [stops.slice()].filter((g) => g.length);
  const { known = null, svc = 2 } = opt, n = stops.length;
  const angle = (s) => Math.atan2(s.lat - depot.lat, (s.lon - depot.lon) * Math.cos(depot.lat * Math.PI / 180));
  const boucles = [optimise(depot, stops, { known, budgetMs: opt.budgetMs || 1500 }).order, stops.map((_, i) => i).sort((a, b) => angle(stops[a]) - angle(stops[b]))];
  const jambe = (a, b) => legMinutes(roadKm(a, b, known)), poids = stops.map((s) => svc + 0.5 * (s.parcels.length - 1));
  let best = null;
  for (const b of boucles) for (let d = 0; d < 24; d++) {
    const o = Array.from({ length: n }, (_, i) => b[(i + Math.floor((d * n) / 24)) % n]);
    const couper = (max) => {
      const cuts = []; let i = 0;
      while (i < n) {
        let j = i, t = jambe(depot, stops[o[i]]) + poids[o[i]];
        if (t + (end ? jambe(stops[o[i]], end) : 0) > max) return null;
        while (j + 1 < n) { const u = t + jambe(stops[o[j]], stops[o[j + 1]]) + poids[o[j + 1]]; if (u + (end ? jambe(stops[o[j + 1]], end) : 0) > max) break; t = u; j++; }
        cuts.push(o.slice(i, j + 1)); i = j + 1; if (cuts.length > k) return null;
      }
      return cuts;
    };
    let lo = 0, hi = best ? best.max : 1e5, got = couper(hi); if (!got) continue;
    while (hi - lo > 1) { const m = (lo + hi) / 2, c = couper(m); if (c) { got = c; hi = m; } else lo = m; }
    if (!best || hi < best.max - 0.5) best = { max: hi, groupes: got };
  }
  let G = best.groupes.map((g) => g.map((i) => stops[i])); while (G.length < k) { G.sort((a, b) => b.length - a.length); const g = G.shift(), h = g.length >> 1; if (!h) { G.push(g); break; } G.push(g.slice(0, h), g.slice(h)); }
  const calc = (g) => { const seq = optimise(depot, g, { known, end, retour: !!end, budgetMs: 60 }).order.map((i) => g[i]); return { seq, t: dureeTournee(depot, seq, end, { known, svc }) }; };
  let R = G.map(calc);
  // Puis le plus chargé cède ses arrêts proches du secteur d'un autre, tant que la plus longue journée raccourcit.
  for (let tour = 0; tour < 60; tour++) {
    const w = R.reduce((m, r, i) => (r.t > R[m].t ? i : m), 0), essais = [];
    R.forEach((r, j) => { if (j !== w) for (const s of R[w].seq) essais.push([Math.min(...r.seq.map((x) => haversine(s, x))) + (r.t - R[w].t) / 60, s, j]); });
    essais.sort((a, b) => a[0] - b[0]); let bouge = false;
    for (const [, s, j] of essais.slice(0, 12)) {
      const a = calc(R[w].seq.filter((x) => x !== s)), b = calc([...R[j].seq, s]);
      if (Math.max(a.t, b.t) < R[w].t - 0.5) { R[w] = a; R[j] = b; bouge = true; break; }
    }
    if (!bouge) break;
  }
  return R.map((r) => r.seq);
}
if (typeof module !== "undefined") module.exports = { repartir, dureeTournee, lirePosition, devineColonnes, sameTown, courte, streetOnly, sameStreet, nearToFar, haversine, roadKm, optimise, tourKm, neighbourPairs, parseCsv, detectColumns, rowsToParcels, judge, groupStops, pairKey, plain, legMinutes };
