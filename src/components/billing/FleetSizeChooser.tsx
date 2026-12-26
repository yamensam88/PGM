"use client";

import { useState } from "react";
import { Minus, Plus, Truck } from "lucide-react";
import {
  priceBreakdown,
  annualPriceForVehicles,
  annualMonthlyEquivalent,
  nextVehiclePrice,
  formatEuros,
  formatEurosCents,
  vatOf,
  withVat,
  VAT_PERCENT,
} from "@/lib/pricing";
import { CheckoutButton } from "@/components/billing/CheckoutButton";

/**
 * Choisir sa flotte ET sa periodicite, puis payer. Dans cet ordre.
 *
 * ── Trois problemes corriges ────────────────────────────────────────────────
 *
 * 1. Le bouton << Annuel >> ETAIT UN BOUTON D'ACHAT. Les deux onglets de
 *    periodicite etaient des formulaires appelant updateBillingInterval, qui
 *    ouvrait Stripe Checkout immediatement. Cliquer sur << Annuel >> pour voir
 *    le prix envoyait droit a la page de paiement — et sans le nombre de
 *    vehicules choisi, puisque cette action ne le transmettait pas : un seul
 *    vehicule facture, quoi qu'on ait selectionne juste au-dessus.
 *    La periodicite est desormais un simple etat d'affichage. Rien ne declenche
 *    un paiement en dehors du bouton qui le dit.
 *
 * 2. Le montant etait impose. L'ecran facturait les vehicules ACTIFS du moment
 *    — soit 1 pendant l'essai. Un transporteur qui en exploite dix se voyait
 *    proposer 29 EUR sans pouvoir rien y changer.
 *
 * 3. Le prix affiche paraissait contredire la page d'accueil : celle-ci montre
 *    l'equivalent MENSUEL de l'offre annuelle (24 EUR pour un vehicule), cet
 *    ecran montrait le prix MENSUEL (29 EUR). Les deux sont maintenant affiches
 *    cote a cote, toujours.
 *
 * ── Garde-fou ───────────────────────────────────────────────────────────────
 *
 * On ne peut pas choisir MOINS de vehicules qu'on en exploite : facturer huit
 * vehicules quand dix roulent serait une sous-declaration que le client
 * decouvrirait a la premiere synchronisation. Le plancher est la flotte reelle,
 * et le serveur le verifie aussi — un bouton ne protege rien.
 */
export function FleetSizeChooser({
  activeVehicles,
  initialInterval,
  paid,
}: {
  /** Vehicules actifs reellement declares : plancher de la facturation. */
  activeVehicles: number;
  /** Periodicite actuelle de l'organisation, pour ouvrir sur la bonne. */
  initialInterval: "monthly" | "annual";
  paid: boolean;
}) {
  const plancher = Math.max(1, activeVehicles);
  const [vehicles, setVehicles] = useState(plancher);
  const [interval, setInterval] = useState<"monthly" | "annual">(initialInterval);

  const borne = (n: number) => Math.min(500, Math.max(plancher, n));
  const breakdown = priceBreakdown(vehicles);
  const mensuel = breakdown.monthlyTotal;
  const annuel = annualPriceForVehicles(vehicles);
  const equivalent = annualMonthlyEquivalent(vehicles);
  const suivant = nextVehiclePrice(vehicles);
  const factureHT = interval === "annual" ? annuel : mensuel;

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

      {/* Periodicite : un CHOIX D'AFFICHAGE, pas un achat. Ces deux cartes
          etaient auparavant des formulaires qui ouvraient Stripe au clic. */}
      <div className="mt-6 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Périodicité">
        <button
          type="button"
          role="radio"
          aria-checked={interval === "monthly"}
          onClick={() => setInterval("monthly")}
          className={`text-left rounded-xl border p-4 transition-colors ${
            interval === "monthly"
              ? "border-indigo-400 bg-indigo-50/60 ring-1 ring-indigo-200"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Mensuel</p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{formatEuros(mensuel)}</p>
          <p className="text-[11px] text-slate-500">par mois, HT</p>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={interval === "annual"}
          onClick={() => setInterval("annual")}
          className={`text-left rounded-xl border p-4 transition-colors ${
            interval === "annual"
              ? "border-indigo-400 bg-indigo-50/60 ring-1 ring-indigo-200"
              : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Annuel · 2 mois offerts
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{formatEuros(equivalent)}</p>
          <p className="text-[11px] text-slate-500">
            par mois, HT — soit {formatEuros(annuel)} HT facturés en une fois
          </p>
        </button>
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
          <tr>
            <td className="pt-3 font-semibold text-slate-700">
              Total HT
            </td>
            <td />
            <td className="pt-3 text-right font-semibold tabular-nums text-slate-900">
              {formatEurosCents(factureHT)}
            </td>
          </tr>
          <tr>
            <td className="pt-1 text-slate-600">TVA {VAT_PERCENT} %</td>
            <td />
            <td className="pt-1 text-right tabular-nums text-slate-600">{formatEurosCents(vatOf(factureHT))}</td>
          </tr>
          <tr>
            <td className="pt-2 font-semibold text-slate-700">
              {interval === "annual" ? "Facturé une fois par an, TTC" : "Facturé chaque mois, TTC"}
            </td>
            <td />
            <td className="pt-2 text-right font-black tabular-nums text-slate-900">
              {formatEurosCents(withVat(factureHT))}
            </td>
          </tr>
        </tbody>
      </table>

      <p className="mt-3 text-[11px] text-slate-500">
        Le {vehicles + 1}<sup>e</sup> véhicule vous coûterait {formatEuros(suivant)} HT de plus par mois.
      </p>

      <div className="mt-5">
        <CheckoutButton
          interval={interval}
          vehicles={vehicles}
          label={
            paid
              ? `Mettre à jour — ${vehicles} véhicule${vehicles > 1 ? "s" : ""}, ${interval === "annual" ? "annuel" : "mensuel"}`
              : `S'abonner — ${vehicles} véhicule${vehicles > 1 ? "s" : ""}, ${formatEurosCents(withVat(factureHT))} TTC ${interval === "annual" ? "par an" : "par mois"}`
          }
          className="w-full rounded-lg bg-indigo-600 text-white text-sm font-semibold px-4 py-2.5 hover:bg-indigo-700 disabled:opacity-50"
        />
        <p className="mt-2 text-[11px] text-slate-400 text-center">
          Vous serez redirigé vers le paiement sécurisé Stripe. Rien n&apos;est prélevé avant.
        </p>
      </div>
    </div>
  );
}
