"use client";

import { useState } from "react";
import { Minus, Plus, Truck } from "lucide-react";
import {
  priceBreakdown,
  annualPriceForVehicles,
  annualMonthlyEquivalent,
  nextVehiclePrice,
  formatEuros,
} from "@/lib/pricing";
import { CheckoutButton } from "@/components/billing/CheckoutButton";

/**
 * Choisir la taille de sa flotte AVANT de s'abonner.
 *
 * ── Deux problemes corriges ─────────────────────────────────────────────────
 *
 * 1. Le montant etait impose. L'ecran facturait le nombre de vehicules ACTIFS
 *    du moment. Pendant l'essai, ce nombre vaut 1 : le transporteur qui en
 *    exploite dix se voyait proposer 29 EUR et ne pouvait rien y changer. Il
 *    devait d'abord ajouter ses vehicules — ce que le plafond de l'essai lui
 *    interdisait. L'abonnement etait donc inatteignable a la bonne taille.
 *
 * 2. Le prix affiche paraissait contredire la page d'accueil. Celle-ci montre
 *    l'equivalent MENSUEL de l'offre annuelle (24 EUR pour un vehicule :
 *    290 / 12), l'ecran d'abonnement montrait le prix MENSUEL (29 EUR). Deux
 *    chiffres justes, aucune explication, et la confusion juste avant de payer.
 *    Les deux sont desormais affiches cote a cote, toujours.
 *
 * ── Garde-fou ───────────────────────────────────────────────────────────────
 *
 * On ne peut pas choisir MOINS de vehicules qu'on en exploite : facturer huit
 * vehicules quand dix roulent, ce serait une sous-declaration que le client
 * decouvrirait a la premiere synchronisation. Le plancher est donc la flotte
 * reelle, et le serveur le verifie aussi — un bouton ne protege rien.
 */
export function FleetSizeChooser({
  activeVehicles,
  interval,
  paid,
}: {
  /** Vehicules actifs reellement declares : plancher de la facturation. */
  activeVehicles: number;
  interval: "monthly" | "annual";
  paid: boolean;
}) {
  const plancher = Math.max(1, activeVehicles);
  const [vehicles, setVehicles] = useState(plancher);

  const borne = (n: number) => Math.min(500, Math.max(plancher, n));
  const breakdown = priceBreakdown(vehicles);
  const mensuel = breakdown.monthlyTotal;
  const annuel = annualPriceForVehicles(vehicles);
  const equivalent = annualMonthlyEquivalent(vehicles);
  const suivant = nextVehiclePrice(vehicles);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex items-center gap-2 mb-4">
        <Truck className="w-4 h-4 text-indigo-500" />
        <h3 className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Combien de véhicules souhaitez-vous couvrir ?
        </h3>
      </div>

      <div className="flex items-center gap-4">
        <button
          type="button"
          aria-label="Retirer un véhicule"
          onClick={() => setVehicles((v) => borne(v - 1))}
          disabled={vehicles <= plancher}
          className="h-10 w-10 shrink-0 rounded-full border border-slate-200 text-slate-700 flex items-center justify-center hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Minus className="w-4 h-4" />
        </button>

        <div className="flex items-end gap-2">
          <input
            type="number"
            min={plancher}
            max={500}
            value={vehicles}
            onChange={(e) => setVehicles(borne(Number(e.target.value) || plancher))}
            className="w-24 text-4xl font-black tabular-nums text-slate-900 border-0 border-b-2 border-slate-200 focus:border-indigo-500 focus:outline-none p-0 bg-transparent"
          />
          <span className="mb-2 text-sm text-slate-500">véhicule{vehicles > 1 ? "s" : ""}</span>
        </div>

        <button
          type="button"
          aria-label="Ajouter un véhicule"
          onClick={() => setVehicles((v) => borne(v + 1))}
          className="h-10 w-10 shrink-0 rounded-full border border-slate-200 text-slate-700 flex items-center justify-center hover:bg-slate-50"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {vehicles === plancher && activeVehicles > 0 && (
        <p className="mt-3 text-[11px] text-slate-400">
          Minimum : vos {activeVehicles} véhicule{activeVehicles > 1 ? "s" : ""} actuellement déclaré
          {activeVehicles > 1 ? "s" : ""}. Vous pouvez en prendre davantage dès maintenant.
        </p>
      )}

      {/* Les deux montants, cote a cote. C'est l'ecart entre eux qui semblait
          etre une erreur de prix. */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <div
          className={`rounded-xl border p-4 ${interval === "monthly" ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200"}`}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Mensuel</p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{formatEuros(mensuel)}</p>
          <p className="text-[11px] text-slate-500">par mois, HT</p>
        </div>
        <div
          className={`rounded-xl border p-4 ${interval === "annual" ? "border-indigo-300 bg-indigo-50/50" : "border-slate-200"}`}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Annuel · 2 mois offerts
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{formatEuros(equivalent)}</p>
          <p className="text-[11px] text-slate-500">
            par mois — soit {formatEuros(annuel)} facturés en une fois
          </p>
        </div>
      </div>

      {/* Detail par tranche : le prix se verifie, il ne se subit pas. */}
      <table className="mt-5 w-full text-sm">
        <tbody>
          {breakdown.lines.map((line) => (
            <tr key={line.label} className="border-b border-slate-100 last:border-0">
              <td className="py-2 text-slate-600">{line.label}</td>
              <td className="py-2 text-right text-slate-400 whitespace-nowrap">
                {line.count} × {line.unitPrice} &euro;
              </td>
              <td className="py-2 text-right font-semibold tabular-nums text-slate-900">
                {formatEuros(line.subtotal)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-3 text-[11px] text-slate-500">
        Le {vehicles + 1}<sup>e</sup> véhicule vous coûterait {formatEuros(suivant)} de plus par mois.
      </p>

      <div className="mt-5">
        <CheckoutButton
          interval={interval}
          vehicles={vehicles}
          label={
            paid
              ? `Mettre à jour — ${vehicles} véhicule${vehicles > 1 ? "s" : ""}`
              : `S'abonner — ${formatEuros(interval === "annual" ? equivalent : mensuel)} / mois`
          }
          className="w-full rounded-lg bg-indigo-600 text-white text-sm font-semibold px-4 py-2.5 hover:bg-indigo-700 disabled:opacity-50"
        />
      </div>
    </div>
  );
}
