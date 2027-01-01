/**
 * Tournee commune : moteur de calcul, lecture des adresses, controle de ce que
 * le navigateur envoie, et recherche d'un colis par son code-barres.
 * Lancer : npx tsx tests/tournee-commune.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { heure, jourParis, jourPropose, lienAppli, lienWaze, lirePreparation, lireTournee, titrePreparation, relireTournee, resumeAvancement, trouverArret } from "../src/lib/tournee-commune";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M: any = createRequire(path.join(process.cwd(), "package.json"))("./scripts/outil-tournee/core.js");
let ok = 0;
const rates: string[] = [];
const check = (nom: string, c: boolean, d = "") => { if (c) ok++; else rates.push(nom + (d ? " — " + d : "")); console.log(`${c ? "✅" : "❌"} ${nom}${c || !d ? "" : " — " + d}`); };
const leve = (f: () => unknown) => { try { f(); return false; } catch { return true; } };

// --- Bouton vers l'appli du client ---
const IP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", AN = "Mozilla/5.0 (Linux; Android 14)", PC = "Mozilla/5.0 (Windows NT 10.0)";
const RET = "https://www.pgm.supply/driver/tournee?id=1&appli=absente";
check("Appli : iPhone, fiche App Store de chaque client", lienAppli("Cainiao", IP, RET)?.href.endsWith("id6701999059") === true && lienAppli("GOFO", IP, RET)?.href.endsWith("id6451254755") === true);
check("Appli : Android GoFo, repli Play Store", /package=com\.cps\.courier\.android;.*play\.google\.com/.test(lienAppli("GoFo", AN, RET)?.href ?? ""));
check("Appli : Android Cainiao, repli sur PGM", (lienAppli("CAINIAO", AN, RET)?.href ?? "").includes(encodeURIComponent(RET)));
check("Appli : rien sur ordinateur ni pour un autre client", lienAppli("GoFo", PC, RET) === null && lienAppli("Colis Privé", IP, RET) === null);

// --- Moteur : compare a la solution exacte sur de petits cas ---
let g = 11;
const r = () => (g = (g * 16807) % 2147483647) / 2147483647;
const P = () => ({ lat: 48 + r() * 0.3, lon: 6.2 + r() * 0.4 });
type Pt = { lat: number; lon: number };
const perm = (a: Pt[]): Pt[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
let pires = 0;
for (let k = 0; k < 36; k++) {
  const n = 1 + (k % 6), s = Array.from({ length: n }, P), d = P(), e = k % 4 ? P() : d;
  const a = M.optimise(d, s, { end: e, budgetMs: 40 });
  if (a.km > Math.min(...perm(s).map((p) => M.tourKm(d, p, e))) + 1e-6 || new Set(a.order).size !== n) pires++;
  const f = M.nearToFar(d, s, { budgetMs: 40 }), loin = s.reduce((x, y) => (M.haversine(d, y) > M.haversine(d, x) ? y : x));
  if (s[f.order.at(-1)] !== loin || new Set(f.order).size !== n) pires++;
}
check("ordre de passage optimal et complet sur 72 petits cas", pires === 0, String(pires));

// --- Adresses telles que les clients les ecrivent ---
for (const [q, cp, name, c, city, type, attendu] of [
  ["12 RUE DE NANCY APT 4 88000 EPINAL", "88000", "12 Rue de Nancy", "88000", "Épinal", "housenumber", "ok"],
  ["7 Rue de la Garre 88220 Xertigny", "88220", "Rue de la Gare", "88220", "Xertigny", "street", "numero"],
  ["rue qui nexiste pas 88000 Épinal", "88000", "Rue de Nancy", "88000", "Épinal", "street", "verifier"],
  ["72 Chem Des Fayes,88600 Laval-Sur-Vologne,FRA", "88600", "72 Chemin des Fayes", "88600", "Laval-sur-Vologne", "housenumber", "ok"],
  ["5 rue de Metz 54000 Nancy", "54000", "5 Rue de Nancy", "54000", "Nancy", "housenumber", "verifier"],
]) check(`adresse « ${q} » : ${attendu}`, M.judge({ query: q, cp }, { name, cp: c, city, type }) === attendu);
check("le mot « Porte » dans une rue est garde", M.streetOnly("4 porte de Bourgogne 88000 X") === "4 porte de Bourgogne 88000 X");

// --- Controle de ce qui arrive du navigateur ---
const bon = {
  mode: "boucle", km: 12.34, fin: 700, depot: { label: "Dépôt", lat: 48.2, lon: 6.4 }, arrivee: null,
  clients: [{ nom: "GoFo", col: "#c94a00", txt: "#ffffff" }, { nom: "Cainiao", col: "#11783a", txt: "#ffffff" }],
  stops: [
    { a: "1 rue A", lat: 48.1, lon: 6.4, s: "ok", t: 635.4, p: [[0, "GFFR26344105564666"], [1, "CN1"]], nom: "Mme SECRET", tel: "0611" },
    { a: "2 rue B", lat: 48.2, lon: 6.5, s: "verifier", t: 650, p: [[1, "CNFR7000100317"]] },
  ],
};
const t = lireTournee(bon);
check("tournee valide acceptee", t.stops.length === 2 && t.stops[0].t === 635 && t.km === 12.34);
check("nom et telephone d'un destinataire jamais conserves", !JSON.stringify(t).includes("SECRET") && !JSON.stringify(t).includes("0611"));
const avec = (o: object) => () => lireTournee({ ...bon, ...o });
check("tournee vide refusee", leve(avec({ stops: [] })));
check("client inconnu refuse", leve(avec({ stops: [{ ...bon.stops[0], p: [[7, "X"]] }] })));
check("coordonnees absentes refusees", leve(avec({ stops: [{ ...bon.stops[0], lat: undefined }] })));
check("plus de 1000 arrets refuse", leve(avec({ stops: Array(1001).fill(bon.stops[0]) })));
check("couleur piegee remplacee", lireTournee({ ...bon, clients: [{ nom: "A", col: "red;background:url(x)", txt: "#fff" }, bon.clients[1]] }).clients[0].col === "#334155");
check("ligne abimee : null, pas d'erreur", relireTournee({ stops: "?" }) === null && relireTournee(null) === null);

// --- Preparation gardee dans PGM ---
const prep = { mode: "boucle", depot: bon.depot, depart: "10:30", svc: 2, nb: "min", maxh: 9, clients: [{ nom: "GoFo", col: 1 }, { nom: "Cainiao", col: 2 }],
  tours: [[[1, "D1", "1 rue A", "X", "88000", 48.1, 6.4, "1 Rue A, 88000 X", "ok", "Mme SECRET"]], [[1, "D2", "2 rue B", "", "88000", 48.2, 6.5, "2 Rue B", "pirate"]]], hors: [[1, "D3", "?", "", "", null, null, "", "introuvable"]] };
const pr = lirePreparation(prep);
check("preparation relue, sans champ inconnu", pr.tours.length === 2 && pr.tours[1][0][8] === "verifier" && !JSON.stringify(pr).includes("SECRET") && JSON.stringify(lirePreparation(pr)) === JSON.stringify(pr));
check("titre de preparation", titrePreparation(pr) === "Cainiao : 3 colis, 2 tournées");
check("preparation vide, client inconnu ou colis non place : refus", leve(() => lirePreparation({ ...prep, tours: [] })) && leve(() => lirePreparation({ ...prep, tours: [[[9, "D1"]]] })) && leve(() => lirePreparation({ ...prep, tours: [prep.hors] })));

// --- Partage entre chauffeurs ---
const D0 = { lat: 48.2, lon: 6.4 };
const arrets = Array.from({ length: 90 }, (_, i) => ({ lat: 48.2 + Math.sin(i * 2.4) * (0.05 + (i % 9) * 0.03), lon: 6.4 + Math.cos(i * 2.4) * (0.05 + (i % 9) * 0.04), parcels: [{ ref: String(i) }] }));
for (const k of [2, 3, 5]) {
  const g = M.repartir(D0, arrets, k, D0, { svc: 2, budgetMs: 200 });
  const durees = g.map((x: unknown[]) => M.dureeTournee(D0, x, D0, { svc: 2 }));
  check(`${k} chauffeurs : aucun colis perdu ni en double, journees equilibrees`, g.length === k && new Set(g.flat()).size === 90 && g.flat().length === 90 && Math.max(...durees) < Math.min(...durees) * 1.4);
}

// --- Fichiers des clients ---
const cai = [['Numéro de commande commerciale', 'Numéro logistique', 'Numéro réel du colis', 'Receiver"s City', 'Receiver"s Zip Code', 'Receiver"s Detail Address', 'Étiquette de code postal invalide', 'Modified City', 'Modified Zip Code', 'Modified Detail Address', "Shipper's Zip Code"],
  ["DOFR1HD", "LP1", "", "EPINAL", "88000.0", "1 rue A", "false", "", "", "", ""], ["DOFR2HD", "LP2", "", "Vosges", "88200.0", "2 rue fausse", "false", "Éloyes", "88510.0", "2 rue B", ""]];
const pc = M.rowsToParcels(cai, M.detectColumns(cai), 0);
check("fichier Cainiao : bonnes colonnes, adresse corrigee prioritaire", pc[0].cp === "88000" && pc[0].ref === "DOFR1HD" && pc[1].cp === "88510" && pc[1].query === "2 rue B 88510 Éloyes");
const cpv = Array.from({ length: 12 }, (_, i) => [`Q9${1000000000 + i}`, "", "", `${i + 1} RUE DE LA GARE`, "", i % 2 ? "EPINAL" : "GERARDMER", i % 2 ? "88000" : "88400", "", ""]);
const pv = M.rowsToParcels(cpv, M.detectColumns(cpv), 0);
check("fichier Colis Prive sans titres : colonnes devinees", pv.length === 12 && pv[0].cp === "88400" && pv[0].ville === "GERARDMER" && pv[0].ref === "Q91000000000");

// --- Avancement ---
const e = relireTournee({ ...t, date: "2026-12-30", done: { "0": { s: "livre", at: "2026-12-30T10:00:00Z" }, "1": { s: "pirate" }, x: { s: "livre" } } })!;
const s = resumeAvancement(e);
check("avancement : seuls les pointages valides comptent", s.livres === 1 && s.restants === 1 && s.pct === 50);

// --- Scan ---
check("scan du numero exact", trouverArret(t.stops, "GFFR26344105564666")?.arret === 0);
check("scan d'une etiquette qui contient plus que le numero", trouverArret(t.stops, '{"wb":"CNFR7000100317"}')?.arret === 1);
check("scan d'un colis absent", trouverArret(t.stops, "GFFR99999999999999") === null && trouverArret(t.stops, "GF") === null);

// --- Dates et liens ---
check("23 h 30 UTC : deja demain a Paris", jourParis(new Date("2026-12-29T23:30:00Z")) === "2026-12-30");
check("changement d'annee", jourParis(new Date("2026-12-31T12:00:00Z"), 1) === "2027-01-01");
check("le soir on propose le lendemain, le matin le jour meme", jourPropose(new Date("2026-07-01T16:00:00Z")) === "2026-07-02" && jourPropose(new Date("2026-07-01T05:00:00Z")) === "2026-07-01");
check("heure lisible", heure(635) === "10:35" && heure(1445) === "00:05");
check("Waze guide seulement si l'adresse est sure", lienWaze({ lat: 48.1, lon: 6.4, label: "x", sure: true }).includes("navigate=yes") && !lienWaze({ lat: 48.1, lon: 6.4, label: "x", sure: false }).includes("navigate"));

// --- Integration : ce qui casserait sans prevenir ---
const lire = (f: string) => fs.readFileSync(path.join(process.cwd(), f), "utf8");
const conf = lire("next.config.ts");
check("la camera est autorisee pour notre propre site", conf.includes("camera=(self)"));
check("le cadre de l'outil peut s'afficher dans PGM", /outil\.html[\s\S]{0,200}SAMEORIGIN/.test(conf));
check("l'outil en ligne est a jour de ses sources", lire("public/dispatch/optimisation/outil.html").includes(lire("scripts/outil-tournee/app.js").replace(/<\/script/g, "<\\/script")) && lire("public/dispatch/optimisation/outil.html").includes(lire("scripts/outil-tournee/core.js")));

console.log("");
if (rates.length) { console.log(`❌ ${rates.length} ECHEC(S)`); process.exit(1); }
console.log(`✅ TOUS LES TESTS PASSENT (${ok})`);
