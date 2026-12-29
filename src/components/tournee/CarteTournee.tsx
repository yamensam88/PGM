"use client";

import { useEffect, useRef, useState } from "react";
import type { Avancement, Tournee } from "@/lib/tournee-commune";

/** Leaflet est charge a la demande, une seule fois : les autres pages de PGM n'en paient pas le poids. */
let leaflet: Promise<any> | null = null;
function chargerLeaflet(): Promise<any> {
  leaflet ||= new Promise((ok, ko) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "/vendor/leaflet-1.9.4.css";
    const js = document.createElement("script");
    js.src = "/vendor/leaflet-1.9.4.js";
    js.onerror = () => { leaflet = null; css.remove(); js.remove(); ko(new Error("Carte indisponible")); };
    // La feuille de style d'abord : sans elle, la carte s'affiche en morceaux.
    css.onload = () => { js.onload = () => ok((window as any).L); document.head.appendChild(js); };
    css.onerror = js.onerror;
    document.head.appendChild(css);
  });
  return leaflet;
}

const FOND = "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}";
const VERT = "#047857", ROUGE = "#be123c";
const echappe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const heureDe = (at: string) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

type Props = Pick<Tournee, "depot" | "arrivee" | "clients" | "stops" | "mode"> & { done: Avancement; chauffeur: string };

/** Carte d'une tournee envoyee : a faire en couleur pleine, fait en clair avec une coche, non livre avec une croix. */
export function CarteTournee({ depot, arrivee, clients, stops, mode, done, chauffeur }: Props) {
  const boite = useRef<HTMLDivElement>(null);
  const carte = useRef<any>(null);
  const calque = useRef<any>(null);
  const [prete, setPrete] = useState(false);
  const [panne, setPanne] = useState(false);

  useEffect(() => {
    let vivant = true;
    chargerLeaflet().then((L) => {
      if (!vivant || !boite.current || carte.current) return;
      const m = L.map(boite.current, { scrollWheelZoom: false, zoomSnap: 0.25 });
      L.tileLayer(FOND, { maxZoom: 18, attribution: "© IGN" }).addTo(m);
      m.fitBounds(L.latLngBounds([depot, ...(arrivee ? [arrivee] : []), ...stops].map((p) => [p.lat, p.lon])), { padding: [20, 20] });
      calque.current = L.layerGroup().addTo(m);
      carte.current = m;
      setPrete(true);
    }).catch(() => vivant && setPanne(true));
    return () => { vivant = false; carte.current?.remove(); carte.current = null; };
    // La carte se cree une fois ; le pointage, lui, se redessine ci-dessous sans la recadrer.
  }, []);

  useEffect(() => {
    const L = (window as any).L;
    if (!prete || !carte.current || !L) return;
    const g = calque.current;
    g.clearLayers();
    L.polyline([depot, ...stops, ...(arrivee ? [arrivee] : [])].map((p) => [p.lat, p.lon]), { color: "#18181b", weight: 2, opacity: 0.45, dashArray: "2 6" }).addTo(g);
    const repere = (p: { lat: number; lon: number }, lettre: string, titre: string) =>
      L.marker([p.lat, p.lon], { zIndexOffset: 900, title: titre, icon: L.divIcon({ className: "", iconSize: [28, 28], html: `<div style="width:28px;height:28px;border-radius:6px;background:#18181b;color:#fff;border:2px solid #fff;font:700 13px/24px system-ui;text-align:center;box-shadow:0 1px 3px #0006">${lettre}</div>` }) }).addTo(g);
    repere(depot, "D", "Départ");
    if (arrivee && mode === "choix") repere(arrivee, "A", "Arrivée");
    stops.forEach((s, i) => {
      const cs = clients.map((c, k) => ({ ...c, n: s.p.filter(([x]) => x === k).length })).filter((c) => c.n);
      const d = done[String(i)], etat = d ? (d.s === "livre" ? VERT : ROUGE) : "";
      const plein = cs.length > 1 ? `conic-gradient(${cs.map((c, j) => `${c.col} ${(j * 360) / cs.length}deg ${((j + 1) * 360) / cs.length}deg`).join(",")})` : cs[0].col;
      // Fait : fond blanc, numero de la couleur du client attenue, pastille d'etat. La forme change, pas seulement la couleur.
      const html = d
        ? `<div style="position:relative;width:28px;height:28px;border-radius:50%;background:#fff;border:2px solid ${etat};color:#71717a;font:600 12px/24px system-ui;text-align:center;opacity:.92">${i + 1}<span style="position:absolute;right:-7px;top:-7px;width:16px;height:16px;border-radius:50%;background:${etat};color:#fff;font:800 11px/16px system-ui">${d.s === "livre" ? "✓" : "✕"}</span></div>`
        : `<div style="width:28px;height:28px;border-radius:50%;background:${plein};color:${cs.length > 1 ? "#fff" : cs[0].txt};border:2px solid #fff;font:700 12px/24px system-ui;text-align:center;box-shadow:0 1px 4px #0007">${i + 1}</div>`;
      const statut = d ? `${d.s === "livre" ? "Livré" : "Non livré"} à ${heureDe(d.at)}` : "À faire";
      L.marker([s.lat, s.lon], { zIndexOffset: d ? 0 : 400, title: `${i + 1}. ${s.a}, ${statut}`, icon: L.divIcon({ className: "", iconSize: [28, 28], html }) }).addTo(g)
        .bindPopup(`<b>${i + 1}. ${echappe(s.a)}</b><br>${cs.map((c) => `${echappe(c.nom)} : ${c.n} colis`).join("<br>")}<br><b style="color:${etat || "#18181b"}">${statut}</b>`);
    });
    // PGM ne suit pas le telephone : on situe le chauffeur a son dernier arret pointe, et on le dit.
    const dernier = Object.entries(done).filter(([i]) => stops[Number(i)]).sort((a, b) => (a[1].at < b[1].at ? 1 : -1))[0];
    if (dernier) {
      const s = stops[Number(dernier[0])];
      L.marker([s.lat, s.lon], { zIndexOffset: 1000, interactive: false, icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div style="position:absolute;transform:translate(-50%,-40px);pointer-events:none;white-space:nowrap;background:#18181b;color:#fff;border-radius:6px;padding:2px 7px;font:700 12px/1.3 system-ui;box-shadow:0 1px 4px #0006">${echappe(chauffeur.split(" ")[0])}, ${heureDe(dernier[1].at)}</div>` }) }).addTo(g);
    }
  }, [prete, depot, arrivee, clients, stops, mode, done, chauffeur]);

  const legende = "inline-flex items-center gap-1.5";
  return (
    <div className="mt-4">
      {panne ? <p className="rounded-xl bg-amber-100 p-4 text-sm font-semibold text-amber-900">La carte ne se charge pas. Vérifie la connexion, puis recharge la page.</p>
        : <div ref={boite} role="region" aria-label="Carte de la tournée" className="isolate z-0 h-[52dvh] min-h-[320px] w-full rounded-xl border border-slate-200 bg-slate-100" />}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
        <span className={legende}><i className="h-4 w-4 rounded-full bg-indigo-700" />Couleur pleine : à faire</span>
        <span className={legende}><i className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-700 text-[10px] font-black not-italic text-white">✓</i>Livré</span>
        <span className={legende}><i className="flex h-4 w-4 items-center justify-center rounded-full bg-rose-700 text-[10px] font-black not-italic text-white">✕</i>Non livré</span>
        {Object.keys(done).length > 0 && <span>Étiquette noire : dernier arrêt pointé, pas la position en direct.</span>}
      </p>
    </div>
  );
}
