"use client";

import { kmAConfirmer, validateRunEntry, type RunEntry, type RunAnomaly } from "@/lib/run-validation";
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
 * Ce composant montre. Il ne retient l'envoi que dans un cas : au-dela de
 * KM_A_CONFIRMER, une case a cocher atteste que les compteurs ont ete relus. Le
 * serveur verifie la meme chose, ou cela ne peut pas etre contourne.
 */
export function ControlesSaisie({
  entry,
  className = "",
  confirmerKm = true,
}: {
  entry: RunEntry;
  /** Classes supplementaires, pour s'inserer dans une grille. */
  className?: string;
  /** Faux quand les compteurs affiches sont deja enregistres et inchanges. */
  confirmerKm?: boolean;
}) {
  const anomalies = validateRunEntry(entry);
  if (anomalies.length === 0) return null;
  const km = confirmerKm ? kmAConfirmer(entry.km_start, entry.km_end) : null;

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
      {km !== null && (
        // key : modifier un compteur decoche la case, il faut relire.
        <label key={km} className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300 bg-white p-2.5 text-[13px] font-semibold text-amber-900">
          <input type="checkbox" name="km_verifie" value={String(km)} required className="mt-0.5 h-4 w-4 shrink-0" />
          <span>J&apos;ai vérifié les deux compteurs : {km.toLocaleString("fr-FR")} km, c&apos;est bien ça.</span>
        </label>
      )}
    </div>
  );
}
