import { redirect } from "next/navigation";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isSectionBlocked } from "@/lib/access";
import { LockedFeatureScreen } from "@/components/plans/LockedFeatureScreen";
import { RetroactiveSimulationForm } from "@/components/finances/RetroactiveSimulationForm";
import { RetroToolsTabs } from "@/components/finances/RetroToolsTabs";
import type { SimulatorDefaults } from "@/components/finances/ContractSimulator";
import { orgCan } from "@/lib/plans";
import { Calculator } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell } from "@/components/layout/PageShell";

const WD = 25.33;
const num = (v: any): number => {
  const x = Number(v);
  return isFinite(x) ? x : 0;
};
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export default async function RetroactivePage() {
  const session = await getServerSession(authOptions);

  if (!session || !session.user || (session.user as any).role === "driver") {
    redirect("/driver");
  }

  const orgId = (session.user as any).organization_id as string;

  if (await isSectionBlocked("simulator")) {
    return <LockedFeatureScreen />;
  }

  let defaults: SimulatorDefaults = {
    chauffeurJour: 118, vehiculeJour: 35, gasoilKm: 0.23, usureKm: 0.1, joursMois: WD, parc: 14,
    fSal: 10000, fLoy: 5000, fVadm: 2000, fAss: 200, fLog: 350, fHon: 400, fAut: 500,
  };

  let canRetro = true;

  try {
    const [drivers, vehicles, org] = await Promise.all([
      prisma.driver.findMany({ where: { organization_id: orgId, status: "active" }, select: { daily_base_cost: true, hourly_cost: true } }),
      prisma.vehicle.findMany({ where: { organization_id: orgId, status: "active" }, select: { fixed_monthly_cost: true, rental_monthly_cost: true, insurance_monthly_cost: true, internal_cost_per_km: true } }),
      prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true, subscription_plan: true, subscription_status: true } }),
    ]);

    canRetro = orgCan(org, "retroactive");

    const dCosts = drivers.map((d) => (d.hourly_cost ? num(d.hourly_cost) / WD : num(d.daily_base_cost))).filter((x) => x > 0);
    const vCosts = vehicles.map((v) => (num(v.fixed_monthly_cost) + num(v.rental_monthly_cost) + num(v.insurance_monthly_cost)) / WD).filter((x) => x > 0);
    const uCosts = vehicles.map((v) => num(v.internal_cost_per_km)).filter((x) => x > 0);
    const st: any = (org?.settings_json as any) || {};
    const r2 = (x: number) => Math.round(x * 100) / 100;

    defaults = {
      chauffeurJour: dCosts.length ? Math.round(avg(dCosts)) : 118,
      vehiculeJour: vCosts.length ? Math.round(avg(vCosts)) : 35,
      gasoilKm: st.fuel_price_per_km != null ? num(st.fuel_price_per_km) : 0.23,
      usureKm: uCosts.length ? r2(avg(uCosts)) : 0.1,
      joursMois: WD,
      parc: vehicles.length || 14,
      fSal: st.cost_office_salaries != null ? num(st.cost_office_salaries) : 10000,
      fLoy: st.cost_rent != null ? num(st.cost_rent) : 5000,
      fVadm: st.cost_admin_vehicles != null ? num(st.cost_admin_vehicles) : 2000,
      fAss: st.cost_insurances != null ? num(st.cost_insurances) : 200,
      fLog: st.cost_software != null ? num(st.cost_software) : 350,
      fHon: st.cost_fees != null ? num(st.cost_fees) : 400,
      fAut: st.cost_others != null ? num(st.cost_others) : 500,
    };
  } catch {
    /* en cas d'erreur DB, on garde les valeurs par defaut */
  }

  return (
    <PageShell>
        <PageHeader
          icon={<Calculator />}
          title="Simulateur & Reprise"
          description="Simulez la rentabilité d'un contrat avant de signer, ou appliquez rétroactivement de nouvelles conditions à vos tournées passées."
        />

        <RetroToolsTabs defaults={defaults} canRetro={canRetro}>
          <div className="grid grid-cols-1 gap-6">
            <div className="col-span-1 border border-indigo-100 bg-indigo-50/50 p-6 rounded-2xl">
              <h2 className="text-sm font-bold text-indigo-800 mb-2 uppercase tracking-widest">Comment ça marche ?</h2>
              <p className="text-sm text-indigo-700 leading-relaxed">
                Cet outil récupère vos tarifs <strong>actuels</strong> (loyer mensuel d&apos;un véhicule, salaire de base d&apos;un chauffeur, etc.) et les applique aux tournées clôturées durant la période sélectionnée.
                <br />
                <br />
                Utilisez d&apos;abord la <strong className="font-semibold">Simulation</strong> pour vérifier l&apos;impact avant l&apos;application définitive.
              </p>
            </div>
            <RetroactiveSimulationForm />
          </div>
        </RetroToolsTabs>
    </PageShell>
  );
}
