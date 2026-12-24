"use client";

import { useState, useTransition } from "react";
import { createCheckoutSession, createPortalSession, syncSubscriptionQuantity } from "@/lib/actions";

/**
 * Bouton de paiement.
 *  - par defaut : ouvre le Checkout Stripe (quantite choisie, a defaut la flotte active) ;
 *  - portal : ouvre le portail client (carte, factures, resiliation) ;
 *  - sync : aligne la quantite facturee sur la flotte reelle.
 *
 * Il n'y a plus de palier a passer : l'offre est unique, le prix suit la flotte.
 */
export function CheckoutButton({
  interval,
  label,
  className,
  portal,
  sync,
  vehicles,
}: {
  interval?: "monthly" | "annual";
  label: string;
  className?: string;
  portal?: boolean;
  sync?: boolean;
  /** Nombre de vehicules a facturer. Omis : la flotte active. */
  vehicles?: number;
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const go = () => {
    if (pending) return;
    setErr(null);
    setDone(null);
    start(async () => {
      if (sync) {
        const res = await syncSubscriptionQuantity();
        if (res?.ok) setDone(`Abonnement aligné sur ${res.quantity} véhicule${(res.quantity ?? 0) > 1 ? "s" : ""}.`);
        else setErr(res?.error || "Mise à jour impossible.");
        return;
      }
      const res = portal
        ? await createPortalSession()
        : await createCheckoutSession(interval || "monthly", vehicles);
      if (res?.ok && res.url) {
        window.location.href = res.url;
      } else {
        setErr(res?.error || "Erreur paiement.");
      }
    });
  };

  return (
    <>
      <button type="button" onClick={go} disabled={pending} className={className}>
        {pending ? "…" : label}
      </button>
      {err && <span className="block text-[11px] font-medium text-rose-600 mt-1">{err}</span>}
      {done && <span className="block text-[11px] font-medium text-emerald-600 mt-1">{done}</span>}
    </>
  );
}
