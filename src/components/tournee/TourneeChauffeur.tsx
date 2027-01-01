"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { pointerArret } from "@/lib/tournee-actions";
import { heure, lienAppli, lienWaze, resumeAvancement, type Avancement, type StatutArret, type TourneeEnregistree } from "@/lib/tournee-commune";
import { CarteTournee } from "@/components/tournee/CarteTournee";
import { ScannerColis } from "@/components/tournee/ScannerColis";

type Attente = Record<string, { s: StatutArret | null; at: string }>;

/**
 * Ecran du chauffeur : le prochain arret en grand, sa couleur, Waze, puis pointer.
 * Le pointage s'affiche tout de suite et part quand le reseau revient : les
 * vallees vosgiennes n'ont pas toutes de la 4G. La file d'attente survit a la
 * fermeture du navigateur (localStorage, sans aucune adresse).
 */
export function TourneeChauffeur({ id, tournee, aujourdhui, apercu }: { id: string; tournee: TourneeEnregistree; aujourdhui: string; apercu: string | null }) {
  const router = useRouter();
  const cle = `pgm-tournee-${id}`;
  const [attente, setAttente] = useState<Attente>({});
  const [pret, setPret] = useState(false);
  const [ouvert, setOuvert] = useState<number | null>(null);
  const [scan, setScan] = useState(false);
  const [charges, setCharges] = useState<string[]>([]);
  const [erreur, setErreur] = useState("");
  // Connus seulement dans le navigateur : type de telephone, et retour d'une appli qui ne s'est pas ouverte.
  const [tel, setTel] = useState({ ua: "", retour: "", absente: false });
  useEffect(() => {
    const u = new URL(window.location.href);
    const absente = u.searchParams.get("appli") === "absente";
    u.searchParams.set("appli", "absente");
    setTel({ ua: navigator.userAgent, retour: u.href, absente });
  }, []);
  const carte = useRef<HTMLElement>(null);
  const envoiEnCours = useRef(false);
  const file = useRef<Attente>({});

  useEffect(() => {
    try {
      const a = JSON.parse(localStorage.getItem(cle) || "{}");
      file.current = a.attente || {};
      setAttente(file.current);
      setCharges(Array.isArray(a.charges) ? a.charges : []);
    } catch { /* stockage indisponible : on continue sans memoire locale */ }
    setPret(true);
  }, [cle]);
  useEffect(() => {
    if (!pret) return;
    try { localStorage.setItem(cle, JSON.stringify({ attente, charges })); } catch { /* idem */ }
  }, [attente, charges, cle, pret]);

  const vider = useCallback(async () => {
    if (envoiEnCours.current) return;
    envoiEnCours.current = true;
    let envoye = false;
    try {
      for (const [i, p] of Object.entries(file.current)) {
        const r = await pointerArret(id, Number(i), p.s, p.at); // reseau absent : leve, on garde la file
        if (!r.ok) setErreur(r.erreur); else setErreur("");
        // Repointe entre-temps ? On garde la valeur la plus recente.
        if (file.current[i] === p) { const suite = { ...file.current }; if (r.ok) envoye = true; delete suite[i]; file.current = suite; }
      }
    } catch { /* nouvel essai plus tard */ }
    envoiEnCours.current = false;
    // Les donnees du serveur d'abord, puis on retire l'attente : sans cela l'arret clignote.
    if (envoye) router.refresh();
    setAttente((a) => (Object.keys(a).every((k) => file.current[k] === a[k]) && Object.keys(file.current).length === Object.keys(a).length ? a : { ...file.current }));
  }, [id, router]);
  useEffect(() => {
    if (!pret || apercu) return;
    vider();
    const t = setInterval(() => { if (Object.keys(file.current).length) vider(); }, 15000);
    window.addEventListener("online", vider);
    return () => { clearInterval(t); window.removeEventListener("online", vider); };
  }, [vider, pret, apercu]);

  // Ce que le serveur sait, ce qui vient d'etre envoye, ce qui attend encore.
  const [locaux, setLocaux] = useState<Attente>({});
  const done: Avancement = useMemo(() => {
    const d = { ...tournee.done };
    for (const [i, p] of Object.entries({ ...locaux, ...attente })) { if (p.s) d[i] = { s: p.s, at: p.at }; else delete d[i]; }
    return d;
  }, [tournee.done, locaux, attente]);

  const pointer = (i: number, s: StatutArret | null) => {
    if (apercu) return;
    const p = { s, at: new Date().toISOString() };
    file.current = { ...file.current, [i]: p };
    setAttente(file.current);
    setLocaux((l) => ({ ...l, [i]: p }));
    setOuvert(null);
    // L'arret suivant revient en haut de l'ecran, sous le pouce.
    requestAnimationFrame(() => carte.current?.scrollIntoView({ block: "start" }));
    vider();
  };

  const r = resumeAvancement({ stops: tournee.stops, done });
  const prochain = tournee.stops.findIndex((_, i) => !done[String(i)]);
  const nAttente = Object.keys(attente).length;
  const demain = tournee.date > aujourdhui;

  const bandes = (i: number, grand = false) => {
    const s = tournee.stops[i];
    return (
      <div className={`grid gap-1 ${grand ? "" : "sm:grid-cols-1"}`}>
        {tournee.clients.map((c, k) => {
          const n = s.p.filter(([x]) => x === k).length;
          return n ? (
            <div key={k} className={`flex items-center justify-between rounded-lg px-3 ${grand ? "py-3" : "py-1.5"}`} style={{ background: c.col, color: c.txt }}>
              <b className={grand ? "text-2xl leading-tight" : "text-[15px]"}>{c.nom}</b>
              <span className={grand ? "text-base font-semibold" : "text-sm"}>{n} colis</span>
            </div>
          ) : null;
        })}
      </div>
    );
  };
  const actions = (i: number) => {
    const s = tournee.stops[i], d = done[String(i)];
    return (
      <div className="mt-3 grid grid-cols-2 gap-2">
        <a href={lienWaze({ lat: s.lat, lon: s.lon, label: s.a, sure: s.s === "ok" })} target="_blank" rel="noopener noreferrer"
          className="col-span-2 rounded-xl bg-zinc-900 py-4 text-center text-lg font-extrabold text-white active:bg-zinc-700">Ouvrir Waze</a>
        {!d && tournee.clients.map((c, k) => {
          const l = tel.ua && s.p.some(([x]) => x === k) ? lienAppli(c.nom, tel.ua, tel.retour) : null;
          return l ? <a key={k} href={l.href} className="col-span-2 rounded-xl py-4 text-center text-lg font-extrabold active:opacity-80" style={{ background: c.col, color: c.txt }}>Ouvrir {l.nom}</a> : null;
        })}
        {!apercu && (d ? (
          <button type="button" onClick={() => pointer(i, null)} className="col-span-2 rounded-xl border border-zinc-300 bg-white py-3 font-bold text-zinc-800">Annuler le pointage</button>
        ) : (
          <>
            <button type="button" onClick={() => pointer(i, "livre")} className="rounded-xl bg-emerald-700 py-4 text-lg font-extrabold text-white active:bg-emerald-800">Livré</button>
            <button type="button" onClick={() => pointer(i, "non_livre")} className="rounded-xl border-2 border-rose-700 bg-white py-4 text-lg font-extrabold text-rose-700 active:bg-rose-50">Non livré</button>
          </>
        ))}
      </div>
    );
  };
  const note = (i: number) => {
    const s = tournee.stops[i];
    if (s.s === "verifier") return <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900">Adresse à vérifier. Waze te propose, choisis la bonne.</p>;
    if (s.s === "numero") return <p className="mt-2 text-sm text-zinc-600">Numéro à chercher sur place.</p>;
    return null;
  };

  return (
    <div className="space-y-4">
      {apercu && <p className="rounded-xl bg-indigo-100 px-4 py-3 text-sm font-semibold text-indigo-900">Aperçu de la tournée de {apercu}. Le pointage est réservé au chauffeur. <Link href="/dispatch/optimisation?vue=suivre" className="underline">Retour</Link></p>}

      {tel.absente && <p role="alert" className="rounded-xl bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-900">L&apos;appli ne s&apos;est pas ouverte. Ouvre-la depuis ton téléphone, puis reviens ici.</p>}

      <section className="rounded-2xl border border-zinc-200 bg-white p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-xl font-extrabold text-zinc-900">{demain ? "Prochaine tournée" : "Ma tournée"}</h1>
          <p className="text-lg font-extrabold tabular-nums text-zinc-900">{r.livres + r.echecs} / {r.total}</p>
        </div>
        <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-zinc-200" aria-hidden="true">
          <span className="bg-emerald-600" style={{ width: `${(r.livres / r.total) * 100}%` }} />
          <span className="bg-rose-600" style={{ width: `${(r.echecs / r.total) * 100}%` }} />
        </div>
        <p className="mt-2 text-sm text-zinc-600">{new Date(`${tournee.date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, {Math.round(tournee.km)} km, fin vers {heure(tournee.fin)}</p>
        {nAttente > 0 && <p className="mt-2 text-sm font-semibold text-amber-800" role="status">{nAttente} pointage{nAttente > 1 ? "s" : ""} en attente de réseau.</p>}
        {erreur && <p className="mt-2 text-sm font-semibold text-rose-700" role="alert">{erreur}</p>}
        <button type="button" onClick={() => setScan(true)} className="mt-3 w-full rounded-xl border-2 border-indigo-600 py-3 text-base font-extrabold text-indigo-700 active:bg-indigo-50">Scanner les colis pour les numéroter</button>
      </section>

      {apercu && <CarteTournee depot={tournee.depot} arrivee={tournee.arrivee} clients={tournee.clients} stops={tournee.stops} mode={tournee.mode} done={done} chauffeur={apercu} />}

      {prochain >= 0 ? (
        <section ref={carte} aria-label="Prochain arrêt" className="scroll-mt-20 rounded-2xl border border-zinc-300 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-end justify-between">
            <p className="text-5xl font-black leading-none tabular-nums text-zinc-900">{prochain + 1}</p>
            <p className="text-sm text-zinc-600">prévu vers {heure(tournee.stops[prochain].t)}</p>
          </div>
          {bandes(prochain, true)}
          <p className="mt-3 text-xl font-bold leading-snug text-zinc-900 [overflow-wrap:anywhere]">{tournee.stops[prochain].a}</p>
          <p className="mt-1 text-sm text-zinc-600 [overflow-wrap:anywhere]">{tournee.stops[prochain].p.map(([, x]) => x).join(", ")}</p>
          {note(prochain)}
          {actions(prochain)}
        </section>
      ) : (
        <section className="rounded-2xl bg-emerald-700 p-5 text-center text-white">
          <p className="text-2xl font-extrabold">Tous les arrêts sont pointés</p>
          {tournee.arrivee && <a href={lienWaze({ ...tournee.arrivee, sure: true })} target="_blank" rel="noopener noreferrer" className="mt-3 block rounded-xl bg-white py-3 text-lg font-extrabold text-emerald-900">Waze vers {tournee.mode === "boucle" ? "le dépôt" : "l'arrivée"}</a>}
        </section>
      )}

      <ol className="overflow-hidden rounded-2xl border border-zinc-200 bg-white" aria-label="Tous les arrêts">
        {tournee.stops.map((s, i) => {
          const d = done[String(i)];
          return (
            <li key={i} className={`border-b border-zinc-200 last:border-0 ${i === prochain ? "bg-indigo-50" : ""}`}>
              <button type="button" aria-expanded={ouvert === i} onClick={() => setOuvert(ouvert === i ? null : i)} className="grid w-full grid-cols-[38px_minmax(0,1fr)] gap-x-3 px-3 py-3 text-left">
                <span className={`text-xl font-black tabular-nums ${d ? "text-zinc-400" : "text-zinc-900"}`}>{i + 1}</span>
                <span className="min-w-0">
                  {bandes(i)}
                  <span className={`mt-1.5 block font-semibold leading-snug [overflow-wrap:anywhere] ${d ? "text-zinc-500" : "text-zinc-900"}`}>{s.a}</span>
                  <span className="mt-0.5 block text-sm text-zinc-600">
                    {d ? <b className={d.s === "livre" ? "text-emerald-700" : "text-rose-700"} suppressHydrationWarning>{d.s === "livre" ? "Livré" : "Non livré"} à {new Date(d.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}</b> : `vers ${heure(s.t)}`}
                    {s.s === "verifier" && !d && <b className="text-amber-800"> adresse à vérifier</b>}
                  </span>
                </span>
              </button>
              {ouvert === i && <div className="px-3 pb-4"><p className="text-sm text-zinc-600 [overflow-wrap:anywhere]">{s.p.map(([, x]) => x).join(", ")}</p>{note(i)}{actions(i)}</div>}
            </li>
          );
        })}
      </ol>

      {scan && <ScannerColis tournee={tournee} charges={charges} onCharge={(ref) => setCharges((c) => (c.includes(ref) ? c : [...c, ref]))} onFermer={() => setScan(false)} />}
    </div>
  );
}
