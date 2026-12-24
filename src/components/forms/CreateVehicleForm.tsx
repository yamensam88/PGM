"use client";

import { useTransition, useState } from "react";
import { addVehicle } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ExtensionFlotteDialog } from "@/components/billing/ExtensionFlotteDialog";

interface CreateVehicleFormProps {
  onSuccess?: () => void;
}

export function CreateVehicleForm({ onSuccess }: CreateVehicleFormProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ownershipType, setOwnershipType] = useState<string>("owned");
  // Quand le plafond de flotte refuse le vehicule, on n'affiche pas un message
  // d'erreur de plus : on ouvre l'ecran qui permet d'etendre et de payer.
  const [quota, setQuota] = useState<{
    couverts: number | null;
    actifs: number;
    statut: "essai" | "payant" | "inconnu" | "ferme";
  } | null>(null);
  const [donnees, setDonnees] = useState<FormData | null>(null);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (isPending) return;

    const formData = new FormData(e.currentTarget);

    // Safety Net: Anomaly Detection for Delegation
    const rent = Number(formData.get("rental_monthly_cost")) || 0;
    const fixed = Number(formData.get("fixed_monthly_cost")) || 0;
    const insurance = Number(formData.get("insurance_monthly_cost")) || 0;
    const totalCost = ownershipType === 'rented' ? rent : fixed;
    const category = String(formData.get("category") || "").toLowerCase();

    if (totalCost > 2500) {
       if (!window.confirm(`⚠️ ATTENTION : Le coût mensuel saisi est extrêmement élevé (${totalCost} €). Êtes-vous certain de cette valeur pour la rentabilité ?`)) return;
    } else if (totalCost > 1000 && (category.includes('kangoo') || category.includes('3m3') || category.includes('clio') || category.includes('caddy'))) {
       if (!window.confirm(`⚠️ ANOMALIE DÉTECTÉE : Un loyer de ${totalCost} € semble très excessif pour un petit utilitaire (${formData.get("category")}). Voulez-vous vraiment enregistrer cette saisie ?`)) return;
    }

    if (insurance > 500) {
       if (!window.confirm(`⚠️ ATTENTION : L'assurance mensuelle (${insurance} €) est très au-dessus des standards. Confirmer ?`)) return;
    }

    envoyer(formData);
  };

  const envoyer = (formData: FormData) => {
    startTransition(async () => {
      try {
        const result = await addVehicle(formData);
        if (result.success) {
          setQuota(null);
          if (onSuccess) onSuccess();
          return;
        }
        const refus = (result as { quotaFlotte?: typeof quota }).quotaFlotte;
        if (refus) {
          // On garde la saisie : apres l'extension, le vehicule est enregistre
          // sans avoir a tout retaper.
          setDonnees(formData);
          setQuota(refus);
          setError(null);
          return;
        }
        setError((result as any).error || "Erreur lors de l'enregistrement.");
      } catch (err: any) {
        setError(err.message || "Erreur inattendue.");
      }
    });
  };

  return (
    <>
    {quota && (
      <ExtensionFlotteDialog
        couverts={quota.couverts}
        actifs={quota.actifs}
        statut={quota.statut}
        onClose={() => setQuota(null)}
        onEtendu={() => {
          // L'abonnement couvre desormais le vehicule : on le reenregistre.
          setQuota(null);
          if (donnees) envoyer(donnees);
        }}
      />
    )}
    <form onSubmit={handleSubmit} className="grid gap-4 py-4">
      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="plate_number" className="text-right">Plaque</Label>
        <Input id="plate_number" name="plate_number" required placeholder="AB-123-CD" className="col-span-3" />
      </div>
      
      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="category" className="text-right">Catégorie</Label>
        <Input id="category" name="category" placeholder="Utilitaire 12m3" className="col-span-3" />
      </div>

      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="current_km" className="text-right">Kilométrage</Label>
        <Input id="current_km" name="current_km" type="number" placeholder="Ex: 154000" className="col-span-3" />
      </div>

      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="ownership_type" className="text-right">Propriété</Label>
        <select 
          id="ownership_type" 
          name="ownership_type" 
          required 
          value={ownershipType}
          onChange={(e) => setOwnershipType(e.target.value)}
          className="col-span-3 flex h-10 w-full items-center justify-between rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm ring-offset-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-200 dark:bg-[#f8f9fc] dark:ring-offset-zinc-950 dark:placeholder:text-slate-500 dark:focus:ring-zinc-300"
        >
           <option value="owned">En Propre (Acheté)</option>
           <option value="rented">Locatier (Loué)</option>
        </select>
      </div>

      {ownershipType === 'rented' && (
        <div className="grid grid-cols-4 items-center gap-4">
          <Label htmlFor="lessor_name" className="text-right">Nom Locatier</Label>
          <Input id="lessor_name" name="lessor_name" required placeholder="Ex: Fraikin, Hertz..." className="col-span-3" />
        </div>
      )}

      {ownershipType === 'owned' && (
        <>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="fixed_monthly_cost" className="text-right">Coût Fixe / Mensualité (€)</Label>
            <Input id="fixed_monthly_cost" name="fixed_monthly_cost" type="number" step="0.01" defaultValue={0} className="col-span-3" />
          </div>
          {/* fix P0-10: champ coût kilométrique interne (€/km) — lu par addVehicle via formData.get("internal_cost_per_km") */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="internal_cost_per_km" className="text-right">Coût kilométrique interne (€/km)</Label>
            <Input id="internal_cost_per_km" name="internal_cost_per_km" type="number" step="0.01" defaultValue={0} placeholder="Ex: 0.25" className="col-span-3" />
          </div>
        </>
      )}

      {ownershipType === 'rented' && (
        <>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="rental_monthly_cost" className="text-right">Loyer Mensuel (€)</Label>
            <Input id="rental_monthly_cost" name="rental_monthly_cost" type="number" step="0.01" defaultValue={0} required className="col-span-3" />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="monthly_km_limit" className="text-right">Limite KM / Mois</Label>
            <Input id="monthly_km_limit" name="monthly_km_limit" type="number" placeholder="ex: 4000" className="col-span-3" />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="extra_km_cost" className="text-right">Pénalité par KM supp. (€)</Label>
            <Input id="extra_km_cost" name="extra_km_cost" type="number" step="0.01" defaultValue={0.18} className="col-span-3" />
          </div>
        </>
      )}

      <div className="grid grid-cols-4 items-center gap-4">
        <Label htmlFor="insurance_monthly_cost" className="text-right">Assurance Mensuelle (€)</Label>
        <Input id="insurance_monthly_cost" name="insurance_monthly_cost" type="number" step="0.01" defaultValue={0} className="col-span-3" />
      </div>

      {error && (
        <div className="p-3 bg-red-50 text-red-600 border border-red-200 rounded-md text-sm mt-2">
          {error}
        </div>
      )}

      <div className="flex justify-end gap-3 mt-4">
        <Button type="submit" disabled={isPending} className="bg-indigo-600 text-white hover:bg-indigo-700">
          {isPending ? "Enregistrement..." : "Enregistrer"}
        </Button>
      </div>
    </form>
    </>
  );
}
