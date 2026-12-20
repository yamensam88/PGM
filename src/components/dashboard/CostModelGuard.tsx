import { AlertTriangle } from "lucide-react";
import type { CostModelGap } from "@/lib/fuel";

const eur = (n: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);

/**
 * CostModelGuard — rend visible ce que le calcul de marge NE compte pas.
 *
 * PGM promet « aucun calcul fantôme ». Un poste de coût non renseigné ne doit donc pas
 * disparaître en silence : il doit apparaître, et dire de combien il fausse la marge.
 * Sans cet encart, une marge surestimée de plusieurs dizaines de milliers d'euros
 * s'affichait comme un résultat fiable.
 */
export function CostModelGuard({ gaps, settingsHref = "/dispatch/settings" }: { gaps: CostModelGap[]; settingsHref?: string }) {
  if (!gaps.length) return null;

  const low = gaps.reduce((s, g) => s + g.lowEuro, 0);
  const high = gaps.reduce((s, g) => s + g.highEuro, 0);

  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-amber-900">
            Votre marge est surestimée d&apos;environ {eur(low)} à {eur(high)} sur cette période
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-amber-800">
            {gaps.length === 1 ? "Un poste de coût n'est pas renseigné" : `${gaps.length} postes de coût ne sont pas renseignés`} :
            les dépenses existent, mais elles ne sont comptées nulle part.
          </p>

          <ul className="mt-3 space-y-2">
            {gaps.map((g) => (
              <li key={g.key} className="text-[13px] text-amber-900">
                <span className="font-semibold">{g.label}</span>
                <span className="font-mono text-xs text-amber-700"> · {eur(g.lowEuro)} à {eur(g.highEuro)}</span>
                <br />
                <span className="text-amber-800">{g.detail}</span>
              </li>
            ))}
          </ul>

          <p className="mt-3 text-xs text-amber-700">
            Votre expert-comptable a le chiffre : total entretien et pneus de l&apos;année divisé par les kilomètres de l&apos;année.
            Il se renseigne sur chaque véhicule, dans{" "}
            <a href={settingsHref} className="font-semibold underline underline-offset-2">
              Exploitation &amp; Flotte
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
