"use client";

import { useTransition, useState } from "react";
import { recordDriverAbsence } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface CreateAbsenceFormProps {
  drivers: { id: string; first_name: string; last_name: string }[];
  onSuccess?: () => void;
  /** Appele seulement apres un enregistrement reussi. */
  onSaved?: () => void;
}

export function CreateAbsenceForm({ drivers, onSuccess, onSaved }: CreateAbsenceFormProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Le serveur a trouve des tournees sur la periode : on previent, et le
  // bouton d'envoi devient une confirmation explicite.
  const [aConfirmer, setAConfirmer] = useState(false);
  const [debut, setDebut] = useState<string>(new Date().toISOString().split('T')[0]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (isPending) return;

    const formData = new FormData(e.currentTarget);
    if (aConfirmer) formData.set("confirmer_tournees", "oui");

    startTransition(async () => {
      try {
        const result = await recordDriverAbsence(formData);
        if (result.success) {
          if (onSaved) onSaved();
          if (onSuccess) onSuccess();
        } else {
          setAConfirmer(Boolean((result as any).aConfirmer));
          setError((result as any).error || "Erreur lors de l'enregistrement.");
        }
      } catch (err: any) {
        setError(err.message || "Erreur inattendue.");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} onChange={() => { if (aConfirmer) { setAConfirmer(false); setError(null); } }} className="grid gap-5 py-4">
      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="driver_id" className="text-right font-medium text-slate-600 text-[13px]">Chauffeur <span className="text-red-500">*</span></Label>
        <select 
          id="driver_id" 
          name="driver_id" 
          required 
          className="col-span-3 flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-zinc-600 transition-colors"
        >
          <option value="" disabled selected>Sélectionnez un chauffeur</option>
          {drivers.map(driver => (
            <option key={driver.id} value={driver.id}>
              {driver.first_name} {driver.last_name}
            </option>
          ))}
        </select>
      </div>
      
      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="event_type" className="text-right font-medium text-slate-600 text-[13px]">Type <span className="text-red-500">*</span></Label>
        <select 
          id="event_type" 
          name="event_type" 
          required 
          className="col-span-3 flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700 focus:outline-none focus:ring-1 focus:ring-zinc-600 transition-colors"
        >
          <option value="presence">Présence (non affecté / en base)</option>
          <option value="sick_leave">Arrêt Maladie</option>
          <option value="vacation">Congés Payés</option>
          <option value="absence">Absence Injustifiée</option>
        </select>
      </div>

      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="start_date" className="text-right font-medium text-slate-600 text-[13px]">Du <span className="text-red-500">*</span></Label>
        <Input id="start_date" name="start_date" type="date" required value={debut} onChange={(e) => setDebut(e.target.value)} className="col-span-3 bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600 [color-scheme:dark]" />
      </div>

      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="end_date" className="text-right font-medium text-slate-600 text-[13px]">Au <span className="text-red-500">*</span></Label>
        <Input id="end_date" name="end_date" type="date" required min={debut} className="col-span-3 bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600 [color-scheme:dark]" />
      </div>

      <div className="grid grid-cols-4 items-start gap-4">
        <Label htmlFor="notes" className="text-right font-medium mt-2 text-slate-600 text-[13px]">Notes</Label>
        <Textarea 
          id="notes" 
          name="notes" 
          placeholder="Détails supplémentaires..." 
          className="col-span-3 min-h-[80px] bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600 placeholder:text-zinc-600" 
        />
      </div>

      {error && (
        <div className="p-3 bg-red-500/10 text-red-400 border border-red-500/20 rounded-md text-[13px] mt-2 font-medium">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-3 mt-4">
        <Button 
          type="button" 
          variant="outline" 
          onClick={() => { if(onSuccess) onSuccess() }}
          disabled={isPending}
          className="border-slate-200 bg-transparent text-slate-600 hover:bg-white hover:text-slate-900"
        >
          Annuler
        </Button>
        <Button type="submit" disabled={isPending} className="bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm shadow-indigo-900/20">
          {isPending ? "Enregistrement..." : aConfirmer ? "Enregistrer quand même" : "Déclarer l'événement"}
        </Button>
      </div>
    </form>
  );
}
