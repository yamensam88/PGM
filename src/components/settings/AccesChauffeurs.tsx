"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { donnerMotsDePasse, enregistrerIdentifiants, type AccesDonne } from "@/lib/acces-actions";
import { normaliserIdentifiant } from "@/lib/acces-chauffeurs";

export type LigneAcces = { id: string; nom: string; identifiant: string | null; propose: string; connexion: string | null };
const texteAcces = (a: AccesDonne) => `${a.nom}\nIdentifiant : ${a.identifiant}\nMot de passe : ${a.motDePasse}`;

export function AccesChauffeurs({ lignes }: { lignes: LigneAcces[] }) {
  const router = useRouter();
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [choisis, setChoisis] = useState<Record<string, boolean>>({});
  const [confirmer, setConfirmer] = useState(false);
  const [acces, setAcces] = useState<AccesDonne[]>([]);
  const [enCours, lancer] = useTransition();
  const valeur = (l: LigneAcces) => saisies[l.id] ?? l.identifiant ?? "";
  const aEnregistrer = lignes.filter((l) => normaliserIdentifiant(valeur(l)) && normaliserIdentifiant(valeur(l)) !== l.identifiant);
  const selection = lignes.filter((l) => choisis[l.id] && l.identifiant);
  const tous = lignes.filter((l) => l.identifiant);

  const copier = async (t: string) => { try { await navigator.clipboard.writeText(t); toast.success("Copié."); } catch { toast.error("Copie impossible ici."); } };
  const enregistrer = () => lancer(async () => {
    const r = await enregistrerIdentifiants(aEnregistrer.map((l) => ({ id: l.id, identifiant: valeur(l) }))).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
    if (!r.ok) { toast.error(r.erreur); return; }
    toast.success(`Identifiants enregistrés${r.crees ? `, ${r.crees} compte${r.crees > 1 ? "s" : ""} créé${r.crees > 1 ? "s" : ""}` : ""}. Aucun e-mail envoyé.`);
    setSaisies({});
    router.refresh();
  });
  const donner = () => lancer(async () => {
    const r = await donnerMotsDePasse(selection.map((l) => l.id)).catch(() => ({ ok: false as const, erreur: "Connexion perdue. Réessayez." }));
    setConfirmer(false);
    if (!r.ok) { toast.error(r.erreur); return; }
    setAcces(r.acces);
    setChoisis({});
    router.refresh();
  });

  return (
    <div className="space-y-4">
      {acces.length > 0 && (
        <section aria-label="Accès à distribuer" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-emerald-950">Accès à distribuer</h3>
            <div className="flex gap-2">
              <button type="button" onClick={() => copier(acces.map(texteAcces).join("\n\n"))} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-800">Tout copier</button>
              <button type="button" onClick={() => setAcces([])} className="rounded-lg border border-emerald-400 px-3 py-2 text-sm font-semibold text-emerald-900">J&apos;ai noté</button>
            </div>
          </div>
          <p className="mt-1 text-sm text-emerald-900">Copie cette liste maintenant : PGM ne peut pas réafficher un mot de passe. Tu peux en redonner un nouveau quand tu veux.</p>
          <ul className="mt-2 divide-y divide-emerald-200">
            {acces.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm text-slate-900">
                <span className="min-w-36 grow font-semibold">{a.nom}</span>
                <span className="font-mono">{a.identifiant}</span>
                <span className="font-mono font-bold">{a.motDePasse}</span>
                <button type="button" aria-label={`Copier l'accès de ${a.nom}`} onClick={() => copier(texteAcces(a))} className="rounded-md border border-emerald-400 px-2 py-1 font-semibold text-emerald-900">Copier</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
        <input type="checkbox" className="h-5 w-5" checked={tous.length > 0 && tous.every((l) => choisis[l.id])} onChange={(e) => setChoisis(Object.fromEntries(tous.map((l) => [l.id, e.target.checked])))} />
        Tout sélectionner
      </label>
      <ul className="divide-y divide-zinc-100">
        {lignes.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <input type="checkbox" className="h-5 w-5" aria-label={`Sélectionner ${l.nom}`} disabled={!l.identifiant} checked={!!choisis[l.id]} onChange={(e) => setChoisis((x) => ({ ...x, [l.id]: e.target.checked }))} />
            <div className="min-w-40 grow">
              <p className="text-sm font-medium text-zinc-800">{l.nom}</p>
              <p className="text-xs text-slate-500">{!l.identifiant ? "Pas de compte" : l.connexion ? `Dernière connexion le ${l.connexion}` : "Jamais connecté"}</p>
            </div>
            <input type="text" aria-label={`Identifiant de ${l.nom}`} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={l.propose} value={valeur(l)}
              onChange={(e) => setSaisies((x) => ({ ...x, [l.id]: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm sm:w-72" />
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
        <button type="button" disabled={!aEnregistrer.length || enCours} onClick={enregistrer} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-800 hover:border-indigo-400 disabled:opacity-50">Enregistrer les identifiants{aEnregistrer.length ? ` (${aEnregistrer.length})` : ""}</button>
        {confirmer ? (
          <>
            <span className="text-sm text-slate-700">Leur ancien mot de passe ne marchera plus.</span>
            <button type="button" disabled={enCours} onClick={donner} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700">{enCours ? "Un instant…" : `Oui, pour ${selection.length}`}</button>
            <button type="button" onClick={() => setConfirmer(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Annuler</button>
          </>
        ) : (
          <button type="button" disabled={!selection.length || enCours} onClick={() => setConfirmer(true)} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">Donner un mot de passe{selection.length ? ` (${selection.length})` : ""}</button>
        )}
      </div>
    </div>
  );
}
