const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const km = (x) => Math.round(x).toLocaleString("fr-FR") + " km";
const hm = (m) => { m = Math.round(m); const h = Math.floor(m / 60); return h ? h + " h " + String(m % 60).padStart(2, "0") : m + " min"; };
const clock = (m) => { m = Math.round(m) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
const API = "https://data.geopf.fr";
const clients = [{ nom: "Colis Privé", code: "CP" }, { nom: "GoFo", code: "GF" }, { nom: "Cainiao", code: "CA" }].map((c, i) => ({ ...c, col: i, parcels: [], files: [] }));
// Noms et couleurs restent d'une ouverture à l'autre, dans ce navigateur. Jamais les colis.
const codeOf = (nom) => { const w = plain(nom).toUpperCase().split(" ").filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)); };
const remember = () => { try { localStorage.setItem("tournee-clients", JSON.stringify(clients.map((c) => [c.nom, c.col]))); } catch {} };
try { const s = JSON.parse(localStorage.getItem("tournee-clients")); if (Array.isArray(s) && s.length && s.length <= 6) { clients.length = 0; s.forEach(([nom, col]) => clients.push({ nom: String(nom), code: codeOf(String(nom)), col: Math.min(6, Math.max(0, col | 0)), parcels: [], files: [] })); } } catch {}
// Chaque couleur a son carré, pour que le message WhatsApp porte la même que l'écran.
const COLORS = [["Bleu", "#2450d6", "🟦"], ["Orange", "#c94a00", "🟧"], ["Vert", "#11783a", "🟩"], ["Violet", "#7a2bbf", "🟪"], ["Rouge", "#c01526", "🟥"], ["Jaune", "#f2c200", "🟨"], ["Marron", "#6b3f1d", "🟫"]];
const paint = () => clients.forEach((c, i) => { document.documentElement.style.setProperty("--c" + i, COLORS[c.col][1]); document.documentElement.style.setProperty("--t" + i, c.col === 5 ? "#17212b" : "#fff"); });
const tint = (i) => `--c:var(--c${i});--t:var(--t${i})`;
const inStop = (s) => clients.map((_, i) => i).filter((i) => s.parcels.some((p) => p.client === i));
const cache = new Map(), known = new Map();
let state = null, tours = [], rang = 0, map = null, layer = null, lines = null, busy = false;

function drawClients() {
  paint();
  $("clients").innerHTML = clients.map((c, i) => `<div class="client drop" style="${tint(i)}" data-i="${i}">
    <div class="top"><span class="badge">${c.code}</span><input class="nom" type="text" value="${esc(c.nom)}" title="Écris ici pour changer le nom" aria-label="Nom du client ${i + 1}" data-nom="${i}"><select data-color="${i}" aria-label="Couleur de ${esc(c.nom)}">${COLORS.map((k, n) => `<option value="${n}"${n === c.col ? " selected" : ""}>${k[2]} ${k[0]}</option>`).join("")}</select></div>
    <div class="row"><button data-file="${i}">Choisir un fichier</button><button data-paste="${i}">Coller</button></div>
    <input type="file" class="hide" accept=".csv,.txt,.tsv,.xlsx" multiple data-input="${i}">
    <div class="info">${c.parcels.length ? `<b>${c.parcels.length} colis</b> ${esc(c.files.join(", "))} <button data-clear="${i}" style="min-height:0;padding:2px 8px;margin-left:6px">Vider</button>` : "Fichier Excel (.xlsx) ou CSV"}${i > 2 && i === clients.length - 1 ? ` <button data-drop="1" style="min-height:0;padding:2px 8px;margin-left:6px">Retirer ce client</button>` : ""}</div></div>`).join("") + (clients.length < 6 ? `<button data-add="1" style="width:100%">Ajouter un client</button>` : "");
}
function say(t, err) { $("msg").textContent = t || ""; $("msg").className = "msg" + (err ? " err" : ""); }
function progress(x) { $("prog").classList.toggle("hide", x === null); if (x !== null) $("prog").firstElementChild.style.width = Math.round(x * 100) + "%"; }

function add(i, rows, name) {
  const det = detectColumns(rows);
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (width > 1 && det.head < 0 && (det.map.cp < 0 || det.map.colis < 0)) return askColumns(i, rows, det, name);
  finishAdd(i, rowsToParcels(rows, det, i), name, det.head >= 0 ? rows[det.head][det.map.adresse] : "");
}
function finishAdd(i, ps, name, via) {
  if (!ps.length) return say(`Aucune adresse trouvée dans ${name}.`, true);
  const c = clients[i], seen = new Set(c.parcels.map((p) => p.ref + "|" + p.query)), fresh = ps.filter((p) => { const k = p.ref + "|" + p.query; if (seen.has(k)) return false; seen.add(k); return true; });
  c.parcels.push(...fresh); if (!c.files.includes(name)) c.files.push(name);
  say(`${fresh.length} colis ajoutés pour ${c.nom}.` + (fresh.length < ps.length ? ` ${ps.length - fresh.length} en double, ignorés.` : "") + (via ? ` Adresse lue dans la colonne « ${via} ».` : ""));
  drawClients();
}
let pending = null;
function askColumns(i, rows, det, name) {
  pending = { i, rows, name };
  const m = det.map, share = (k, re) => rows.filter((r) => re.test(String(r[k] ?? "").trim())).length / rows.length, free = (k) => !Object.values(m).includes(k), cols = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, k) => k);
  const pick = (f, re) => { if (m[f] < 0) m[f] = cols.find((k) => free(k) && share(k, re) > 0.7) ?? -1; };
  pick("cp", /^\d{4,5}$/); if (m.cp >= 0) { const v = [m.cp + 1, m.cp - 1].find((k) => cols.includes(k) && free(k) && share(k, /^[^\d]{2,}$/) > 0.7); if (m.ville < 0 && v !== undefined) m.ville = v; }
  pick("colis", /^(?=.*\d)[A-Z0-9-]{6,}$/i);
  const w = Math.max(...rows.map((r) => r.length)), opts = (sel) => `<option value="-1">Aucune</option>` + Array.from({ length: w }, (_, k) => `<option value="${k}"${k === sel ? " selected" : ""}>Colonne ${k + 1} : ${esc(rows.slice(0, 3).map((r) => r[k]).filter(Boolean).join(" / ").slice(0, 45))}</option>`).join("");
  $("colinfo").textContent = `Je n'ai pas reconnu les titres de ${name}. Choisis où se trouve l'adresse.`;
  $("cols").innerHTML = [["adresse", "Adresse"], ["cp", "Code postal"], ["ville", "Ville"], ["colis", "Numéro de colis"]].map(([k, l]) => `<label class="f">${l}<select data-col="${k}">${opts(det.map[k])}</select></label>`).join("") + `<label class="chk" style="grid-column:1/-1"><input type="checkbox" id="h1"${rows[0].some((c) => /\d/.test(c)) ? "" : " checked"}> La première ligne contient les titres</label>`;
  $("col").showModal();
}
async function readFile(i, f) {
  try { add(i, /\.xlsx$/i.test(f.name) ? await readXlsx(await f.arrayBuffer()) : parseCsv(await decode(f)), f.name); }
  catch (e) { say(`${f.name} : ${e.message}`, true); }
}
async function decode(f) { const b = await f.arrayBuffer(); try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); } }

// 50 adresses par seconde au maximum pour le service public : on reste à 25, et on réessaie si besoin.
let geoSlot = 0;
async function askGeo(url) {
  for (let k = 0; ; k++) {
    const wait = geoSlot - Date.now(); geoSlot = Math.max(geoSlot, Date.now()) + 40; if (wait > 0) await new Promise((z) => setTimeout(z, wait));
    let r = null; try { r = await fetch(url); } catch (e) { if (k >= 4) throw e; }
    if (r?.ok) return r.json();
    if (r && r.status !== 429 && r.status < 500) return { features: [] };
    if (k >= 4) throw new Error("service " + r.status);
    await new Promise((z) => setTimeout(z, 700 * (k + 1)));
  }
}
// Sans code postal (export GoFo) : on trouve d'abord la commune autour du départ, puis on cherche la rue dans cette commune seulement.
const communes = new Map();
function communesDe(ville, pres) {
  const k = plain(ville) + "|" + pres.lat + "|" + pres.lon;
  if (!communes.has(k)) {
    const r = askGeo(`${API}/geocodage/search?limit=8&type=municipality&q=${encodeURIComponent(ville.slice(0, 100))}&lat=${pres.lat}&lon=${pres.lon}`).then((j) => {
      const l = (j.features || []).map((f) => ({ code: f.properties.citycode, nom: f.properties.city || f.properties.name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] })).filter((c) => c.code && haversine(pres, c) < 150 && sameTown(ville, c.nom));
      const exact = l.filter((c) => plain(c.nom) === plain(ville)); return exact.length ? exact : l;
    });
    r.catch(() => communes.delete(k)); communes.set(k, r);
  }
  return communes.get(k);
}
async function geocode(query, cp, ville, pres) {
  const k = plain(query) + "|" + (cp || "") + "|" + plain(ville || ""); if (cache.has(k)) return cache.get(k);
  const ask = async (q, plus, n = 1) => {
    const j = await askGeo(`${API}/geocodage/search?limit=${n}&q=${encodeURIComponent(q.slice(0, 190))}${plus}`);
    return (j.features || []).map((f) => { const p = f.properties; return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], label: `${p.name}, ${p.postcode} ${p.city}`, name: p.name, city: p.city, cp: p.postcode, type: p.type, score: p.score, oldcity: p.oldcity }; });
  };
  const bonne = (h) => h && sameStreet(query, h.name || "", ville);
  const essais = [...new Set([query, courte(query, ville)])];
  let hit = null;
  if (/^\d{5}$/.test(cp || "")) for (const q of essais) { const h = (await ask(q, "&postcode=" + cp))[0]; if (bonne(h)) { hit = h; break; } hit = hit || h || null; }
  else if (ville && pres) {
    const lieux = await communesDe(ville, pres), pris = [];
    for (const c of lieux) for (const q of essais) { const l = await ask(q, "&citycode=" + c.code, 5), h = l.find(bonne); if (h) { pris.push(h); break; } hit = hit || l[0] || null; }
    // Deux communes au nom voisin ont la même rue : on ne choisit pas en silence.
    if (pris.length) hit = pris.length > 1 ? { ...pris[0], doute: true } : pris[0];
  }
  if (!bonne(hit)) { const h = (await ask(query, pres && !cp ? `&lat=${pres.lat}&lon=${pres.lon}` : ""))[0]; if (!hit || (bonne(h) && (!pres || haversine(pres, h) < 150))) hit = h || hit; }
  cache.set(k, hit); return hit;
}
async function pool(items, size, fn, tick) { let n = 0, i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); tick?.(++n / items.length); } })); }
const NET = "Le service d'adresses ne répond pas. Vérifie la connexion internet, et ouvre ce fichier dans Chrome plutôt que dans un aperçu.";

async function run() {
  if (busy) return; const all = clients.flatMap((c) => c.parcels);
  if (!all.length) return say("Ajoute d'abord des colis.", true);
  busy = true; $("go").disabled = true; say("Recherche des adresses…"); progress(0);
  try {
    const d = await geocode($("depot").value.trim(), ($("depot").value.match(/\b\d{5}\b/) || [])[0]);
    if (!d) throw new Error("Adresse de départ introuvable.");
    await pool(all.filter((p) => p.lat === undefined), 6, async (p) => {
      const h = await geocode(streetOnly(p.query), p.cp, p.ville, d); p.status = judge(p, h);
      if (h && (p.cp ? h.cp.slice(0, 2) === p.cp.slice(0, 2) : haversine(d, h) < 150)) Object.assign(p, { lat: h.lat, lon: h.lon, label: h.label }); else p.status = "introuvable";
    }, progress);
    say($("nb").value === "1" ? "Calcul de l'ordre…" : "Je partage les colis entre les chauffeurs…"); await new Promise((r) => setTimeout(r, 30));
    let end = null; if (mode() === "boucle") end = d;
    if (mode() === "choix") { const q = $("fin").value.trim(); if (!q) throw new Error("Écris l'adresse d'arrivée."); end = await geocode(q, (q.match(/\b\d{5}\b/) || [])[0]); if (!end) throw new Error("Adresse d'arrivée introuvable."); }
    const note = calcul(d, all, end); say(`Départ : ${d.label}.` + (mode() === "choix" ? ` Arrivée : ${end.label}.` : "") + note);
  } catch (e) { say(/fetch|network|service/i.test(e.message) ? NET : e.message, true); }
  busy = false; $("go").disabled = false; progress(null);
}
const mode = () => document.querySelector("[name=mode]:checked").value;
const solve = (depot, stops, end, opt) => (end ? optimise(depot, stops, { ...opt, end }) : nearToFar(depot, stops, opt));
// end : point d'arrivée (le départ lui-même pour une boucle), ou null pour « du plus près au plus loin ».
// donne : ordre déjà connu (préparation reprise), sinon on le calcule.
function plan(depot, all, end, { budget = 1200, donne = false } = {}) {
  const opt = { known }, stops = groupStops(all);
  const best = donne ? { order: stops.map((_, i) => i), km: tourKm(depot, stops, end || false, known) } : solve(depot, stops, end, { ...opt, budgetMs: budget });
  // Une boucle se fait dans les deux sens pour la même distance : on commence toujours par le bout le plus proche.
  if (!donne && end && haversine(depot, end) === 0 && best.order.length > 1 && haversine(depot, stops[best.order[0]]) > haversine(depot, stops[best.order.at(-1)])) best.order.reverse();
  const seuls = clients.map((_, i) => all.filter((p) => p.client === i && p.lat !== undefined));
  const apart = seuls.filter((x) => x.length).length < 2 ? [] : seuls.map((ps, i) => { const s = groupStops(ps); return s.length ? { i, n: ps.length, stops: s, ...solve(depot, s, end, { ...opt, budgetMs: Math.min(500, budget) }) } : null; }).filter(Boolean);
  return { depot, all, stops, seq: best.order.map((k) => stops[k]), km: best.km, apart, end, mode: mode(), exact: false, geo: null };
}
// Recalcule la tournée affichée seulement (affinage sur la route).
function compute(depot, all, end) { const pour = state?.pour; state = plan(depot, all, end); if (pour) state.pour = pour; tours[rang] = state; render(); }
const minutes = () => Math.max(0, +$("svc").value || 0);
// Partage entre chauffeurs, puis une tournée par chauffeur.
function calcul(depot, all, end) {
  const stops = groupStops(all), lost = all.filter((p) => p.lat === undefined), choix = $("nb").value, max = Math.max(1, +$("maxh").value || 9) * 60, o = { known, svc: minutes() };
  let groupes = [stops], note = "";
  if (stops.length > 1 && choix !== "1") {
    if (choix === "min") {
      const seul = dureeTournee(depot, optimise(depot, stops, { known, end, retour: !!end, budgetMs: 300 }).order.map((i) => stops[i]), end, o);
      let k = Math.max(1, Math.floor(seul / max));
      for (; ; k++) { groupes = repartir(depot, stops, k, end, o); const long = Math.max(...groupes.map((g) => dureeTournee(depot, g, end, o))); if (long <= max) break; if (k >= 12 || k >= stops.length) { note = ` Même à ${groupes.length} chauffeurs, une journée dépasse ${hm(max)}.`; break; } }
    } else groupes = repartir(depot, stops, Math.min(+choix, stops.length), end, o);
  }
  tours = groupes.map((g) => plan(depot, [...g.flatMap((s) => s.parcels), ...lost], end, { budget: Math.max(300, 1200 / groupes.length) }));
  rang = 0; state = tours[0] || null; if (state) render(); return note;
}
const villes = (t) => { const n = {}; t.seq.forEach((s) => { const v = ((s.found || s.label).match(/\d{5}\s+(.+)$/) || [])[1]; if (v) n[v] = (n[v] || 0) + s.parcels.length; }); return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]).join(", "); };
function drawTabs() {
  const n = tours.length; $("tabs").classList.toggle("hide", n < 2); if (n < 2) return;
  $("tabs").innerHTML = `<h2>${n} tournées, ${km(tours.reduce((s, t) => s + t.km, 0))} en tout</h2><div class="info" style="margin:-4px 0 10px">Durée : route et livraisons, sans la pause ni le chargement. Choisis une tournée pour la voir et l'envoyer.</div><div class="tabs">` + tours.map((t, i) => `<button data-tour="${i}" aria-pressed="${i === rang}"><b>Tournée ${i + 1}</b><span>${t.seq.reduce((s, x) => s + x.parcels.length, 0)} colis, ${hm(timing(t).total)}, ${km(t.km)}</span><small>${esc(villes(t))}</small>${t.pour ? `<small class="ok">Envoyée à ${esc(t.pour)}</small>` : ""}</button>`).join("") + "</div>";
}
function timing(st = state) {
  const svc = Math.max(0, +$("svc").value || 0), [h, m] = ($("start").value || "10:30").split(":").map(Number); let t = h * 60 + m, p = st.depot; const at = [];
  for (const s of st.seq) { t += legMinutes(roadKm(p, s, known)); at.push(t); t += svc + 0.5 * (s.parcels.length - 1); p = s; }
  if (st.end && st.seq.length) t += legMinutes(roadKm(p, st.end, known));
  return { at, end: t, total: t - (h * 60 + m) };
}
function render() {
  $("empty").classList.add("hide"); $("res").classList.remove("hide"); drawTabs();
  const { seq, apart, depot } = state, t = timing(), placed = seq.reduce((s, x) => s + x.parcels.length, 0), sep = apart.reduce((s, a) => s + a.km, 0), shared = seq.filter((s) => new Set(s.parcels.map((p) => p.client)).size > 1).length;
  $("sum").innerHTML = `<div class="stats"><div><div class="big">${seq.length} arrêts</div><div class="lab">pour ${placed} colis</div></div><div><div class="big">${km(state.km)}</div><div class="lab">${state.exact ? "mesurés sur la route" : "environ, à affiner"}</div></div><div><div class="big">${hm(t.total)}</div><div class="lab">fin vers ${clock(t.end)}</div></div></div>` +
    (apart.length > 1 ? `<p class="gain"><b>Séparément, il faudrait ${km(sep)}</b> en ${apart.length} tournées : ${apart.map((a) => `${esc(clients[a.i].nom)} ${km(a.km)}`).join(", ")}. Ensemble : ${km(state.km)}, soit <b>${km(sep - state.km)} de moins</b>.${shared ? ` ${shared} adresse${shared > 1 ? "s reçoivent" : " reçoit"} des colis de plusieurs clients.` : ""}</p>` : "");
  const lost = state.all.filter((p) => p.lat === undefined), check = seq.filter((s) => s.status === "verifier"), nonum = seq.filter((s) => s.status === "numero");
  const fix = (q, ids, c, note) => `<div class="fix"><span class="badge" style="${tint(c)}">${clients[c].code}</span><label><input type="text" value="${esc(q)}" data-fix="${ids}" aria-label="Corriger l'adresse"><span class="tag">${note}</span></label><button data-fixgo="${ids}">Corriger</button></div>`;
  const id = (p) => state.all.indexOf(p);
  $("bad").innerHTML = (lost.length ? `<div class="warn noprint" style="margin-bottom:10px"><h2>${lost.length} colis hors de la tournée</h2>Adresse introuvable. Corrige-la, sinon le chauffeur ne passera pas.${lost.map((p) => fix(p.query, id(p), p.client, "Colis " + esc(p.ref))).join("")}</div>` : "") +
    (check.length ? `<div class="warn noprint" style="margin-bottom:10px"><h2>${check.length} adresse${check.length > 1 ? "s" : ""} à vérifier avant de partir</h2>La rue n'a pas été reconnue. L'arrêt est placé au plus ressemblant, peut-être au mauvais endroit.${check.map((s) => fix(s.label, s.parcels.map(id).join(","), s.parcels[0].client, "Placée à : " + esc(s.found))).join("")}</div>` : "") +
    (nonum.length ? `<details class="card noprint" style="padding:12px 14px"><summary><b>${nonum.length} adresse${nonum.length > 1 ? "s" : ""} sans numéro connu.</b> La rue est bonne, le chauffeur cherchera le numéro sur place.</summary>${nonum.map((s) => fix(s.label, s.parcels.map(id).join(","), s.parcels[0].client, "Placée à : " + esc(s.found))).join("")}</details>` : "");
  $("list").innerHTML = seq.map((s, k) => { const by = clients.map((c, i) => s.parcels.filter((p) => p.client === i)); return `<li><div class="who">${by.map((ps, i) => (ps.length ? `<div style="${tint(i)}"><b>${esc(clients[i].nom)}</b><span>${ps.length} colis</span></div>` : "")).join("")}</div><div class="num">${k + 1}<small>${clock(t.at[k])}</small></div><div class="adrbox"><a class="adr" target="_blank" rel="noopener" href="${nav(s)}">${esc(s.label)}</a><div class="refs">${esc(s.parcels.map((p) => p.ref).join(" · "))}${s.status === "verifier" ? ' <b class="tag">adresse à vérifier</b>' : s.status === "numero" ? " · numéro à chercher sur place" : ""}</div></div><a class="gps" target="_blank" rel="noopener" href="${nav(s)}">Waze</a></li>`; }).join("");
  $("fini").innerHTML = state.end ? `<b>${clock(t.end)}</b> ${state.mode === "boucle" ? "Retour au départ" : "Arrivée"} : <a class="adr" style="display:inline" target="_blank" rel="noopener" href="${nav({ ...state.end, status: "ok" })}">${esc(state.end.label)}</a>` : "La tournée finit au dernier arrêt, le plus loin du départ.";
  $("legend").innerHTML = clients.map((c, i) => (c.parcels.length ? `<span class="badge" style="${tint(i)}">${esc(c.nom)}</span>` : "")).join("") + (seq.some((s) => inStop(s).length > 1) ? "<span>Pastille à deux couleurs : deux applications à ouvrir.</span>" : "");
  $("road").textContent = state.exact ? "Route mesurée" : "Affiner sur la vraie route"; $("road").disabled = state.exact;
  drawMap();
}
// Lien officiel Waze : ouvre l'application et lance le guidage. Adresse douteuse : Waze la cherche, le chauffeur choisit.
const nav = (s) => (s.status === "ok" ? `https://waze.com/ul?ll=${s.lat.toFixed(6)}%2C${s.lon.toFixed(6)}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(s.label)}`);
function drawMap() {
  if (!map) { map = L.map("map", { scrollWheelZoom: false }); L.tileLayer(`${API}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`, { maxZoom: 18, attribution: "© IGN" }).addTo(map); layer = L.layerGroup().addTo(map); }
  layer.clearLayers(); const { depot, seq, geo, end } = state, ll = (p) => [p.lat, p.lon];
  const path = geo || [depot, ...seq, ...(end ? [end] : [])].map(ll);
  L.polyline(path, { color: "#17212b", weight: 3, opacity: 0.7, dashArray: geo ? null : "2 6" }).addTo(layer);
  const icon = (h, c) => L.divIcon({ className: "", iconSize: [26, 26], html: `<div class="pin ${c}" ${h.s}>${h.t}</div>` });
  L.marker(ll(depot), { icon: icon({ t: "D", s: "" }, "depot"), title: "Départ", zIndexOffset: 999 }).addTo(layer).bindPopup("Départ : " + esc(depot.label));
  seq.forEach((s, k) => { const cs = inStop(s), w = 360 / cs.length; L.marker(ll(s), { icon: icon({ t: k + 1, s: `style="${tint(cs[0])}${cs.length > 1 ? `;background:conic-gradient(${cs.map((c, j) => `var(--c${c}) ${j * w}deg ${(j + 1) * w}deg`).join(",")})` : ""}"` }, ""), title: `${k + 1}. ${s.label}` }).addTo(layer).bindPopup(`<b>${k + 1}. ${esc(s.label)}</b><br>${cs.map((c) => esc(clients[c].nom)).join(", ")}<br><a target="_blank" rel="noopener" href="${nav(s)}">Ouvrir dans Waze</a>`); });
  if (state.mode === "choix") L.marker(ll(end), { icon: icon({ t: "A", s: "" }, "depot"), title: "Arrivée", zIndexOffset: 998 }).addTo(layer).bindPopup("Arrivée : " + esc(end.label));
  map.invalidateSize(); map.fitBounds(L.latLngBounds([depot, ...seq, ...(end ? [end] : [])].map(ll)), { padding: [30, 30] });
}
// Vraie route : 5 demandes par seconde au maximum, c'est la limite du service public.
let slot = 0;
async function route(a, b, geom) {
  const wait = Math.max(0, slot - Date.now()); slot = Math.max(slot, Date.now()) + 215; if (wait) await new Promise((r) => setTimeout(r, wait));
  for (let k = 0; ; k++) {
    const r = await fetch(`${API}/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=fastest&start=${a.lon},${a.lat}&end=${b.lon},${b.lat}&getSteps=false&distanceUnit=kilometer&geometryFormat=geojson`);
    if (r.ok) { const j = await r.json(); return { km: j.distance, line: geom ? j.geometry.coordinates.map(([x, y]) => [y, x]) : null }; }
    if (r.status === 429 && k < 4) { await new Promise((z) => setTimeout(z, 1200 * (k + 1))); continue; }
    if (r.status >= 400 && r.status < 500 && r.status !== 429) return null; throw new Error("service " + r.status);
  }
}
async function refine() {
  if (busy || !state) return; busy = true; $("road").disabled = $("go").disabled = true; progress(0);
  try {
    const pts = [state.depot, ...state.stops, ...(state.end && state.end !== state.depot ? [state.end] : [])]; let miss = 0, full = false;
    const near = neighbourPairs(pts, 8, known); say(`Mesure des vraies distances, environ ${Math.ceil(near.length / 4.5)} secondes…`);
    await pool(near, 4, async ([k, [a, b]]) => { const r = await route(a, b, false); if (r) known.set(k, r.km); }, (x) => progress(x * 0.7));
    // On recalcule, puis on mesure les étapes réellement empruntées tant qu'il en manque.
    for (let turn = 0; turn < 10 && !full; turn++) {
      compute(state.depot, state.all, state.end);
      const legs = [], see = (seq) => { const p = [state.depot, ...seq, ...(state.end ? [state.end] : [])]; for (let i = 1; i < p.length; i++) { const k = pairKey(p[i - 1], p[i]); if (haversine(p[i - 1], p[i]) > 0 && !known.has(k)) legs.push([k, p[i - 1], p[i]]); } };
      see(state.seq); state.apart.forEach((a) => see(a.order.map((i) => a.stops[i])));
      const uniq = [...new Map(legs.map((l) => [l[0], l])).values()]; if (!uniq.length) { full = true; break; } say(`Je vérifie les étapes retenues (passage ${turn + 1})…`);
      await pool(uniq, 4, async ([k, a, b]) => { const r = await route(a, b, false); if (r) known.set(k, r.km); else { miss++; known.set(k, haversine(a, b) * ROAD_FACTOR); } });
    }
    progress(0.8); const p = [state.depot, ...state.seq, ...(state.end ? [state.end] : [])], parts = new Array(p.length - 1);
    await pool(Array.from(parts, (_, i) => i), 4, async (i) => { const r = haversine(p[i], p[i + 1]) > 0 ? await route(p[i], p[i + 1], true) : null; parts[i] = r?.line || [[p[i].lat, p[i].lon], [p[i + 1].lat, p[i + 1].lon]]; }, (x) => progress(0.8 + x * 0.2));
    state.geo = parts.flat(); state.exact = true; render(); say(!full ? "Quelques trajets restent estimés." : miss ? `${miss} trajet(s) estimé(s), la route n'a pas été trouvée.` : "");
  } catch (e) { say(/fetch|network|service/i.test(e.message) ? NET + " Le calcul estimé reste affiché." : e.message, true); }
  busy = false; $("go").disabled = false; $("road").disabled = !!state.exact; progress(null);
}
function whatsapp() {
  const t = timing(); return `Tournée du ${new Date().toLocaleDateString("fr-FR")} : ${state.seq.length} arrêts, ${km(state.km)}\n\n` + state.seq.map((s, k) => `${inStop(s).map((i) => `${COLORS[clients[i].col][2]} *${clients[i].nom.toUpperCase()}* (${s.parcels.filter((p) => p.client === i).length} colis)`).join("\n")}\n${k + 1}. ${s.label}${s.status === "verifier" ? " ⚠️ adresse à vérifier" : ""}\n${nav(s)}`).join("\n\n") + (state.end ? `\n\n🏁 ${state.mode === "boucle" ? "Retour" : "Arrivée"} : ${state.end.label}\n${nav({ ...state.end, status: "ok" })}` : "");
}
function save(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function toCsv() {
  const t = timing(), q = (x) => { x = String(x); if (/^[=+\-@]/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; };
  return "\ufeff" + [["Ordre", "Heure", "Client", "Colis", "Adresse", "À vérifier"], ...state.seq.flatMap((s, k) => s.parcels.map((p) => [k + 1, clock(t.at[k]), clients[p.client].nom, p.ref, s.label, s.status === "verifier" ? "oui" : ""]))].map((r) => r.map(q).join(";")).join("\r\n");
}
function demo() {
  clients.forEach((c, i) => { c.parcels = DEMO.parcels.filter((p) => p[0] === i).map(([client, ref, at]) => { const a = DEMO.adr[at]; return { client, ref, query: `${a[0]}, ${a[1]} ${a[2]}`, cp: a[1], lat: a[3], lon: a[4], label: `${a[0]}, ${a[1]} ${a[2]}`, status: "ok" }; }); c.files = ["exemple"]; });
  DEMO.road.forEach(([a, b, d]) => { const P = (i) => (i < 0 ? { lat: DEMO.depot[0], lon: DEMO.depot[1] } : { lat: DEMO.adr[i][3], lon: DEMO.adr[i][4] }); known.set(pairKey(P(a), P(b)), d); });
  drawClients(); const D = { lat: DEMO.depot[0], lon: DEMO.depot[1], label: "6 Chemin de la Godelle, 88390 Uxegney" };
  cache.set(plain(HOME) + "|88390", D); $("depot").value = HOME; if (mode() === "choix") { document.querySelector("[value=boucle]").checked = true; showMode(); }
  calcul(D, clients.flatMap((c) => c.parcels), mode() === "boucle" ? D : null); say("Colis inventés, dans de vraies rues du secteur.");
}
document.addEventListener("click", (e) => {
  const d = e.target.dataset || {};
  if (d.file) document.querySelector(`[data-input="${d.file}"]`).click();
  if (d.paste) { $("dt").textContent = "Coller les colis : " + clients[d.paste].nom; $("dlg").dataset.i = d.paste; $("ta").value = ""; $("dlg").showModal(); }
  if (d.add) { const n = clients.length; clients.push({ nom: "Client " + (n + 1), code: "C" + (n + 1), col: COLORS.findIndex((_, k) => !clients.some((c) => c.col === k)), parcels: [], files: [] }); remember(); drawClients(); const f = document.querySelector(`[data-nom="${n}"]`); f.focus(); f.select(); }
  if (d.drop) { const c = clients.pop(); remember(); drawClients(); const left = clients.flatMap((x) => x.parcels); if (state && c.parcels.length) { if (left.length) calcul(state.depot, left, state.end); else { state = null; tours = []; $("res").classList.add("hide"); $("empty").classList.remove("hide"); } } say(`${c.nom} retiré.`); }
  const o = e.target.closest?.("[data-tour]"); if (o && !busy) { rang = +o.dataset.tour; state = tours[rang]; render(); }
  if (d.clear) { clients[d.clear].parcels = []; clients[d.clear].files = []; drawClients(); }
  if (d.fixgo) { const v = document.querySelector(`[data-fix="${d.fixgo}"]`).value.trim(); d.fixgo.split(",").forEach((k) => { const p = state.all[k]; p.query = v; p.ville = ""; p.cp = (v.match(/\b\d{5}\b/g) || [p.cp]).pop(); delete p.lat; delete p.lon; }); run(); }
});
document.addEventListener("change", (e) => {
  const d = e.target.dataset || {};
  if (d.input) { [...e.target.files].forEach((f) => readFile(+d.input, f)); }
  if (d.color) { const n = +e.target.value, o = clients.findIndex((c) => c.col === n); if (o >= 0) clients[o].col = clients[d.color].col; clients[d.color].col = n; remember(); drawClients(); if (state) render(); }
  if (d.nom) { const c = clients[d.nom]; c.nom = e.target.value.trim() || c.nom; c.code = codeOf(c.nom); e.target.value = c.nom; e.target.previousElementSibling.textContent = c.code; remember(); say(`Nom enregistré : ${c.nom}.`); if (state) render(); }
  if (e.target.id === "nb") $("maxbox").classList.toggle("hide", $("nb").value !== "min");
  if (state && e.target.id === "start") render();
  if (state && !busy && ["svc", "nb", "maxh"].includes(e.target.id)) { if (e.target.id === "svc" && $("nb").value === "1") render(); else { say("Je partage les colis entre les chauffeurs…"); setTimeout(() => say(calcul(state.depot, clients.flatMap((c) => c.parcels), state.end).trim()), 40); } }
  if (e.target.name === "mode") { showMode(); keep(); if (mode() === "choix" && !$("fin").value.trim()) { $("fin").focus(); say("Écris l'adresse d'arrivée, puis calcule."); } else if (state) run(); }
  if (["depot", "fin"].includes(e.target.id)) { keep(); if (state) say("Adresse changée : clique sur « Calculer la tournée »."); }
});
["dragover", "dragleave", "drop"].forEach((n) => document.addEventListener(n, (e) => { e.preventDefault(); const z = e.target.closest?.(".drop"); document.querySelectorAll(".drop.on").forEach((x) => x.classList.remove("on")); if (!z) return; if (n === "dragover") z.classList.add("on"); if (n === "drop") [...e.dataTransfer.files].forEach((f) => readFile(+z.dataset.i, f)); }));
$("dn").onclick = () => $("dlg").close(); $("cn").onclick = () => $("col").close();
$("dy").onclick = () => { const i = +$("dlg").dataset.i, t = $("ta").value; $("dlg").close(); if (t.trim()) add(i, parseCsv(t), "collé"); };
$("cy").onclick = () => { const m = {}; document.querySelectorAll("[data-col]").forEach((s) => (m[s.dataset.col] = +s.value)); const h = $("h1").checked ? 0 : -1; $("col").close(); finishAdd(pending.i, rowsToParcels(pending.rows, { head: h, map: m }, pending.i), pending.name); };
$("go").onclick = run; $("road").onclick = refine; $("demo").onclick = demo; $("pr").onclick = () => print();
$("csv").onclick = () => save("tournee-commune.csv", toCsv(), "text/csv;charset=utf-8");
$("wa").onclick = async () => { const t = whatsapp(); try { await navigator.clipboard.writeText(t); say("Copié. Colle-le dans WhatsApp."); } catch { save("tournee-commune.txt", t, "text/plain"); say("Copie impossible ici, le texte a été téléchargé."); } };
// ---------- Scan : le numéro du colis donne son rang dans la tournée ----------
const bare = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const numbered = (p) => p.ref && !/^ligne \d+$/.test(p.ref);
function findParcels(code) {
  const c = bare(code), ps = state.all.filter(numbered); if (c.length < 3) return [];
  const same = ps.filter((p) => bare(p.ref) === c); if (same.length) return same;
  // L'étiquette contient parfois plus que le numéro. On n'accepte que si un seul numéro correspond.
  const near = ps.filter((p) => { const r = bare(p.ref); return Math.min(r.length, c.length) >= 8 && (c.includes(r) || r.includes(c)); });
  return new Set(near.map((p) => bare(p.ref))).size === 1 ? near : [];
}
let stream = null, last = ["", 0], audio = null;
function beep(ok) { try { navigator.vibrate?.(ok ? 80 : [80, 60, 80]); audio ||= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = ok ? 1050 : 240; g.gain.value = 0.12; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.1 : 0.3)); } catch {} }
function scanned(code) {
  const now = Date.now(); if (code === last[0] && now - last[1] < 2500) { last[1] = now; return; } last = [code, now];
  const hit = findParcels(code), box = $("scr");
  if (!hit.length) { box.removeAttribute("style"); box.innerHTML = `<div class="w">Ce colis n'est pas dans la tournée</div><div>Numéro lu : ${esc(code.slice(0, 60))}</div>`; beep(false); return; }
  const p = hit[0], k = state.seq.findIndex((s) => s.parcels.includes(p)); box.setAttribute("style", tint(p.client));
  if (k < 0) { box.innerHTML = `<div class="w">${esc(clients[p.client].nom)} : adresse introuvable</div><div>${esc(p.query)}</div>`; beep(false); return; }
  hit.forEach((x) => (x.loaded = true)); const s = state.seq[k];
  box.innerHTML = `<div class="n">${k + 1}</div><div class="w">${esc(clients[p.client].nom)}</div><div>${esc(s.label)}</div><div>${esc(p.ref)}${s.parcels.length > 1 ? `, ${s.parcels.length} colis à cette adresse` : ""}</div>`; beep(true); tally();
}
function tally() {
  const ps = state.seq.flatMap((s, k) => s.parcels.map((p) => ({ p, k }))), left = ps.filter((x) => !x.p.loaded);
  $("scn").innerHTML = !ps.some((x) => numbered(x.p)) ? "Tes listes n'ont pas de numéro de colis, le scan ne peut donc rien retrouver." : `<b>${ps.length - left.length} colis scannés sur ${ps.length}.</b>` + (left.length && left.length <= 15 ? ` Il manque : ${left.map((x) => `n° ${x.k + 1} (${esc(x.p.ref)})`).join(", ")}.` : "");
}
const F = ZXing.BarcodeFormat, HINTS = new Map([[ZXing.DecodeHintType.TRY_HARDER, true], [ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.CODE_128, F.CODE_39, F.ITF, F.EAN_13, F.QR_CODE, F.DATA_MATRIX, F.PDF_417]]]);
const native = (async () => { try { const f = await BarcodeDetector.getSupportedFormats(); return f.includes("code_128") ? new BarcodeDetector({ formats: f }) : null; } catch { return null; } })();
const canvas = document.createElement("canvas"), zx = new ZXing.MultiFormatReader(); zx.setHints(HINTS);
// Lit la partie visible de l'image, bien nette, trois à cinq fois par seconde.
async function watch(st) {
  const v = $("vid"), det = await native;
  while (stream === st) {
    if (v.videoWidth) {
      const W = v.videoWidth, H = v.videoHeight, r = v.clientWidth / Math.max(1, v.clientHeight), w = Math.min(W, H * r), h = Math.min(H, W / r);
      canvas.width = w; canvas.height = h; const g = canvas.getContext("2d", { willReadFrequently: true }); g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h, 0, 0, w, h);
      let t = ""; try { if (det) { const all = (await det.detect(canvas)).map((d) => d.rawValue); t = all.find((c) => findParcels(c).length) || all[0] || ""; } else t = zx.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(canvas)))).getText(); } catch {}
      if (t && stream === st) scanned(t);
    }
    await new Promise((z) => setTimeout(z, 150));
  }
}
async function openScan() {
  if (!state) return; $("scr").removeAttribute("style"); $("scr").innerHTML = `<div class="w">Vise le code-barres du colis</div><div>Son numéro dans la tournée s'affiche ici.</div>`; last = ["", 0]; tally(); $("sc").showModal();
  const no = (t) => { $("scv").classList.add("hide"); $("scr").innerHTML = `<div class="w">${t}</div><div>Prends le code-barres en photo, ou tape le numéro.</div>`; };
  $("scv").classList.remove("hide"); if (!navigator.mediaDevices?.getUserMedia) return no("La caméra en direct n'est pas disponible ici");
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (!$("sc").open) return st.getTracks().forEach((t) => t.stop());
    stream = st; $("vid").srcObject = st; await $("vid").play(); watch(st);
  }
  catch (e) { no(e.name === "NotAllowedError" ? "La caméra n'est pas autorisée" : "Caméra introuvable"); }
}
$("scan").onclick = openScan; $("scx").onclick = () => $("sc").close(); $("sc").addEventListener("close", () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; $("vid").srcObject = null; });
$("scf").onsubmit = (e) => { e.preventDefault(); const v = $("sct").value.trim(); if (v) { last = ["", 0]; scanned(v); } $("sct").value = ""; $("sct").focus(); };
$("scp").onclick = () => $("sci").click();
$("sci").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; const u = URL.createObjectURL(f); try { last = ["", 0]; scanned((await new ZXing.BrowserMultiFormatReader(HINTS).decodeFromImageUrl(u)).getText()); } catch { $("scr").removeAttribute("style"); $("scr").innerHTML = `<div class="w">Code-barres illisible</div><div>Rapproche-toi et reprends la photo.</div>`; beep(false); } URL.revokeObjectURL(u); };
// ---------- Dans PGM (?pgm=1) : la tournée part vers la page, qui choisit le chauffeur et le jour ----------
function pourPgm() {
  const t = timing(), P = (p) => ({ label: p.label, lat: p.lat, lon: p.lon });
  return { mode: state.mode, km: state.km, fin: t.end, depot: P(state.depot), arrivee: state.end ? P(state.end) : null,
    clients: clients.map((c) => ({ nom: c.nom, col: COLORS[c.col][1], txt: c.col === 5 ? "#17212b" : "#ffffff" })),
    stops: state.seq.map((s, k) => ({ a: s.label, lat: s.lat, lon: s.lon, s: s.status, t: t.at[k], p: s.parcels.map((p) => [p.client, p.ref]) })) };
}
if (new URLSearchParams(location.search).has("pgm") && window.parent !== window) {
  document.body.classList.add("pgm"); $("send").classList.remove("hide");
  $("send").onclick = () => state && window.parent.postMessage({ type: "tournee-commune", tournee: pourPgm(), rang: rang + 1, total: tours.length, hors: state.all.filter((p) => p.lat === undefined).length, aVerifier: state.seq.filter((s) => s.status === "verifier").length }, location.origin);
  $("garder").classList.remove("hide"); $("garder").onclick = () => state && window.parent.postMessage({ type: "tournee-preparation", preparation: preparation() }, location.origin);
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    if (e.data?.type === "tournee-reprendre") { try { reprendre(e.data.preparation); } catch { say("Cette préparation n'a pas pu être relue.", true); } }
    if (e.data?.type === "tournee-envoyee" && tours[e.data.rang - 1]) { tours[e.data.rang - 1].pour = String(e.data.chauffeur); if (tours.length > 1) drawTabs(); }
  });
}
// Préparation gardée dans PGM : les colis déjà placés et leur partage, pour la rouvrir sur un autre appareil.
function preparation() {
  const L = (p) => [p.client, p.ref, p.query, p.ville || "", p.cp || "", p.lat ?? null, p.lon ?? null, p.label || "", p.status || ""], P = (p) => ({ label: p.label, lat: p.lat, lon: p.lon });
  return { mode: state.mode, depot: P(state.depot), arrivee: state.mode === "choix" ? P(state.end) : null, depart: $("start").value, svc: minutes(), nb: $("nb").value, maxh: +$("maxh").value || 9,
    clients: clients.map((c) => ({ nom: c.nom, col: c.col })), tours: tours.map((t) => t.seq.flatMap((s) => s.parcels.map(L))), hors: state.all.filter((p) => p.lat === undefined).map(L) };
}
function reprendre(x) {
  if (busy) return;
  clients.length = 0; x.clients.forEach((c) => clients.push({ nom: c.nom, code: codeOf(c.nom), col: c.col, parcels: [], files: [] })); remember();
  const O = ([client, ref, query, ville, cp, lat, lon, label, status]) => { const p = { client, ref, query, ville, cp, status }; if (lat !== null) Object.assign(p, { lat, lon, label }); const c = clients[client]; c.parcels.push(p); c.files = ["préparation enregistrée"]; return p; };
  document.querySelector(`[name=mode][value="${x.mode}"]`).checked = true; $("depot").value = x.depot.label; if (x.arrivee) $("fin").value = x.arrivee.label; showMode();
  $("start").value = x.depart; $("svc").value = x.svc; $("nb").value = x.nb; $("maxh").value = x.maxh; $("maxbox").classList.toggle("hide", x.nb !== "min");
  const end = x.mode === "boucle" ? x.depot : x.arrivee, hors = x.hors.map(O);
  tours = x.tours.map((t) => plan(x.depot, [...t.map(O), ...hors], end, { donne: true, budget: 200 })); rang = 0; state = tours[0]; drawClients(); render(); say("Préparation rouverte."); $("res").scrollIntoView({ block: "start" });
}
const HOME = $("depot").value;
const showMode = () => { $("finbox").classList.toggle("hide", mode() !== "choix"); };
const keep = () => { try { localStorage.setItem("tournee-trajet", JSON.stringify([mode(), $("depot").value, $("fin").value])); } catch {} };
try { const s = JSON.parse(localStorage.getItem("tournee-trajet")); if (s) { const m = document.querySelector(`[name=mode][value="${s[0]}"]`); if (m) m.checked = true; $("depot").value = s[1] || HOME; $("fin").value = s[2] || ""; } } catch {}
showMode(); drawClients();
