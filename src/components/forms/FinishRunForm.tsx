/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { finishRun } from "@/lib/actions";
import { ControlesSaisie } from "@/components/forms/ControlesSaisie";

interface FinishRunFormProps {
  runId: string;
  initialKmStart: number | null;
  /** Chargement de la tournee, porte par la tournee et non par ce formulaire. */
  packagesLoaded?: number | null;
}

export function FinishRunForm({ runId, initialKmStart, packagesLoaded = null }: FinishRunFormProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  // Les quantites sont suivies en etat pour pouvoir etre controlees PENDANT la
  // saisie. C'est toujours le FormData du formulaire qui part au serveur, et
  // c'est le serveur qui refuse : ceci ne fait que montrer, au bon moment.
  const [saisie, setSaisie] = useState({
    km_start: initialKmStart !== null ? String(initialKmStart) : "",
    km_end: "",
    advised_parcels_direct: "0",
    packages_returned: "0",
  });
  const maj = (champ: keyof typeof saisie) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setSaisie((s) => ({ ...s, [champ]: e.target.value }));

  const nb = (v: string) => (v === "" ? 0 : Number(v));
  const charges = packagesLoaded ?? 0;
  const livresEstimes = Math.max(
    0,
    charges - nb(saisie.advised_parcels_direct) - nb(saisie.packages_returned)
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (isPending) return;

    const formData = new FormData(e.currentTarget);
    
    startTransition(async () => {
       try {
         const result = await finishRun(formData);
         if (result.success) {
           router.push('/dispatch/dashboard');
           router.refresh();
         } else {
           setError(result.error || "Une erreur est survenue lors de la clôture.");
         }
       } catch (err: any) {
         setError(err.message || "Une erreur inattendue est survenue.");
       }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <h2 className="text-xl font-bold bg-gradient-to-r from-indigo-500 to-purple-500 bg-clip-text text-transparent">
        Clôturer la Tournée
      </h2>
      
      {/* Metrics Section */}
      <div className="grid grid-cols-2 gap-4 bg-zinc-50/5 p-4 rounded-xl border border-zinc-200/10 shadow-sm backdrop-blur-sm">
        <div className="space-y-2">
          <Label htmlFor="km_start">Kilométrage (Départ)</Label>
          <Input 
            id="km_start" 
            name="km_start" 
            type="number" 
            step="0.1" 
            required 
            value={saisie.km_start}
            onChange={maj("km_start")}
            placeholder="ex: 125000"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="km_end">Kilométrage (Fin)</Label>
          <Input 
            id="km_end" 
            name="km_end" 
            type="number" 
            step="0.1" 
            required 
            value={saisie.km_end}
            onChange={maj("km_end")}
            placeholder="ex: 125430"
          />
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="stops_done">Colis collectés</Label>
          <Input id="stops_done" name="stops_done" type="number" min="0" required defaultValue="0" />
          <p className="text-[11px] text-slate-400">Colis ramassés sur la tournée (facturés au tarif « collecte »).</p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="failed_stops">Stops Échoués</Label>
          <Input id="failed_stops" name="failed_stops" type="number" min="0" required defaultValue="0" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="advised_parcels_direct">Colis Directs Avisés</Label>
          <Input id="advised_parcels_direct" name="advised_parcels_direct" type="number" min="0" required value={saisie.advised_parcels_direct} onChange={maj("advised_parcels_direct")} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="advised_parcels_relay">Colis Relais Avisés</Label>
          <Input id="advised_parcels_relay" name="advised_parcels_relay" type="number" min="0" required defaultValue="0" />
        </div>

        <div className="space-y-2 col-span-2">
          <Label htmlFor="packages_returned">Colis Retournés (Dépôt)</Label>
          <Input id="packages_returned" name="packages_returned" type="number" min="0" required value={saisie.packages_returned} onChange={maj("packages_returned")} />
        </div>
      </div>

      {/* Fuel Section (Financial Entries) */}
      <div className="space-y-4 bg-white border-l-4 border-indigo-500 p-5 rounded-r-xl shadow-sm text-slate-800">
        <h3 className="font-semibold text-lg">Point Carburant (Optionnel)</h3>
        <p className="text-xs text-slate-500 mb-2">Les informations saisies ici impacteront directement la rentabilité journalière affichée pour la Direction.</p>
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fuel_liters" className="text-slate-600">Litres ajoutés</Label>
            <Input id="fuel_liters" name="fuel_liters" type="number" step="0.01" placeholder="ex: 25.5" className="bg-white border-slate-300 text-slate-900" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fuel_price" className="text-slate-600">Prix au litre à la pompe (€)</Label>
            <Input id="fuel_price" name="fuel_price" type="number" step="0.001" placeholder="ex: 1.850" className="bg-white border-slate-300 text-slate-900" />
          </div>
        </div>
        <div className="space-y-2 pt-3">
          <Label htmlFor="fuel_receipt" className="text-slate-600">Ticket / Reçu Gasoil (Photo)</Label>
          <Input 
             id="fuel_receipt" 
             name="fuel_receipt" 
             type="file" 
             accept="image/*,.pdf" 
             className="text-slate-500 bg-white border-slate-300 file:bg-indigo-600 file:text-white file:border-0 file:rounded-md file:px-4 file:py-1 file:mr-4 hover:file:bg-indigo-700 cursor-pointer" 
          />
        </div>
      </div>

      {/* Media & Notes Section */}
      <div className="space-y-4">
         <div className="space-y-2">
          <Label htmlFor="return_notes">Remarques (état du véhicule, pannes, casses...)</Label>
          <Textarea id="return_notes" name="return_notes" placeholder="Observations, entretiens à prévoir, incidents..." />
        </div>
        
        <div className="space-y-2">
          <Label htmlFor="proof_of_return_photo_url">Photo Fiche Retour (URL locale provisoire)</Label>
          <Input id="proof_of_return_photo_url" name="proof_of_return_photo_url" type="text" placeholder="/placeholder-return.jpg" />
        </div>
      </div>

      <input type="hidden" name="runId" value={runId} />

      {/* Ce que la tournee va facturer, et ce qui cloche, avant d'envoyer. */}
      {charges > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <div className="flex items-baseline justify-between">
            <span className="text-slate-500">Colis chargés</span>
            <span className="font-mono font-semibold tabular-nums">{charges}</span>
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-slate-500">Livrés en direct (calculé)</span>
            <span className="font-mono font-semibold tabular-nums">{livresEstimes}</span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Chargés moins avisés moins retours. Les colis relais se facturent à part, ils ne
            sont pas pris sur ce chargement.
          </p>
        </div>
      )}

      <ControlesSaisie
        entry={{
          km_start: saisie.km_start === "" ? null : Number(saisie.km_start),
          km_end: saisie.km_end === "" ? null : Number(saisie.km_end),
          packages_loaded: charges,
          packages_delivered: livresEstimes,
          packages_advised: nb(saisie.advised_parcels_direct),
          packages_returned: nb(saisie.packages_returned),
        }}
      />

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      <Button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-700 text-white" disabled={isPending}>
        {isPending ? "Validation en cours..." : "Terminer et Valider"}
      </Button>
    </form>
  );
}
