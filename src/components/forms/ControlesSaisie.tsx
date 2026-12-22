"use client";

import { validateRunEntry, type RunEntry, type RunAnomaly } from "@/lib/run-validation";
import { AlertTriangle, Info } from "lucide-react";

/**
 * Les controles de saisie, montres PENDANT la saisie.
 *
 * Le module run-validation produit deux familles d'anomalies : les BLOQUANTES,
 * qui empechent l'enregistrement, et les AVERTISSEMENTS. Les premieres
 * remontaient sous forme d'erreur apres l'envoi du formulaire. Les secondes
 * n'etaient affichees nulle part : elles etaient calculees, puis jetees. Un
 * exploitant n'en a donc jamais vu une seule.
 *
 * C'est la difference entre un remede et une prevention. Dire apres coup << 367
 * tournees portent un chiffre d'affaires sans cout chauffeur >> oblige a
 * rouvrir 367 fiches. Le dire au moment ou le champ est rempli coute une
 * seconde a celui qui se trompe, et rien du tout a celui qui tape juste.
 *
 * Ce composant n'empeche rien et ne bloque rien : il montre. Le refus, lui,
 * reste cote serveur, ou il ne peut pas etre contourne.
 */
export function ControlesSaisie({
  entry,
  className = "",
}: {
  entry: RunEntry;
  /** Classes supplementaires, pour s'inserer dans une grille. */
  className?: string;
}) {
  const anomalies = validateRunEntry(entry);
  if (anomalies.length === 0) return null;

  return (
    <div className={`space-y-2 ${className}`} role="status" aria-live="polite">
      {anomalies.map((a: RunAnomaly, i: number) => {
        const bloquant = a.severity === "bloquant";
        const Icon = bloquant ? AlertTriangle : Info;
        return (
          <div
            key={`${a.field}-${i}`}
            className={`flex items-start gap-2 rounded-lg border p-2.5 text-[12px] leading-relaxed ${
              bloquant
                ? "border-red-200 bg-red-50 text-red-800"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              {bloquant ? (
                <span className="font-semibold">Saisie refusée : </span>
              ) : (
                <span className="font-semibold">À vérifier : </span>
              )}
              {a.message}
            </span>
          </div>
        );
      })}
    </div>
  );
}
