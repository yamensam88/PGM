"use client";

import { useState, useTransition } from "react";
import { updateHrSettings } from "@/lib/actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import type { HrSettings } from "@/lib/hr-settings";

function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{children}</div>;
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 pt-5 first:pt-0 border-t first:border-t-0 border-slate-200">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5 max-w-2xl leading-relaxed">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function Check({ name, defaultChecked, label, onChange }: { name: string; defaultChecked: boolean; label: string; onChange?: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
      <input
        id={name}
        name={name}
        type="checkbox"
        defaultChecked={defaultChecked}
        onChange={(e) => onChange?.(e.target.checked)}
        className="mt-0.5 w-4 h-4 accent-indigo-600"
      />
      <span className="leading-snug">{label}</span>
    </label>
  );
}

export function HrSettingsForm({ settings }: { settings: HrSettings }) {
  const [isPending, startTransition] = useTransition();
  const [bonusOn, setBonusOn] = useState(settings.bonusEnabled);
  const [sickLoss, setSickLoss] = useState(settings.bonusLostOnSickLeave);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await updateHrSettings(fd);
      if (res?.success) toast.success("Paramètres sociaux enregistrés.");
      else toast.error(res?.error || "Erreur lors de l'enregistrement.");
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Section
        title="Horaire de référence"
        hint="Sert de base à toute retenue pour absence. Une retenue n'est licite que si elle est strictement proportionnelle à la durée d'absence rapportée à cet horaire ; au-delà, c'est une sanction pécuniaire, interdite par l'article L1331-2 du Code du travail."
      >
        <Row>
          <div className="space-y-2">
            <Label htmlFor="monthlyReferenceHours">Heures mensuelles de référence</Label>
            <Input id="monthlyReferenceHours" name="monthlyReferenceHours" type="number" step="0.01" defaultValue={settings.monthlyReferenceHours} />
            <p className="text-[11px] text-slate-400">151,67 h pour un temps plein à 35 h hebdomadaires.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="dailyReferenceHours">Heures par journée travaillée</Label>
            <Input id="dailyReferenceHours" name="dailyReferenceHours" type="number" step="0.25" defaultValue={settings.dailyReferenceHours} />
          </div>
        </Row>
        <Row>
          <div className="space-y-2">
            <Label htmlFor="deductionMethod">Méthode de retenue</Label>
            <select
              id="deductionMethod"
              name="deductionMethod"
              defaultValue={settings.deductionMethod}
              className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="heures">Au prorata des heures de référence</option>
              <option value="jours_ouvres">Au prorata des jours ouvrés du mois</option>
              <option value="trentiemes">En trentièmes</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="collectiveAgreement">Convention collective applicable</Label>
            <Input id="collectiveAgreement" name="collectiveAgreement" defaultValue={settings.collectiveAgreement} placeholder="ex : Transports routiers (IDCC 0016)" />
          </div>
        </Row>
      </Section>

      <Section
        title="Congés payés"
        hint="Période de référence, acquisition et report. Sans plafond ni période, les soldes dérivent et la provision pour congés payés au bilan devient fausse."
      >
        <Row>
          <div className="space-y-2">
            <Label htmlFor="leavePeriodStartMonth">Début de période — mois</Label>
            <Input id="leavePeriodStartMonth" name="leavePeriodStartMonth" type="number" min={1} max={12} defaultValue={settings.leavePeriodStartMonth} />
            <p className="text-[11px] text-slate-400">6 = 1<sup>er</sup> juin, période de référence légale par défaut.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="leavePeriodStartDay">Début de période — jour</Label>
            <Input id="leavePeriodStartDay" name="leavePeriodStartDay" type="number" min={1} max={28} defaultValue={settings.leavePeriodStartDay} />
          </div>
        </Row>
        <Row>
          <div className="space-y-2">
            <Label htmlFor="leaveAccrualPerMonth">Acquisition par mois</Label>
            <Input id="leaveAccrualPerMonth" name="leaveAccrualPerMonth" type="number" step="0.01" defaultValue={settings.leaveAccrualPerMonth} />
            <p className="text-[11px] text-slate-400">2,08 en jours ouvrés · 2,5 en jours ouvrables.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="leaveUnit">Unité</Label>
            <select id="leaveUnit" name="leaveUnit" defaultValue={settings.leaveUnit} className="w-full h-9 rounded-md border border-slate-200 bg-white px-3 text-sm">
              <option value="ouvres">Jours ouvrés</option>
              <option value="ouvrables">Jours ouvrables</option>
            </select>
          </div>
        </Row>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Jours habituellement travaillés</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {[["Lundi", 1], ["Mardi", 2], ["Mercredi", 3], ["Jeudi", 4], ["Vendredi", 5], ["Samedi", 6], ["Dimanche", 0]].map(([label, j]) => (
              <Check key={j} name={`leaveDay${j}`} defaultChecked={settings.leaveWorkingDays.includes(Number(j))} label={String(label)} />
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            En jours ouvrés, seuls ces jours consomment un congé. En jours ouvrables, on compte toujours du lundi au samedi. Les jours fériés ne sont jamais décomptés.
          </p>
        </fieldset>
        <Row>
          <div className="space-y-2">
            <Label htmlFor="leaveAnnualCap">Plafond annuel (jours)</Label>
            <Input id="leaveAnnualCap" name="leaveAnnualCap" type="number" step="0.5" defaultValue={settings.leaveAnnualCap} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="leaveCarryOverCap">Plafond de report (jours)</Label>
            <Input id="leaveCarryOverCap" name="leaveCarryOverCap" type="number" step="0.5" defaultValue={settings.leaveCarryOverCap} />
          </div>
        </Row>
        <Check name="leaveCarryOverAllowed" defaultChecked={settings.leaveCarryOverAllowed} label="Autoriser le report des congés non pris sur la période suivante" />
      </Section>

      <Section
        title="Prime d'assiduité"
        hint="Désactivée par défaut. Une prime supprimée en fonction de l'assiduité doit reposer sur le contrat de travail, un accord d'entreprise ou la convention collective. Sans ce fondement, sa suppression est une sanction pécuniaire, interdite (art. L1331-2)."
      >
        <Check name="bonusEnabled" defaultChecked={settings.bonusEnabled} onChange={setBonusOn} label="Activer le suivi du droit à la prime d'assiduité" />

        {bonusOn && (
          <div className="space-y-4 pl-6 border-l-2 border-indigo-100">
            <div className="space-y-2">
              <Label htmlFor="bonusLegalBasis">Fondement écrit de la prime</Label>
              <Input id="bonusLegalBasis" name="bonusLegalBasis" defaultValue={settings.bonusLegalBasis} placeholder="ex : Accord d'entreprise du 12/03/2025, art. 4" />
              <p className="text-[11px] text-slate-400">Obligatoire. Ce texte s&apos;affiche à côté de chaque évaluation.</p>
            </div>
            <Row>
              <div className="space-y-2">
                <Label htmlFor="bonusMinPresenceDays">Jours de présence minimum</Label>
                <Input id="bonusMinPresenceDays" name="bonusMinPresenceDays" type="number" min={0} max={31} defaultValue={settings.bonusMinPresenceDays} />
              </div>
            </Row>
            <Check name="bonusLostOnUnjustifiedAbsence" defaultChecked={settings.bonusLostOnUnjustifiedAbsence} label="Une absence injustifiée fait perdre la prime" />
            <Check name="bonusLostOnSickLeave" defaultChecked={settings.bonusLostOnSickLeave} onChange={setSickLoss} label="Un arrêt maladie fait perdre la prime" />

            {sickLoss && (
              <div className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-800 leading-relaxed">
                  Viser spécifiquement l&apos;arrêt maladie, sans traiter les autres absences de la même
                  manière, constitue une discrimination fondée sur l&apos;état de santé
                  (art. L1132-1 du Code du travail), sanctionnée par la nullité de la mesure.
                  Faites valider ce paramétrage par votre conseil avant de l&apos;appliquer.
                </p>
              </div>
            )}
          </div>
        )}
      </Section>

      <div className="pt-2 flex items-center gap-3">
        <Button type="submit" disabled={isPending} className="bg-indigo-600 text-white hover:bg-indigo-700">
          {isPending ? "Enregistrement…" : "Enregistrer les paramètres sociaux"}
        </Button>
        <p className="text-[11px] text-slate-400">
          PGM produit des propositions de calcul, jamais un bulletin de paie.
        </p>
      </div>
    </form>
  );
}
