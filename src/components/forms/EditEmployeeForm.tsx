"use client";

import { useTransition, useState } from "react";
import { averageWorkingDaysPerMonth } from "@/lib/calendar";
import { updateEmployee } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

export function EditEmployeeForm({ employee, onSuccess }: { employee: any, onSuccess?: () => void }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>(employee.status || "active");
  const [payMode, setPayMode] = useState<string>((employee as any).pay_mode || "daily");
  const [workerType, setWorkerType] = useState<string>((employee as any).worker_type || "salarie");

  // Meme unite qu'a la creation : on saisit un COUT MENSUEL, le journalier en est deduit.
  // Auparavant cet ecran demandait directement un cout journalier, pre-rempli avec la
  // valeur derivee et accompagne d'un exemple a 150 EUR : saisir 3 500 (le mensuel) y
  // multipliait le cout du chauffeur par 25 sans le moindre avertissement.
  const avgDaysPerMonth = averageWorkingDaysPerMonth();
  const initialDaily = Number((employee as any).daily_base_cost || 0);
  const [monthlyCost, setMonthlyCost] = useState<string>(
    initialDaily > 0 ? (initialDaily * avgDaysPerMonth).toFixed(2) : ""
  );
  const calculatedDailyCost =
    monthlyCost && !isNaN(Number(monthlyCost)) ? (Number(monthlyCost) / avgDaysPerMonth).toFixed(2) : "0.00";

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (isPending) return;

    const formData = new FormData(e.currentTarget);
    formData.append("driverId", employee.id);

    startTransition(async () => {
      try {
        const result = await updateEmployee(formData);
        if (result.success) {
          if (onSuccess) onSuccess();
        } else {
          setError((result as any).error || "Erreur lors de la mise à jour.");
        }
      } catch (err: any) {
        setError(err.message || "Erreur inattendue.");
      }
    });
  };

  const formattedHireDate = employee.hire_date ? new Date(employee.hire_date).toISOString().split('T')[0] : '';
  const initialJobTitle = employee.job_title || "Chauffeur";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="firstName" className="text-[13px] font-medium text-slate-600">Prénom *</Label>
          <Input id="firstName" name="firstName" defaultValue={employee.first_name} required className="bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="lastName" className="text-[13px] font-medium text-slate-600">Nom *</Label>
          <Input id="lastName" name="lastName" defaultValue={employee.last_name} required className="bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
           <Label htmlFor="email" className="text-[13px] font-medium text-slate-600">Email / Identifiant</Label>
           <Input id="email" name="email" type="text" defaultValue={employee.email || ''} className="bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600" />
        </div>
        <div className="space-y-2">
           <Label htmlFor="phone" className="text-[13px] font-medium text-slate-600">Téléphone</Label>
           <Input id="phone" name="phone" type="tel" defaultValue={employee.phone || ''} className="bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="jobTitle" className="text-[13px] font-medium text-slate-600">Poste *</Label>
          <Select name="jobTitle" defaultValue={initialJobTitle} required>
             <SelectTrigger className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600">
                <SelectValue placeholder="Sélectionner le poste" />
             </SelectTrigger>
             <SelectContent className="bg-white border-slate-200 text-slate-700">
                <SelectItem value="Chauffeur">Chauffeur (Accès App Driver)</SelectItem>
                <SelectItem value="Exploitant">Exploitant</SelectItem>
                <SelectItem value="Gestionnaire de flotte">Gestionnaire de flotte</SelectItem>
                <SelectItem value="Chef de quai">Chef de quai</SelectItem>
                <SelectItem value="Ressources Humaines">Ressources Humaines</SelectItem>
                <SelectItem value="Assistant Administratif">Assistant Administratif</SelectItem>
             </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="employmentType" className="text-[13px] font-medium text-slate-600">Nature du contrat *</Label>
          <Select name="employmentType" defaultValue={employee.employment_type || "CDI"} required>
             <SelectTrigger className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600">
                <SelectValue placeholder="Type" />
             </SelectTrigger>
             <SelectContent className="bg-white border-slate-200 text-slate-700">
                <SelectItem value="CDI">CDI</SelectItem>
                <SelectItem value="CDD">CDD</SelectItem>
                <SelectItem value="Interim">Intérim</SelectItem>
                <SelectItem value="Apprentissage">Apprentissage</SelectItem>
                <SelectItem value="Sous-traitant">Sous-traitant</SelectItem>
             </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="workerType" className="text-[13px] font-medium text-slate-600">Statut du chauffeur *</Label>
        <Select name="workerType" value={workerType} onValueChange={(v) => setWorkerType(v || "salarie")} required>
           <SelectTrigger className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600">
              <SelectValue placeholder="Statut" />
           </SelectTrigger>
           <SelectContent className="bg-white border-slate-200 text-slate-700">
              <SelectItem value="salarie">Salarié</SelectItem>
              <SelectItem value="independant">Indépendant (auto-entrepreneur)</SelectItem>
           </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="payMode" className="text-[13px] font-medium text-slate-600">Mode de rémunération *</Label>
        <Select name="payMode" value={payMode} onValueChange={(v) => setPayMode(v || "daily")} required>
           <SelectTrigger className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600">
              <SelectValue placeholder="Mode" />
           </SelectTrigger>
           <SelectContent className="bg-white border-slate-200 text-slate-700">
              <SelectItem value="daily">Forfait journalier</SelectItem>
              <SelectItem value="per_package">Au colis livré</SelectItem>
           </SelectContent>
        </Select>
      </div>
      {payMode === "daily" && workerType === "salarie" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="monthlyCost" className="text-[13px] font-medium text-indigo-600">Coût global / mois complet (€) *</Label>
            <p className="text-[11px] text-slate-500">Coût total pour l&apos;entreprise, charges comprises.</p>
            <Input id="monthlyCost" name="monthlyCost" type="number" step="0.01" value={monthlyCost} onChange={(e) => setMonthlyCost(e.target.value)} required className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-indigo-600" placeholder="ex: 3500.00" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dailyCost" className="text-[13px] font-medium text-slate-600">Coût journalier déduit ({avgDaysPerMonth.toFixed(1)} jrs/mois)</Label>
            <p className="text-[11px] text-slate-500">Valeur appliquée à la rentabilité par tournée.</p>
            <Input id="dailyCost" name="dailyCost" type="number" step="0.01" readOnly value={calculatedDailyCost} className="w-full bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed font-semibold" />
          </div>
        </div>
      )}

      {payMode === "daily" && workerType === "independant" && (
        <div className="space-y-2">
          <Label htmlFor="dailyCost" className="text-[13px] font-medium text-indigo-600">Montant du forfait journalier (€) *</Label>
          <p className="text-[11px] text-slate-500">Payé au jour de présence. Aucune charge, aucun coût à l&apos;arrêt.</p>
          <Input id="dailyCost" name="dailyCost" type="number" step="0.01" defaultValue={(employee as any).daily_base_cost || ''} required className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-indigo-600" placeholder="ex: 150.00" />
        </div>
      )}
      {payMode === "per_package" && (
        <div className="space-y-2">
          <Label htmlFor="costPerPackage" className="text-[13px] font-medium text-emerald-600">Tarif par colis livré (€) *</Label>
          <Input id="costPerPackage" name="costPerPackage" type="number" step="0.01" defaultValue={(employee as any).cost_per_package || ''} required className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-emerald-600" placeholder="ex: 0.85" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
         <div className="space-y-2">
            <Label htmlFor="hireDate" className="text-[13px] font-medium text-slate-600">Date d'entrée *</Label>
            <Input id="hireDate" name="hireDate" type="date" defaultValue={formattedHireDate} required className="w-full bg-white border-slate-200 text-slate-700 focus-visible:ring-zinc-600" />
         </div>
         <div className="space-y-2">
            <Label htmlFor="status" className="text-[13px] font-medium text-slate-600">Statut *</Label>
            <Select name="status" value={status} onValueChange={(v) => setStatus(v || "active")} required>
               <SelectTrigger className={`w-full bg-white border-slate-200 focus-visible:ring-zinc-600 ${status === "active" ? "text-emerald-600 font-semibold" : "text-slate-500 font-semibold"}`}>
                  <SelectValue placeholder="Statut" />
               </SelectTrigger>
               <SelectContent className="bg-white border-slate-200 text-slate-700">
                  <SelectItem value="active" className="text-emerald-600 font-medium">Actif (En poste)</SelectItem>
                  <SelectItem value="inactive" className="text-slate-600 font-medium">Archivé (A quitté l'entreprise)</SelectItem>
               </SelectContent>
            </Select>
         </div>
      </div>

      {status === "inactive" && (
         <div className="space-y-4 p-5 mt-4 border border-slate-200 bg-slate-50/50 rounded-xl">
            <h4 className="text-[13px] font-semibold text-slate-700">Détails de sortie</h4>
            <div className="grid grid-cols-2 gap-4">
               <div className="space-y-2">
                  <Label htmlFor="departureDate" className="text-[11px] font-medium text-slate-500 uppercase">Date de sortie *</Label>
                  <Input id="departureDate" name="departureDate" type="date" defaultValue={employee.departure_date ? new Date(employee.departure_date).toISOString().split('T')[0] : ''} required className="bg-white border-slate-200" />
               </div>
               <div className="space-y-2">
                  <Label htmlFor="departureReason" className="text-[11px] font-medium text-slate-500 uppercase">Motif principal *</Label>
                  <Select name="departureReason" defaultValue={employee.departure_reason || "Demission"} required>
                     <SelectTrigger className="w-full bg-white border-slate-200">
                        <SelectValue placeholder="Choisir le motif" />
                     </SelectTrigger>
                     <SelectContent className="bg-white border-slate-200">
                        <SelectItem value="Demission">Démission</SelectItem>
                        <SelectItem value="Licenciement simple">Licenciement (Simple)</SelectItem>
                        <SelectItem value="Licenciement pour faute legere">Licenciement (Faute légère)</SelectItem>
                        <SelectItem value="Licenciement pour faute grave">Licenciement (Faute grave/lourde)</SelectItem>
                        <SelectItem value="Fin de CDD / Contrat">Fin de contrat / CDD</SelectItem>
                        <SelectItem value="Rupture conventionnelle">Rupture conventionnelle</SelectItem>
                        <SelectItem value="Autre">Autre</SelectItem>
                     </SelectContent>
                  </Select>
               </div>
            </div>
            <div className="space-y-2">
               <Label htmlFor="departureComments" className="text-[11px] font-medium text-slate-500 uppercase">Commentaires / Informations supplémentaires</Label>
               <Input id="departureComments" name="departureComments" type="text" placeholder="Causes spécifiques, notes internes, etc." defaultValue={employee.departure_comments || ''} className="bg-white border-slate-200" />
            </div>
         </div>
      )}

      <div className="space-y-4 p-5 mt-4 border border-slate-200 bg-emerald-50/50 rounded-xl">
         <h4 className="text-[13px] font-semibold text-slate-700">Mise à jour des compteurs</h4>
         <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div className="space-y-2">
               <Label htmlFor="paidLeaveBalance" className="text-[11px] font-medium text-slate-500 uppercase">Congés Payés (Solde)</Label>
               <Input id="paidLeaveBalance" name="paidLeaveBalance" type="number" step="0.5" defaultValue={employee.paid_leave_balance || "0"} className="bg-white border-slate-200 text-slate-700" />
            </div>
            <div className="space-y-2">
               <Label htmlFor="paidLeaveReferenceDate" className="text-[11px] font-medium text-slate-500 uppercase">Date de référence du solde</Label>
               <Input id="paidLeaveReferenceDate" name="paidLeaveReferenceDate" type="date" defaultValue={employee.paid_leave_reference_date ? new Date(employee.paid_leave_reference_date).toISOString().split('T')[0] : ''} className="bg-white border-slate-200 text-slate-700" title="Date à partir de laquelle les 2,08j / mois s'accumulent" />
            </div>
            <div className="space-y-2">
               <Label htmlFor="justifiedAbsences" className="text-[11px] font-medium text-slate-500 uppercase">Abs. Justifiées</Label>
               <Input id="justifiedAbsences" name="justifiedAbsences" type="number" step="0.5" defaultValue={employee.justified_absences || "0"} className="bg-white border-slate-200 text-slate-700" />
            </div>
            <div className="space-y-2">
               <Label htmlFor="unjustifiedAbsences" className="text-[11px] font-medium text-slate-500 uppercase">Abs. Injustifiées</Label>
               <Input id="unjustifiedAbsences" name="unjustifiedAbsences" type="number" step="0.5" defaultValue={employee.unjustified_absences || "0"} className="bg-white border-slate-200 text-slate-700" />
            </div>
         </div>
      </div>

      {error && <div className="text-red-500 text-[13px] font-medium bg-red-50 p-3 rounded-md border border-red-100">{error}</div>}

      <div className="pt-2">
        <Button disabled={isPending} type="submit" className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium shadow-sm">
          {isPending ? "Mise à jour en cours..." : "Enregistrer les modifications"}
        </Button>
      </div>
    </form>
  );
}
