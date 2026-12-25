"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CreateAbsenceForm } from "@/components/forms/CreateAbsenceForm";
import { CreatePenaltyForm } from "@/components/forms/CreatePenaltyForm";
import { Plus } from "lucide-react";
import { toast } from "sonner";

export function CreateAbsenceDialog({ drivers }: { drivers: any[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm" />}>
        Déclarer Absence / Maladie / Congés
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] bg-white border-slate-200 text-slate-800">
        <DialogHeader>
          <DialogTitle className="text-indigo-500">Nouvelle Déclaration RH</DialogTitle>
          <DialogDescription className="text-slate-500">
            Enregistrez une absence, un arrêt maladie ou la pose d'un congé payé pour un chauffeur.
          </DialogDescription>
        </DialogHeader>
        <div>
          <CreateAbsenceForm drivers={drivers} onSuccess={() => setOpen(false)} onSaved={() => toast.success("Événement RH enregistré avec succès.")} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CreatePenaltyDialog({ drivers }: { drivers: any[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" className="border-red-900/50 bg-red-950/20 text-red-500 hover:bg-red-900/40 hover:text-red-400" />}>
        Pénalité Client / Exploitation
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] bg-white border-slate-200 text-slate-800">
        <DialogHeader>
          <DialogTitle className="text-red-500">Pénalité Client / Exploitation</DialogTitle>
          <DialogDescription className="text-slate-500">
            Enregistrez une pénalité financière facturée à l'entreprise (ex: Amazon) due à une erreur ou une non-livraison du chauffeur.
          </DialogDescription>
        </DialogHeader>
        <div>
          <CreatePenaltyForm drivers={drivers} onSuccess={() => { setOpen(false); toast.success("Pénalité enregistrée avec succès."); }} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Le meme formulaire, depuis l'ecran Exploitation. */
export function PresenceAbsenceDialog({ drivers }: { drivers: any[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 bg-white hover:bg-zinc-100 text-zinc-900 border border-zinc-200 shadow-sm gap-2 dark:bg-slate-900 dark:hover:bg-slate-800 dark:border-slate-800 dark:text-zinc-50">
        <Plus className="h-4 w-4" />
        Présence / Absence
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] bg-white border-slate-200 text-slate-800">
        <DialogHeader>
          <DialogTitle className="text-indigo-500">Déclarer Présence / Absence</DialogTitle>
          <DialogDescription className="text-slate-500">
            Enregistrez une présence manuelle, une absence ou un arrêt pour un chauffeur.
          </DialogDescription>
        </DialogHeader>
        <CreateAbsenceForm drivers={drivers} onSuccess={() => setOpen(false)} onSaved={() => toast.success("Événement RH enregistré avec succès.")} />
      </DialogContent>
    </Dialog>
  );
}
