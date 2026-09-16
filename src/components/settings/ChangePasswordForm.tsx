"use client";

import { useState, useTransition } from "react";
import { changeOwnPassword } from "@/lib/actions";
import { checkPasswordRules, PASSWORD_MIN_LENGTH } from "@/lib/password-rules";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Check, X } from "lucide-react";

/**
 * Formulaire de changement de mot de passe.
 *
 * L'ecran precedent affichait deux champs et un bouton relies a AUCUNE action : le
 * formulaire ne faisait rien. Personne ne pouvait donc appliquer la politique de mot
 * de passe depuis l'application.
 *
 * Les regles sont verifiees ici pour un retour immediat, et de nouveau cote serveur
 * — ou s'ajoute le controle des fuites connues (HaveIBeenPwned), qui exige le reseau.
 */
export function ChangePasswordForm({ context }: { context: { email?: string | null; firstName?: string | null; lastName?: string | null } }) {
  const [isPending, startTransition] = useTransition();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [formKey, setFormKey] = useState(0);

  const local = next ? checkPasswordRules(next, context) : null;
  const longEnough = next.length >= PASSWORD_MIN_LENGTH;
  const matches = confirm.length > 0 && next === confirm;
  const canSubmit = !!local?.ok && matches && !isPending;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await changeOwnPassword(fd);
      if (res?.success) {
        toast.success("Mot de passe modifié.");
        setNext("");
        setConfirm("");
        setFormKey((k) => k + 1); // vide aussi le champ « mot de passe actuel »
      } else {
        toast.error(res?.error || "Erreur lors du changement de mot de passe.");
      }
    });
  };

  return (
    <form key={formKey} onSubmit={handleSubmit} className="space-y-4 w-full md:max-w-md">
      <div className="space-y-2">
        <Label htmlFor="currentPassword">Mot de passe actuel</Label>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required />
      </div>

      <div className="space-y-2">
        <Label htmlFor="newPassword">Nouveau mot de passe</Label>
        <Input
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirmer le nouveau mot de passe</Label>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
      </div>

      {next.length > 0 && (
        <ul className="space-y-1.5 text-xs">
          <Rule ok={longEnough}>Au moins {PASSWORD_MIN_LENGTH} caractères</Rule>
          <Rule ok={!!local?.ok}>
            {local && !local.ok ? local.error : "Ni suite prévisible, ni votre nom ou identifiant"}
          </Rule>
          <Rule ok={matches}>Les deux saisies correspondent</Rule>
        </ul>
      )}

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Votre mot de passe est aussi vérifié contre les bases de mots de passe compromis.
        Le contrôle se fait par empreinte partielle : il ne quitte jamais nos serveurs.
      </p>

      <Button type="submit" disabled={!canSubmit} className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
        {isPending ? "Modification…" : "Mettre à jour mon mot de passe"}
      </Button>
    </form>
  );
}

function Rule({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex items-start gap-2 ${ok ? "text-emerald-600" : "text-slate-500"}`}>
      {ok ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <X className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-300" />}
      <span className="leading-snug">{children}</span>
    </li>
  );
}
