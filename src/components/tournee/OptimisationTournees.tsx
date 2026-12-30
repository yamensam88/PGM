"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { chargerPreparation, enregistrerPreparation, publierTournee, supprimerPreparation, supprimerTournee } from "@/lib/tournee-actions";
import type { Tournee, Avancement, ResumePreparation } from "@/lib/tournee-commune";
import { CarteTournee } from "@/components/tournee/CarteTournee";

export type SuiviTournee = {
  id: string; chauffeur: string; date: string; km: number; colis: number; carte: Pick<Tournee, "depot" | "arrivee" | "clients" | "stops" | "mode"> & { done: Avancement };
  total: number; livres: number; echecs: number; restants: number; dernier: string | null; pct: number;
};
type Chauffeur = { id: string; nom: string; compte: boolean };
type Envoi = { tournee: { stops: unknown[]; km: number }; hors: number; aVerifier: number; rang?: number; total?: number };
type PreparationListee = ResumePreparation & { id: string };

const OUTIL = "/dispatch/optimisation/outil.html?pgm=1";
const champ = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900";

function libelleJour(date: string, aujourdhui: string) {
  const ecart = Math.round((Date.parse(date) - Date.parse(aujourdhui)) / 86400000);
  if (ecart === 0) return "Aujourd'hui";
  if (ecart === 1) return "Demain";
  if (ecart === -1) return "Hier";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export function OptimisationTournees({ chauffeurs, suivi, preparations, aujourdhui, jourPropose }: {
  chauffeurs: Chauffeur[]; suivi: SuiviTournee[]; preparations: PreparationListee[]; aujourdhui: string; jourPropose: string;
}) {
  const router = useRouter();
  const cadre = useRef<HTMLIFrameElement>(null);
  const [vue, setVue] = useState<"preparer" | "suivre">("preparer");
  const [envoi, setEnvoi] = useState<Envoi | null>(null);
  const [chauffeur, setChauffeur] = useState("");
  const [date, setDate] = useState(jourPropose);
  const [avis, setAvis] = useState<{ texte: string; confirmer: boolean } | null>(null);
  const [aSupprimer, setASupprimer] = useState("");
  // La premiere tournee montre sa carte d'office ; les autres au clic, pour ne pas charger dix cartes.
  const [cartes, setCartes] = useState<Record<string, boolean>>({});
  const [enCours, lancer] = useTransition();
  // Preparation ouverte : un nouvel enregistrement met a jour la meme.
  const ouverte = useRef<string | undefined>(undefined);
  const [prepASupprimer, setPrepASupprimer] = useState("");

  useEffect(() => {
    // Seul notre propre cadre peut proposer une tournee : meme origine, meme fenetre.
    const recevoir = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== cadre.current?.contentWindow) return;
      if (e.data?.type === "tournee-preparation") {
        lancer(async () => {
          const r = await enregistrerPreparation(e.data.preparation, ouverte.current).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
          if (!r.ok) { toast.error(r.erreur); return; }
          ouverte.current = r.id;
          toast.success("Préparation enregistrée. Rien n'a été envoyé aux chauffeurs.");
          router.refresh();
        });
        return;
      }
      if (e.data?.type !== "tournee-commune") return;
      setAvis(null);
      setEnvoi(e.data as Envoi);
    };
    window.addEventListener("message", recevoir);
    return () => window.removeEventListener("message", recevoir);
  }, [router]);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("vue") === "suivre") setVue("suivre"); }, []);
  const fermer = useCallback(() => { setEnvoi(null); setAvis(null); }, []);
  useEffect(() => {
    if (!envoi) return;
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") fermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [envoi, fermer]);

  const choisi = chauffeurs.find((c) => c.id === chauffeur);
  const envoyer = (remplacer: boolean) => lancer(async () => {
    if (!envoi) return;
    const r = await publierTournee(chauffeur, date, envoi.tournee, remplacer).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez.", confirmer: false }));
    if (!r.ok) { setAvis({ texte: r.erreur, confirmer: !!r.confirmer }); return; }
    toast.success(`Tournée envoyée à ${choisi?.nom ?? "ce chauffeur"}.`);
    cadre.current?.contentWindow?.postMessage({ type: "tournee-envoyee", rang: envoi.rang ?? 1, chauffeur: choisi?.nom ?? "" }, window.location.origin);
    fermer();
    setChauffeur("");
    // Plusieurs chauffeurs : on reste ici pour envoyer la tournee suivante.
    if ((envoi.total ?? 1) < 2) setVue("suivre");
    router.refresh();
  });
  const supprimer = (id: string) => lancer(async () => {
    const r = await supprimerTournee(id).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
    if (r.ok) toast.success("Tournée supprimée."); else toast.error(r.erreur);
    setASupprimer("");
    router.refresh();
  });

  const reprendre = (id: string) => lancer(async () => {
    const r = await chargerPreparation(id).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
    if (!r.ok) { toast.error(r.erreur); return; }
    ouverte.current = id;
    cadre.current?.contentWindow?.postMessage({ type: "tournee-reprendre", preparation: r.preparation }, window.location.origin);
    cadre.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  const oublier = (id: string) => lancer(async () => {
    const r = await supprimerPreparation(id).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
    if (r.ok) toast.success("Préparation supprimée."); else toast.error(r.erreur);
    if (ouverte.current === id) ouverte.current = undefined;
    setPrepASupprimer("");
    router.refresh();
  });

  const onglet = (v: "preparer" | "suivre", texte: string) => (
    <button type="button" role="tab" aria-selected={vue === v} onClick={() => setVue(v)}
      className={`rounded-lg px-4 py-2.5 text-sm font-bold transition-colors ${vue === v ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{texte}</button>
  );

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Tournée commune" className="inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {onglet("preparer", "Préparer")}
        {onglet("suivre", `Suivre les chauffeurs${suivi.length ? ` (${suivi.length})` : ""}`)}
      </div>

      {/* Le cadre reste monte quand on change d'onglet : une preparation en cours n'est jamais perdue. */}
      <div className={vue === "preparer" ? "space-y-4" : "hidden"}>
        {preparations.length > 0 && (
          <section aria-label="Préparations enregistrées" className="rounded-2xl border border-slate-200 bg-white px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">Préparations enregistrées</h2>
            <ul className="mt-1 divide-y divide-slate-100">
              {preparations.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                  <div className="min-w-0 grow">
                    <p className="font-semibold text-slate-900">{p.titre}</p>
                    <p className="text-sm text-slate-600" suppressHydrationWarning>{p.par ? `${p.par}, ` : ""}{new Date(p.le).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}</p>
                  </div>
                  {prepASupprimer === p.id ? (
                    <>
                      <button type="button" disabled={enCours} onClick={() => oublier(p.id)} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-bold text-white hover:bg-rose-700">Oui, supprimer</button>
                      <button type="button" onClick={() => setPrepASupprimer("")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Garder</button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={enCours} onClick={() => reprendre(p.id)} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">Ouvrir</button>
                      <button type="button" aria-label={`Supprimer la préparation ${p.titre}`} onClick={() => setPrepASupprimer(p.id)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:text-rose-700">Supprimer</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <iframe ref={cadre} src={OUTIL} title="Préparer la tournée commune" allow="camera; clipboard-write"
          className="block h-[calc(100dvh-150px)] min-h-[560px] w-full rounded-2xl border border-slate-200 bg-[#f3f5f7]" />
      </div>

      {vue === "suivre" && (suivi.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-600">
          <p className="font-bold text-slate-900">Aucune tournée envoyée</p>
          <p className="mx-auto mt-2 max-w-md text-sm">Prépare une tournée, puis « Envoyer au chauffeur ». Son avancement s&apos;affichera ici.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {suivi.map((t, rang) => {
            const carteOuverte = cartes[t.id] ?? rang === 0;
            const presents = t.carte.clients.filter((_, i) => t.carte.stops.some((s) => s.p.some(([c]) => c === i)));
            return (
            <li key={t.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <h3 className="text-lg font-extrabold text-slate-900">{t.chauffeur}</h3>
                <p className="text-sm text-slate-600">{libelleJour(t.date, aujourdhui)}, {t.colis} colis, {Math.round(t.km)} km prévus</p>
              </div>
              <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${t.livres} arrêts livrés, ${t.echecs} non livrés, ${t.restants} restants`}>
                <span className="bg-emerald-600" style={{ width: `${(t.livres / t.total) * 100}%` }} />
                <span className="bg-rose-600" style={{ width: `${(t.echecs / t.total) * 100}%` }} />
              </div>
              <p className="mt-2 text-[15px] text-slate-700">
                <b className="text-slate-900">{t.livres + t.echecs} arrêts sur {t.total}</b>
                {t.echecs > 0 && <span className="text-rose-700">, dont {t.echecs} non livré{t.echecs > 1 ? "s" : ""}</span>}
                {t.dernier && <span suppressHydrationWarning>. Dernier pointage à {new Date(t.dernier).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}</span>}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {presents.map((c) => <span key={c.nom} className="rounded-md px-2.5 py-1 text-sm font-bold" style={{ background: c.col, color: c.txt }}>{c.nom}</span>)}
                <span className="grow" />
                {aSupprimer === t.id ? (
                  <>
                    <span className="text-sm text-slate-700">Supprimer cette tournée et son pointage ?</span>
                    <button type="button" disabled={enCours} onClick={() => supprimer(t.id)} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-bold text-white hover:bg-rose-700">Supprimer</button>
                    <button type="button" onClick={() => setASupprimer("")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Garder</button>
                  </>
                ) : (
                  <>
                    <button type="button" aria-expanded={carteOuverte} onClick={() => setCartes((x) => ({ ...x, [t.id]: !carteOuverte }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:border-indigo-400">{carteOuverte ? "Masquer la carte" : "Voir la carte"}</button>
                    <Link href={`/driver/tournee?id=${t.id}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:border-indigo-400">Voir comme le chauffeur</Link>
                    <button type="button" onClick={() => setASupprimer(t.id)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:text-rose-700">Supprimer</button>
                  </>
                )}
              </div>
              {carteOuverte && <CarteTournee {...t.carte} chauffeur={t.chauffeur} />}
            </li>
            );
          })}
        </ul>
      ))}

      {envoi && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) fermer(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="envoi-titre" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <h2 id="envoi-titre" className="text-xl font-extrabold text-slate-900">Envoyer au chauffeur</h2>
            <p className="mt-1 text-sm text-slate-600">{(envoi.total ?? 1) > 1 ? `Tournée ${envoi.rang} sur ${envoi.total}, ` : ""}{envoi.tournee.stops.length} arrêts, {Math.round(envoi.tournee.km)} km.</p>
            {envoi.hors > 0 && <p className="mt-3 rounded-lg bg-amber-100 p-3 text-sm font-semibold text-amber-900">{envoi.hors} colis sans adresse trouvée : il ne sera pas dans la tournée. Corrige-le d&apos;abord si tu peux.</p>}
            {envoi.aVerifier > 0 && <p className="mt-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-900">{envoi.aVerifier} adresse{envoi.aVerifier > 1 ? "s" : ""} à vérifier : le chauffeur sera prévenu à l&apos;arrêt.</p>}
            <label className="mt-4 block text-sm font-semibold text-slate-700">Chauffeur
              <select autoFocus value={chauffeur} onChange={(e) => { setChauffeur(e.target.value); setAvis(null); }} className={champ}>
                <option value="">Choisir…</option>
                {chauffeurs.map((c) => <option key={c.id} value={c.id}>{c.nom}{c.compte ? "" : " (pas de compte)"}</option>)}
              </select>
            </label>
            {choisi && !choisi.compte && <p className="mt-2 text-sm text-amber-800">{choisi.nom} n&apos;a pas de compte PGM : il ne pourra pas ouvrir sa tournée tant que tu ne lui en crées pas un.</p>}
            <label className="mt-3 block text-sm font-semibold text-slate-700">Jour
              <input type="date" value={date} min={aujourdhui} onChange={(e) => { setDate(e.target.value); setAvis(null); }} className={champ} />
            </label>
            {avis && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-800">{avis.texte}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={fermer} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Annuler</button>
              <button type="button" disabled={!chauffeur || !date || enCours} onClick={() => envoyer(!!avis?.confirmer)} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {enCours ? "Envoi…" : avis?.confirmer ? "Remplacer la tournée" : "Envoyer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
