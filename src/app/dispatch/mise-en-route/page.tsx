import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { ClipboardCheck, Check, AlertTriangle, Circle, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell, SurfaceCard } from "@/components/layout/PageShell";
import { computeReadiness } from "@/lib/readiness";
import { WEAR_COST_PER_KM_RANGE } from "@/lib/fuel";

export const dynamic = "force-dynamic";

/**
 * Mise en route — la page qui rend l'outil utilisable sans accompagnement.
 *
 * Un espace neuf affiche des marges calculees sur des couts a zero : des chiffres
 * faux, presentes avec le meme aplomb que des chiffres justes. Cette page dit ce
 * qui manque, pourquoi ca compte, et ou le saisir. C'est ce qui permet a un client
 * de devenir autonome sans qu'on lui tienne la main.
 */
export default async function MiseEnRoutePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) redirect("/login");
  const orgId = session.user.organization_id;

  const [org, vehicles, drivers, clientsCount, rateCards, completedRunsCount, kmAgg] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { settings_json: true, subscription_status: true },
    }),
    prisma.vehicle.findMany({
      where: { organization_id: orgId },
      select: {
        plate_number: true,
        status: true,
        ownership_type: true,
        monthly_km_limit: true,
        internal_cost_per_km: true,
        fixed_monthly_cost: true,
        rental_monthly_cost: true,
        insurance_monthly_cost: true,
      },
    }),
    // Pas de `select` ici : pay_mode et cost_per_package sont recents, et un client
    // Prisma non regenere ne les connait pas encore. La table est petite.
    prisma.driver.findMany({ where: { organization_id: orgId } }),
    prisma.client.count({ where: { organization_id: orgId } }),
    prisma.rateCard.findMany({
      where: { organization_id: orgId },
      select: { status: true, pricing_mode: true, unit_price_stop: true, unit_price_package: true, base_daily_flat: true, unit_price_km: true },
    }),
    prisma.dailyRun.count({ where: { organization_id: orgId, status: "completed" } }),
    prisma.dailyRun.aggregate({
      where: { organization_id: orgId, status: "completed" },
      _sum: { km_total: true },
    }),
  ]);

  const settings: any = (org?.settings_json as any) || {};
  const real = settings.real_costs || {};
  const monthlyFixedCosts =
    Object.keys(real).length > 0
      ? ["cost_rent", "cost_office_salaries", "cost_admin_vehicles", "cost_software", "cost_insurances", "cost_fees", "cost_others"]
          .reduce((s, k) => s + Number(real[k] || 0), 0)
      : Number(settings.monthly_total_fixed_costs || 0);

  const report = computeReadiness({
    vehicles: vehicles as any,
    drivers: drivers as any,
    clientsCount,
    rateCards: rateCards as any,
    completedRunsCount,
    monthlyFixedCosts,
    subscriptionStatus: org?.subscription_status,
  });

  // Chiffrage du seul poste que l'on sache estimer : l'usure au kilometre.
  const totalKm = Number(kmAgg._sum.km_total || 0);
  const wearMissing = report.steps.find((s) => s.id === "usure-km");
  const euroImpact =
    wearMissing && wearMissing.status !== "ok" && totalKm > 0
      ? { low: totalKm * WEAR_COST_PER_KM_RANGE.low, high: totalKm * WEAR_COST_PER_KM_RANGE.high }
      : null;

  const fmt = (v: number) => Math.round(v).toLocaleString("fr-FR");

  return (
    <PageShell>
      <PageHeader
        icon={<ClipboardCheck />}
        title="Mise en route"
        description="Ce qu'il reste à renseigner pour que vos marges soient justes, et pourquoi chaque poste compte."
        badge={`fiabilité ${report.score} %`}
      />

      <SurfaceCard className="p-5">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            Fiabilité de vos chiffres
          </h2>
          <span className="font-mono text-sm font-semibold tabular-nums text-slate-700">{report.score} %</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all ${report.trustworthy ? "bg-emerald-500" : "bg-amber-500"}`}
            style={{ width: `${report.score}%` }}
          />
        </div>
        <p className="mt-3 text-[13px] text-slate-600">
          {report.trustworthy ? (
            <>Tous les postes de coût sont renseignés. Les marges affichées sont complètes.</>
          ) : (
            <>
              Tant qu&apos;un poste de coût manque, la marge affichée n&apos;est pas incomplète :
              elle est <strong>surestimée</strong>.
              {euroImpact ? (
                <>
                  {" "}
                  Sur les {fmt(totalKm)} km déjà parcourus, l&apos;usure non comptée représente{" "}
                  <strong>
                    {fmt(euroImpact.low)} à {fmt(euroImpact.high)} €
                  </strong>
                  .
                </>
              ) : null}
            </>
          )}
        </p>
      </SurfaceCard>

      <ul className="grid gap-3">
        {report.steps.map((step) => {
          const done = step.status === "ok";
          const partial = step.status === "incomplet";
          return (
            <li key={step.id}>
              <SurfaceCard
                className={`p-4 flex items-start gap-3.5 ${
                  done ? "opacity-70" : step.distortsMargin ? "ring-amber-200" : ""
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  {done ? (
                    <Check className="w-5 h-5 text-emerald-500" />
                  ) : partial ? (
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-300" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span className={`font-semibold text-[15px] ${done ? "text-slate-500 line-through" : "text-slate-900"}`}>
                      {step.label}
                    </span>
                    {step.detail ? (
                      <span className="font-mono text-[11px] text-slate-400">{step.detail}</span>
                    ) : null}
                    {!done && step.distortsMargin ? (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 border border-amber-100">
                        Fausse la marge
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[13px] text-slate-500 leading-relaxed">{step.why}</p>
                </div>

                {!done ? (
                  <Link
                    href={step.href}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-3 py-1.5 text-[12px] font-semibold text-indigo-700 hover:bg-indigo-50 transition-colors"
                  >
                    Renseigner
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                ) : null}
              </SurfaceCard>
            </li>
          );
        })}
      </ul>
    </PageShell>
  );
}
