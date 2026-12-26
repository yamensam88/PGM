"use client";

import { useState, useTransition } from "react";
import { Minus, Plus, Truck } from "lucide-react";
import { monthlyPriceForVehicles, formatEuros } from "@/lib/pricing";
import { extendSubscription, createCheckoutSession } from "@/lib/actions";

/**
 * Ce qui s'affiche quand le plafond de flotte refuse un vehicule.
 *
 * ── Pourquoi un refus doit proposer quelque chose ───────────────────────────
 *
 * Jusqu'ici, declarer plus de vehicules qu'on n'en payait etait possible : une
 * banniere en haut de page invitait a mettre a jour le paiement, et c'est tout.
 * Elle se fermait, elle s'ignorait, et le client se retrouvait a utiliser un
 * service qu'il ne payait pas sans l'avoir decide.
 *
 * On refuse donc nettement — mais un refus sec est aussi mauvais : il renvoie
 * l'exploitant vers un autre ecran, ou il devra deviner combien de vehicules
 * prendre et a quel prix. Il repart rarement.
 *
 * Cet ecran dit les trois choses qui manquaient : ce qui est couvert, ce qui
 * manque, et ce que coutent les vehicules en plus. Le prix s'affiche AVANT le
 * clic, parce qu'un bouton qui engage de l'argent doit dire combien.
 *
 * ── Etendre, pas racheter ───────────────────────────────────────────────────
 *
 * Avec un abonnement en cours, on met a jour sa quantite : ouvrir un second
 * Checkout creerait un deuxieme abonnement chez le meme client, qui paierait
 * deux fois. Sans abonnement (essai), on passe par le paiement normal.
 */
export function ExtensionFlotteDialog({
  couverts,
  actifs,
  statut,
  onClose,
  onEtendu,
}: {
  /** Vehicules couverts par l'abonnement. null si inconnu. */
  couverts: number | null;
  actifs: number;
  statut: "essai" | "payant" | "inconnu" | "ferme";
  onClose: () => void;
  /** Appele apres une extension reussie, pour relancer l'enregistrement. */
  onEtendu?: (quantite: number) => void;
}) {
  const [aAjouter, setAAjouter] = useState(1);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  const base = Math.max(actifs, couverts ?? 0);
  const cible = Math.max(1, base + aAjouter);
  const prixActuel = monthlyPriceForVehicles(Math.max(1, base));
  const prixCible = monthlyPriceForVehicles(cible);
  const supplement = Math.max(0, prixCible - prixActuel);

  const etendre = () => {
    if (enCours) return;
    setErreur(null);
    demarrer(async () => {
      // Pendant l'essai il n'y a rien a etendre : on passe au paiement.
      if (statut === "essai" || statut === "ferme") {
        const res = await createCheckoutSession("monthly", cible);
        if (res?.ok && res.url) window.location.href = res.url;
        else setErreur(res?.error || "Impossible d'ouvrir le paiement.");
        return;
      }

      const res = await extendSubscription(cible);
      if (res?.ok) {
        setFait(
          `Abonnement étendu à ${res.quantity} véhicule${(res.quantity ?? 0) > 1 ? "s" : ""}. ` +
            `La différence sera portée sur votre prochaine facture.`
        );
        onEtendu?.(res.quantity ?? cible);
        return;
      }
      if (res?.besoinCheckout) {
        const check = await createCheckoutSession("monthly", cible);
        if (check?.ok && check.url) window.location.href = check.url;
        else setErreur(check?.error || "Impossible d'ouvrir le paiement.");
        return;
      }
      setErreur(res?.error || "Extension impossible.");
    });
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center gap-2 mb-3">
          <Truck className="w-4 h-4 text-indigo-500" />
          <h3 className="text-[15px] font-semibold text-slate-900">Votre flotte dépasse votre abonnement</h3>
        </div>

        <p className="text-[13px] leading-relaxed text-slate-600">
          {couverts === null ? (
            <>Vous exploitez <strong>{actifs}</strong> véhicule{actifs > 1 ? "s" : ""}.</>
          ) : (
            <>
              Votre abonnement couvre <strong>{couverts}</strong> véhicule{couverts > 1 ? "s" : ""}, et vous
              en avez <strong>{actifs}</strong>. Pour en déclarer un de plus, il faut étendre la couverture.
            </>
          )}
        </p>

        {fait ? (
          <>
            <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-emerald-800">
              {fait}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Continuer
            </button>
          </>
        ) : (
          <>
            <p className="mt-5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Combien de véhicules souhaitez-vous ajouter ?
            </p>

            <div className="mt-2 flex items-center gap-4">
              <button
                type="button"
                aria-label="Un véhicule de moins"
                onClick={() => setAAjouter((v) => Math.max(1, v - 1))}
                disabled={aAjouter <= 1}
                className="h-10 w-10 shrink-0 rounded-full border border-slate-200 text-slate-700 flex items-center justify-center hover:bg-slate-50 disabled:opacity-40"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="text-4xl font-black tabular-nums text-slate-900">{aAjouter}</span>
              <button
                type="button"
                aria-label="Un véhicule de plus"
                onClick={() => setAAjouter((v) => Math.min(100, v + 1))}
                className="h-10 w-10 shrink-0 rounded-full border border-slate-200 text-slate-700 flex items-center justify-center hover:bg-slate-50"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Couverture après extension</span>
                <span className="font-semibold tabular-nums text-slate-900">{cible} véhicules</span>
              </div>
              <div className="mt-1.5 flex justify-between text-slate-600">
                <span>Abonnement mensuel</span>
                <span className="font-semibold tabular-nums text-slate-900">{formatEuros(prixCible)} HT</span>
              </div>
              <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 text-slate-800">
                <span className="font-semibold">Supplément</span>
                <span className="font-black tabular-nums">+{formatEuros(supplement)} HT / mois</span>
              </div>
            </div>

            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
              {statut === "payant"
                ? "La différence est calculée au prorata et portée sur votre prochaine facture. Aucun prélèvement immédiat."
                : "Vous serez redirigé vers le paiement sécurisé Stripe."}
            </p>

            {erreur && (
              <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-[12px] text-rose-700">
                {erreur}
              </p>
            )}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={etendre}
                disabled={enCours}
                className="flex-[2] rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {enCours
                  ? "…"
                  : statut === "payant"
                    ? `Étendre — +${formatEuros(supplement)} HT / mois`
                    : `S'abonner — ${formatEuros(prixCible)} HT / mois`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
