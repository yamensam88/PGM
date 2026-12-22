import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { ShieldCheck, AlertTriangle, Scale, Eye, ArrowRight, Users, Share2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell, SurfaceCard } from "@/components/layout/PageShell";
import { auditRuns, auditDrivers, type AuditSeverity } from "@/lib/data-audit";
import { auditRelayRule } from "@/lib/relay-rule";

export const dynamic = "force-dynamic";

/**
 * Controle des donnees — la relecture de l'historique.
 *
 * Les garde-fous de saisie arretent les fautes a l'entree, mais ils n'existent
 * que depuis peu : tout ce qui a ete enregistre avant n'a jamais ete verifie.
 * Cette page relit les tournees terminees et dit ce qui cloche, combien ca
 * represente, et quoi faire. Elle ne corrige rien toute seule : une ecriture
 * automatique sur des donnees comptables se ferait sans temoin.
 */

const SEVERITY: Record<AuditSeverity, { label: string; ring: string; chip: string; icon: typeof AlertTriangle }> = {
  fausse: {
    label: "Fausse vos chiffres",
    ring: "border-l-4 border-l-red-400 bg-red-50/40",
    chip: "bg-red-100 text-red-700",
    icon: AlertTriangle,
  },
  biaise: {
    label: "Biaise vos comparaisons",
    ring: "border-l-4 border-l-amber-400 bg-amber-50/40",
    chip: "bg-amber-100 text-amber-800",
    icon: Scale,
  },
  surveiller: {
    label: "À surveiller",
    ring: "border-l-4 border-l-slate-300",
    chip: "bg-slate-100 text-slate-600",
    icon: Eye,
  },
};

export default async function ControlePage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) redirect("/login");
  const orgId = session.user.organization_id;

  const chauffeurs = new Map<string, any>();
  const fiches = await prisma.driver.findMany({ where: { organization_id: orgId } });
  for (const d of fiches) chauffeurs.set(d.id, d);

  // Combien de tournees portent chaque fiche : c'est ce qui dit si un doublon
  // est inoffensif ou s'il coupe l'activite d'une personne en deux.
  const parFiche = new Map<string, number>();
  for (const g of await prisma.dailyRun.groupBy({
    by: ["driver_id"],
    where: { organization_id: orgId },
    _count: { _all: true },
  })) {
    if (g.driver_id) parFiche.set(g.driver_id, g._count._all);
  }

  const fichesEnDefaut = auditDrivers(
    fiches.map((d: any) => ({
      id: d.id,
      first_name: d.first_name,
      last_name: d.last_name,
      status: d.status,
      employment_type: d.employment_type,
      worker_type: d.worker_type,
      pay_mode: d.pay_mode,
      daily_base_cost: d.daily_base_cost,
      cost_per_package: d.cost_per_package,
      hourly_cost: d.hourly_cost,
      user_id: d.user_id,
      deleted_at: d.deleted_at,
      run_count: parFiche.get(d.id) ?? 0,
    }))
  );

  const rows = await prisma.dailyRun.findMany({
    where: { organization_id: orgId, status: "completed" },
    select: {
      id: true,
      date: true,
      status: true,
      km_start: true,
      km_end: true,
      km_total: true,
      packages_loaded: true,
      packages_delivered: true,
      packages_advised: true,
      packages_returned: true,
      // Indispensable a l'auto-verification de la regle des relais.
      packages_relay: true,
      revenue_calculated: true,
      cost_driver: true,
      cost_vehicle: true,
      cost_fuel: true,
      margin_net: true,
      rate_card_id: true,
      driver_id: true,
      vehicle_id: true,
      driver: { select: { first_name: true, last_name: true } },
      vehicle: {
        select: {
          plate_number: true,
          ownership_type: true,
          fixed_monthly_cost: true,
          insurance_monthly_cost: true,
          rental_monthly_cost: true,
        },
      },
    },
    orderBy: { date: "desc" },
  });

  const num = (v: unknown) => (v == null ? null : Number(v));
  const report = auditRuns(
    rows.map((r) => ({
      id: r.id,
      date: r.date,
      status: r.status,
      km_start: r.km_start,
      km_end: r.km_end,
      km_total: r.km_total,
      packages_loaded: r.packages_loaded,
      packages_delivered: r.packages_delivered,
      packages_advised: r.packages_advised,
      packages_returned: r.packages_returned,
      revenue_calculated: num(r.revenue_calculated),
      cost_driver: num(r.cost_driver),
      cost_vehicle: num(r.cost_vehicle),
      cost_fuel: num(r.cost_fuel),
      margin_net: num(r.margin_net),
      rate_card_id: r.rate_card_id,
      driver_id: r.driver_id,
      driver: chauffeurs.get(r.driver_id ?? "") ?? null,
      driver_name: r.driver ? `${r.driver.first_name ?? ""} ${r.driver.last_name ?? ""}`.trim() : null,
      vehicle_id: r.vehicle_id,
      vehicle: r.vehicle
        ? {
            ownership_type: r.vehicle.ownership_type,
            fixed_monthly_cost: r.vehicle.fixed_monthly_cost,
            insurance_monthly_cost: r.vehicle.insurance_monthly_cost,
            rental_monthly_cost: r.vehicle.rental_monthly_cost,
          }
        : null,
      vehicle_plate: r.vehicle?.plate_number ?? null,
    }))
  );

  // La regle de facturation des relais, confrontee aux releves de CETTE societe.
  // Elle est codee en dur dans PGM, mais elle a ete etablie sur les donnees
  // d'une seule entreprise : chez un client qui travaille autrement, chaque
  // tournee avec relais serait facturee de travers sans que rien ne le dise.
  const regleRelais = auditRelayRule(
    rows.map((r) => ({
      loaded: r.packages_loaded,
      direct: r.packages_delivered,
      advised: r.packages_advised,
      returned: r.packages_returned,
      relay: (r as { packages_relay?: number | null }).packages_relay,
    }))
  );

  const pct = report.scanned > 0 ? Math.round((report.affected / report.scanned) * 100) : 0;
  const fausses = report.findings.filter((f) => f.severity === "fausse").length;

  const fmtAmount = (f: { id: string; amount: number | null }) =>
    f.amount == null
      ? null
      : f.id === "carburant-absent"
        ? `${Math.round(f.amount).toLocaleString("fr-FR")} km`
        : `${f.amount.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

  return (
    <PageShell>
      <PageHeader
        icon={<ShieldCheck />}
        title="Contrôle des données"
        description="Relecture de vos tournées déjà enregistrées. Ce qui est signalé ici fausse vos chiffres sans jamais provoquer d'erreur visible."
        badge={report.clean ? "aucune anomalie" : `${report.affected} tournée${report.affected > 1 ? "s" : ""}`}
      />

      <SurfaceCard className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            Tournées terminées relues
          </h2>
          <span className="font-mono text-sm font-semibold tabular-nums text-slate-700">
            {report.scanned.toLocaleString("fr-FR")}
          </span>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all ${report.clean ? "bg-emerald-500" : fausses > 0 ? "bg-red-500" : "bg-amber-500"}`}
            style={{ width: `${Math.max(pct, report.clean ? 100 : 2)}%` }}
          />
        </div>
        <p className="mt-3 text-[13px] text-slate-600">
          {report.clean ? (
            <>
              Aucune anomalie sur {report.scanned.toLocaleString("fr-FR")} tournées. Les garde-fous de
              saisie font leur travail.
            </>
          ) : (
            <>
              <strong>
                {report.affected.toLocaleString("fr-FR")} tournée{report.affected > 1 ? "s" : ""}
              </strong>{" "}
              sur {report.scanned.toLocaleString("fr-FR")} ({pct} %) portent au moins une anomalie.
              {fausses > 0 ? (
                <>
                  {" "}
                  Les {fausses} premier{fausses > 1 ? "s" : ""} point{fausses > 1 ? "s" : ""} ci-dessous ne
                  rendent pas vos chiffres incomplets : ils les rendent <strong>faux</strong>.
                </>
              ) : null}
            </>
          )}
        </p>
      </SurfaceCard>

      {/* La regle des relais, verifiee sur les releves plutot que supposee. */}
      {regleRelais.verdict === "sans-relais" ? null : (
        <SurfaceCard
          className={`p-5 ${
            regleRelais.verdict === "contraire"
              ? "border-l-4 border-l-red-400 bg-red-50/40"
              : regleRelais.verdict === "incoherent"
                ? "border-l-4 border-l-amber-400 bg-amber-50/40"
                : ""
          }`}
        >
          <div className="flex items-start gap-3">
            <Share2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-semibold text-slate-900">
                Règle de facturation des colis relais
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-slate-700">{regleRelais.message}</p>
              {regleRelais.action ? (
                <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
                  <span className="font-semibold text-slate-800">À faire :</span> {regleRelais.action}
                </p>
              ) : null}
              {regleRelais.examined > 0 ? (
                <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-400">
                  {regleRelais.additive} en plus du chargement · {regleRelais.deducted} prélevés dessus ·{" "}
                  {regleRelais.neither} ni l&apos;un ni l&apos;autre
                </p>
              ) : null}
            </div>
          </div>
        </SurfaceCard>
      )}

      {report.clean ? null : (
        <ul className="grid gap-3">
          {report.findings.map((f) => {
            const sev = SEVERITY[f.severity];
            const Icon = sev.icon;
            const amount = fmtAmount(f);
            return (
              <SurfaceCard key={f.id} as="li" className={`p-5 ${sev.ring}`}>
                <div className="flex items-start gap-3">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="text-[15px] font-semibold text-slate-900">{f.label}</h3>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${sev.chip}`}>
                        {sev.label}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                        {f.count.toLocaleString("fr-FR")}
                      </span>
                      <span className="text-[13px] text-slate-500">
                        tournée{f.count > 1 ? "s" : ""}
                      </span>
                      {amount && f.amountLabel ? (
                        <span className="text-[13px] text-slate-500">
                          · <strong className="font-mono tabular-nums text-slate-700">{amount}</strong>{" "}
                          {f.amountLabel}
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{f.why}</p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
                      <span className="font-semibold text-slate-600">À faire :</span> {f.fix}
                    </p>

                    {f.samples.length > 0 ? (
                      <ul className="mt-3 grid gap-1 border-t border-slate-100 pt-3">
                        {f.samples.map((s) => (
                          <li key={s.id} className="flex items-baseline gap-2 text-[12px] text-slate-500">
                            <span className="font-mono tabular-nums text-slate-400">{s.date}</span>
                            <span className="min-w-0 flex-1 truncate">{s.label}</span>
                          </li>
                        ))}
                        {f.count > f.samples.length ? (
                          <li className="text-[12px] text-slate-400">
                            et {(f.count - f.samples.length).toLocaleString("fr-FR")} autre
                            {f.count - f.samples.length > 1 ? "s" : ""}
                          </li>
                        ) : null}
                      </ul>
                    ) : null}

                    <Link
                      href="/dispatch/runs?tab=runs"
                      className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-indigo-600 hover:text-indigo-700"
                    >
                      Ouvrir les tournées
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </div>
                </div>
              </SurfaceCard>
            );
          })}
        </ul>
      )}

      {fichesEnDefaut.length > 0 ? (
        <>
          <div className="flex items-center gap-2 pt-2">
            <Users className="h-4 w-4 text-slate-400" aria-hidden />
            <h2 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              Fiches salarié à l&apos;origine de ces anomalies
            </h2>
          </div>
          <p className="-mt-1 text-[13px] text-slate-500">
            Corriger une tournée sans corriger la fiche, c&apos;est traiter le symptôme : la
            prochaine tournée repartira fausse.
          </p>
          <ul className="grid gap-3">
            {fichesEnDefaut.map((issue) => (
              <SurfaceCard
                key={`${issue.kind}-${issue.records[0].id}`}
                as="li"
                className="p-5 border-l-4 border-l-red-400 bg-red-50/40"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="text-[15px] font-semibold text-slate-900">{issue.name}</h3>
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700">
                        {issue.kind === "doublon" ? "Fiche en double" : "Fiche sans tarif"}
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] leading-relaxed text-slate-600">{issue.why}</p>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-slate-500">
                      <span className="font-semibold text-slate-600">À faire :</span> {issue.fix}
                    </p>
                    <ul className="mt-3 grid gap-1 border-t border-slate-100 pt-3">
                      {issue.records.map((r) => (
                        <li key={r.id} className="flex items-baseline gap-2 text-[12px] text-slate-500">
                          <span
                            className={`font-mono tabular-nums ${r.hasRate ? "text-slate-400" : "font-semibold text-red-600"}`}
                          >
                            {r.runs.toLocaleString("fr-FR")} t.
                          </span>
                          <span className="min-w-0 flex-1 truncate">{r.detail}</span>
                        </li>
                      ))}
                    </ul>
                    <Link
                      href="/dispatch/hr"
                      className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-indigo-600 hover:text-indigo-700"
                    >
                      Ouvrir les fiches salarié
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </div>
                </div>
              </SurfaceCard>
            ))}
          </ul>
        </>
      ) : null}

      <p className="text-[12px] leading-relaxed text-slate-400">
        Cette page ne modifie rien. Elle relit vos tournées terminées à chaque ouverture : une
        correction saisie dans Tournées disparaît d&apos;ici au rechargement suivant.
      </p>
    </PageShell>
  );
}
