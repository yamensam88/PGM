import Link from "next/link";
import { ShieldCheck, AlertTriangle, ArrowRight } from "lucide-react";
import type { ReadinessReport } from "@/lib/readiness";

/**
 * Bandeau de fiabilite, en tete du tableau de bord.
 *
 * Il repond a la question qu'un dirigeant se pose devant un chiffre : « est-ce que
 * je peux m'en servir pour decider ? » Tant qu'un poste de cout manque, la marge
 * affichee n'est pas incomplete : elle est FAUSSE, et l'ecran doit le dire.
 */
export function ReadinessBar({
  report,
  euroImpact,
}: {
  report: ReadinessReport;
  /** Fourchette d'euros manquants, quand elle est chiffrable. */
  euroImpact?: { low: number; high: number } | null;
}) {
  const fmt = (v: number) => Math.round(v).toLocaleString("fr-FR");

  if (report.trustworthy) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <p className="text-[13px] text-emerald-900">
          Tous les postes de coût sont renseignés : les marges ci-dessous sont complètes.
        </p>
      </div>
    );
  }

  const n = report.distorting.length;

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-900">
            {n === 1
              ? "Un poste de coût manque : les marges ci-dessous sont surestimées."
              : `${n} postes de coût manquent : les marges ci-dessous sont surestimées.`}
          </p>
          <p className="text-[13px] text-amber-800 mt-1">
            {report.distorting.map((d) => d.label).join(" · ")}
            {euroImpact ? (
              <>
                {" — "}
                <strong>
                  environ {fmt(euroImpact.low)} à {fmt(euroImpact.high)} € non comptés sur la période
                </strong>
                .
              </>
            ) : null}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link
              href="/dispatch/mise-en-route"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-amber-700 transition-colors"
            >
              Compléter la mise en route
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <span className="font-mono text-[11px] text-amber-700">
              fiabilité {report.score} %
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
