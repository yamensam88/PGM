"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ArrowRight, Minus, Plus } from "lucide-react";
import { TRIAL_DURATION_DAYS } from "@/lib/plans";
import {
  PRICING_BANDS,
  priceBreakdown,
  annualMonthlyEquivalent,
  annualPriceForVehicles,
  nextVehiclePrice,
  formatEuros,
} from "@/lib/pricing";

/**
 * Tarifs : une offre unique, facturee au vehicule, degressive par tranche.
 *
 * L'ancienne grille a trois paliers creait une marche de +151 % entre 5 et 6
 * vehicules (99 EUR puis 249 EUR) : elle frappait le sous-traitant le plus
 * fragile. Ici le visiteur regle le nombre de vehicules et voit son prix.
 */

const INCLUDED = [
  "Tableau de bord Direction, coût de revient et marge nette",
  "Exploitation : tournées, chauffeurs, véhicules, carburant",
  "Simulateur d'appel d'offres et prix au point mort",
  "Diagnostic de marge poste par poste",
  "Recommandations chiffrées",
  "Module RH : présences, absences, congés",
  "Reprise rétroactive de votre historique",
  "Multi-utilisateurs et gestion des rôles",
];

const MAX_SLIDER = 60;

export function PricingSection() {
  const [annual, setAnnual] = useState(true);
  const [vehicles, setVehicles] = useState(8);

  const breakdown = priceBreakdown(vehicles);
  const monthly = breakdown.monthlyTotal;
  const displayed = annual ? annualMonthlyEquivalent(vehicles) : monthly;
  const yearly = annualPriceForVehicles(vehicles);
  const next = nextVehiclePrice(vehicles);

  const step = (delta: number) =>
    setVehicles((v) => Math.min(MAX_SLIDER, Math.max(1, v + delta)));

  return (
    <section id="tarifs" className="max-w-6xl mx-auto px-6 mb-40 scroll-mt-24">
      <div className="text-center mb-12">
        <span className="inline-block mb-6 rounded-full bg-white/5 text-indigo-400 border border-indigo-500/20 px-4 py-1.5 font-mono tracking-widest text-[10px] uppercase">
          Tarifs
        </span>
        <h2 className="text-4xl md:text-6xl font-black tracking-tighter text-white leading-[1.05] mb-5">
          Vous payez vos véhicules.<br className="sm:hidden" />{" "}
          <span className="text-indigo-400">Rien d&apos;autre.</span>
        </h2>
        <p className="text-zinc-400 max-w-2xl mx-auto font-light text-lg">
          Une seule offre, toutes les fonctions incluses. Pas de palier à franchir :
          chaque véhicule supplémentaire coûte moins cher que le précédent.
        </p>

        <div className="mt-10 inline-flex items-center gap-3 rounded-full border border-white/10 bg-white/5 p-1.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setAnnual(false)}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all ${!annual ? "bg-white text-zinc-950" : "text-zinc-400 hover:text-white"}`}
          >
            Mensuel
          </button>
          <button
            type="button"
            onClick={() => setAnnual(true)}
            className={`px-5 py-2 rounded-full text-sm font-semibold transition-all flex items-center gap-2 ${annual ? "bg-white text-zinc-950" : "text-zinc-400 hover:text-white"}`}
          >
            Annuel
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${annual ? "bg-indigo-600 text-white" : "bg-indigo-500/15 text-indigo-400"}`}>
              2 mois offerts
            </span>
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-6 items-start">
        {/* Calculateur */}
        <div className="lg:col-span-3 rounded-3xl border border-indigo-500/40 bg-gradient-to-b from-indigo-500/10 to-zinc-900/40 p-8 shadow-[0_0_60px_-15px_rgba(99,102,241,0.4)]">
          <label htmlFor="pricing-vehicles" className="block text-[10px] font-bold uppercase tracking-widest text-zinc-500">
            Votre flotte
          </label>

          <div className="mt-3 flex items-center gap-4">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Retirer un véhicule"
              className="h-10 w-10 shrink-0 rounded-full border border-white/10 bg-white/5 text-white flex items-center justify-center hover:bg-white/10 transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
            <div className="flex items-end gap-2">
              <span className="text-5xl font-black tracking-tighter text-white tabular-nums">{vehicles}</span>
              <span className="mb-1.5 text-sm text-zinc-500">
                véhicule{vehicles > 1 ? "s" : ""}
                {vehicles === MAX_SLIDER ? " ou plus" : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Ajouter un véhicule"
              className="h-10 w-10 shrink-0 rounded-full border border-white/10 bg-white/5 text-white flex items-center justify-center hover:bg-white/10 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <input
            id="pricing-vehicles"
            type="range"
            min={1}
            max={MAX_SLIDER}
            value={vehicles}
            onChange={(e) => setVehicles(Number(e.target.value))}
            className="mt-6 w-full accent-indigo-500"
          />

          <div className="mt-8 border-t border-white/10 pt-6">
            <div className="flex items-end gap-2">
              <span className="text-6xl font-black tracking-tighter text-white tabular-nums">{displayed}€</span>
              <span className="mb-2 text-sm text-zinc-500">/ mois</span>
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              {annual
                ? `soit ${formatEuros(yearly)} par an, facturés annuellement (deux mois offerts)`
                : "facturé mensuellement, sans engagement"}
              {" · "}
              {formatEuros(breakdown.effectiveUnitPrice)} par véhicule en moyenne
            </p>

            <dl className="mt-6 space-y-1.5 text-sm">
              {breakdown.lines.map((line) => (
                <div key={line.label} className="flex justify-between gap-4 text-zinc-400">
                  <dt>
                    {line.label}{" "}
                    <span className="text-zinc-600">
                      ({line.count} × {line.unitPrice} €)
                    </span>
                  </dt>
                  <dd className="tabular-nums text-zinc-300">{formatEuros(line.subtotal)}</dd>
                </div>
              ))}
              <div
                className={`flex justify-between gap-4 border-t border-white/10 pt-2 ${annual ? "text-zinc-400" : "font-semibold text-white"}`}
              >
                <dt>Total mensuel HT</dt>
                <dd className="tabular-nums">{formatEuros(monthly)}</dd>
              </div>
              {annual && (
                <>
                  <div className="flex justify-between gap-4 text-indigo-300/80">
                    <dt>Remise annuelle</dt>
                    <dd className="tabular-nums">− 2 mois (−17 %)</dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-white/10 pt-2 font-semibold text-white">
                    <dt>Facturé, par mois</dt>
                    <dd className="tabular-nums">{formatEuros(displayed)}</dd>
                  </div>
                </>
              )}
            </dl>

            <p className="mt-4 text-xs text-indigo-300/80">
              Le {vehicles + 1}
              <sup>e</sup> véhicule vous coûtera {formatEuros(next)} par mois.
            </p>
          </div>

          <Link
            href="/register"
            className="group mt-8 flex h-12 items-center justify-center gap-2 rounded-full bg-white text-zinc-950 text-sm font-bold transition-all hover:bg-zinc-200 shadow-[0_0_40px_-12px_rgba(99,102,241,0.6)]"
          >
            Démarrer l&apos;essai — {TRIAL_DURATION_DAYS} jours, sans carte bancaire
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

        {/* Ce qui est inclus + bareme */}
        <div className="lg:col-span-2 rounded-3xl border border-white/5 bg-zinc-900/40 p-8">
          <h3 className="text-xl font-bold text-white">Tout est inclus</h3>
          <p className="mt-1 text-sm text-zinc-500">
            Quelle que soit la taille de votre flotte. Aucune fonction réservée.
          </p>

          <ul className="mt-6 space-y-3 text-sm">
            {INCLUDED.map((f) => (
              <li key={f} className="flex gap-3 text-zinc-400">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <div className="mt-8 border-t border-white/10 pt-6">
            <h4 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              Le barème
            </h4>
            <ul className="mt-3 space-y-2 text-sm">
              {PRICING_BANDS.map((band, i) => {
                const from = i === 0 ? 1 : (PRICING_BANDS[i - 1].upTo as number) + 1;
                const label = Number.isFinite(band.upTo)
                  ? `Véhicules ${from} à ${band.upTo}`
                  : `Véhicules ${from} et au-delà`;
                return (
                  <li key={label} className="flex justify-between gap-4 text-zinc-400">
                    <span>{label}</span>
                    <span className="tabular-nums font-semibold text-white">{band.unitPrice} € / mois</span>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-zinc-600">
              Tarification par tranche : ajouter un véhicule ne change jamais le prix
              des véhicules précédents.
            </p>
          </div>
        </div>
      </div>

      <p className="mt-8 text-center text-xs text-zinc-600 font-mono tracking-wide">
        Tous les prix sont en euros HT. Hébergement européen · Données privées, jamais revendues.
      </p>
    </section>
  );
}
