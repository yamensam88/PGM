"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { EditAbsenceForm } from "@/components/forms/EditAbsenceForm";
import { EditPenaltyForm } from "@/components/forms/EditPenaltyForm";

/**
 * Modification d'une absence ou d'une penalite depuis la page RH.
 *
 * La fenetre etait posee directement dans la page, sans rien pour la refermer :
 * apres l'enregistrement elle restait ouverte, sans message, et le bouton
 * << Fermer >> ne faisait rien. On croyait que la modification avait echoue.
 */
export function EditEventDialog({ event, drivers }: { event: any; drivers: any[] }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const penalite = event.event_type === "sanction";
  const Formulaire = penalite ? EditPenaltyForm : EditAbsenceForm;

  // Les formulaires appellent onSuccess apres un enregistrement ET sur le bouton
  // << Fermer >> : seul le premier cas merite un message, d'ou onSaved.
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <button
            className={`text-slate-400 text-[11px] font-semibold underline decoration-transparent underline-offset-2 transition-all ${
              penalite ? "hover:text-red-500 hover:decoration-red-500/30" : "hover:text-blue-500 hover:decoration-blue-500/30"
            }`}
          />
        }
      >
        Modifier
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] bg-white border-slate-200 text-slate-800">
        <DialogHeader>
          <DialogTitle className={penalite ? "text-red-500" : "text-indigo-500"}>
            Modifier {penalite ? "la pénalité" : "l'événement"}
          </DialogTitle>
          <DialogDescription className="text-slate-500">Mettez à jour les informations enregistrées.</DialogDescription>
        </DialogHeader>
        <Formulaire
          event={event}
          drivers={drivers}
          onSuccess={() => setOpen(false)}
          onSaved={() => {
            toast.success("Modification enregistrée.");
            router.refresh();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
