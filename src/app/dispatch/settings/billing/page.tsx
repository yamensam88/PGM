import prisma from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { CreditCard, Receipt, Truck, AlertTriangle, Check } from "lucide-react";
import { updateBillingInterval } from "@/lib/actions";
import { CheckoutButton } from "@/components/billing/CheckoutButton";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell } from "@/components/layout/PageShell";
import { ALL_FEATURES } from "@/lib/plans";
import {
  priceBreakdown,
  annualPriceForVehicles,
  annualMonthlyEquivalent,
  nextVehiclePrice,
  formatEuros,
} from "@/lib/pricing";

export const dynamic = "force-dynamic";

/** Libelles des fonctions, pour rappeler ce que l'offre unique contient. */
const FEATURE_LABELS: Record<string, string> = {
  dashboard: "Tableau de bord Direction",
  runs: "Exploitation, tournées et flotte",
  simulator: "Simulateur d'appel d'offres",
  retroactive: "Reprise rétroactive de l'historique",
  margin_diagnostic: "Diagnostic de marge poste par poste",
  recommendations: "Recommandations chiffrées",
  hr: "Module RH (présences, absences, congés)",
  multi_user: "Multi-utilisateurs et rôles",
  support_priority: "Support prioritaire",
};

export default async function BillingPage(props: { searchParams: Promise<{ stripe?: string; reason?: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) redirect("/login");

  const organization = await prisma.organization.findUnique({
    where: { id: session.user.organization_id },
    include: { vehicles: { where: { status: "active" }, select: { id: true } } },
  });
  if (!organization) redirect("/login");

  const { stripe: stripeMsg, reason: stripeReason } = await props.searchParams;
  const settingsJson: any = (organization.settings_json as any) || {};
  const hasStripeCustomer = !!settingsJson.stripe_customer_id;
  const paid = ["active", "past_due"].includes((organization.subscription_status || "").toLowerCase());

  const activeVehicles = organization.vehicles.length;
  const breakdown = priceBreakdown(activeVehicles);
  const isAnnual = (organization.subscription_plan || "").endsWith("-annual");

  const monthly = breakdown.monthlyTotal;
  const annualTotal = annualPriceForVehicles(activeVehicles);
  const displayMonthly = isAnnual ? annualMonthlyEquivalent(activeVehicles) : monthly;
  const nextPrice = nextVehiclePrice(activeVehicles);

  // Quantite reellement facturee par Stripe, posee par le webhook ou la synchronisation.
  const billedVehicles: number | null =
    typeof settingsJson.billed_vehicles === "number" ? settingsJson.billed_vehicles : null;
  const drift = paid && billedVehicles !== null && billedVehicles !== breakdown.vehicles;

  return (
    <PageShell width="narrow">
      <PageHeader
        icon={<CreditCard />}
        title="Abonnement & Facturation"
        description="Une seule offre, toutes les fonctions incluses. Le prix suit le nombre de véhicules actifs."
      />

      {stripeMsg && (
        <div
          className={`rounded-lg p-3 text-sm border ${
            stripeMsg === "success"
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : stripeMsg === "cancel"
                ? "bg-slate-50 text-slate-600 border-slate-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
          }`}
        >
          {stripeMsg === "success"
            ? "✓ Paiement confirmé — votre abonnement est actif."
            : stripeMsg === "cancel"
              ? "Paiement annulé. Vous pouvez réessayer quand vous voulez."
              : stripeMsg === "unconfigured"
                ? "Paiement non configuré : les clés Stripe manquent côté serveur."
                : stripeMsg === "noprice"
                  ? "Tarif Stripe introuvable : le Price ID de l'offre n'est pas renseigné."
                  : stripeMsg === "nocustomer"
                    ? "Aucun abonnement à gérer pour le moment."
                    : stripeReason
                      ? `Erreur Stripe : ${stripeReason}`
                      : "Une erreur est survenue avec le paiement. Réessayez."}
        </div>
      )}

      {drift && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-amber-900">
              Votre abonnement est facturé sur {billedVehicles} véhicule
              {(billedVehicles ?? 0) > 1 ? "s" : ""}, vous en exploitez {breakdown.vehicles}.
            </p>
            <p className="text-[13px] text-amber-800 mt-1">
              {(billedVehicles ?? 0) < breakdown.vehicles
                ? "Les véhicules ajoutés depuis ne sont pas encore facturés."
                : "Vous payez pour des véhicules que vous n'exploitez plus."}{" "}
              La mise à jour est proratisée par Stripe sur la période en cours.
            </p>
            <div className="mt-3 max-w-xs">
              <CheckoutButton
                sync
                label={`Aligner sur ${breakdown.vehicles} véhicule${breakdown.vehicles > 1 ? "s" : ""} — ${formatEuros(monthly)}/mois`}
                className="w-full rounded-lg bg-amber-600 text-white text-sm font-semibold px-4 py-2 hover:bg-amber-700 disabled:opacity-50"
              />
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-2 border-slate-200 shadow-sm overflow-hidden">
          <CardHeader className="bg-slate-50/50 border-b border-slate-100 pb-4">
            <CardTitle className="text-xl text-slate-800">Votre abonnement</CardTitle>
            <CardDescription>
              {breakdown.vehicles} véhicule{breakdown.vehicles > 1 ? "s" : ""} actif
              {breakdown.vehicles > 1 ? "s" : ""} — soit {formatEuros(breakdown.effectiveUnitPrice)} par véhicule en moyenne.
            </CardDescription>
          </CardHeader>

          <CardContent className="p-8 pt-6">
            {/* Periodicite */}
            <div className="flex bg-slate-100 p-1.5 rounded-xl w-fit mb-8 border border-slate-200/60">
              <form action={updateBillingInterval as any}>
                <input type="hidden" name="plan" value="fleet-monthly" />
                <button
                  type="submit"
                  className={`px-5 py-2 text-sm font-bold rounded-lg transition-all ${!isAnnual ? "bg-white shadow-sm text-slate-900 border border-slate-200/50" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Mensuel
                </button>
              </form>
              <form action={updateBillingInterval as any}>
                <input type="hidden" name="plan" value="fleet-annual" />
                <button
                  type="submit"
                  className={`px-5 py-2 text-sm font-bold rounded-lg transition-all flex items-center gap-2 ${isAnnual ? "bg-white shadow-sm text-slate-900 border border-slate-200/50" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Annuel{" "}
                  <span className="bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded text-[10px] uppercase font-black tracking-wider">
                    2 mois offerts
                  </span>
                </button>
              </form>
            </div>

            {/* Montant */}
            <div className="mb-8">
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-1">
                Montant {isAnnual ? "annuel" : "mensuel"} hors taxes
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-6xl font-black text-slate-900 tracking-tight">{displayMonthly}</span>
                <span className="text-2xl font-bold text-slate-400">&euro; / mois</span>
              </div>
              {isAnnual && (
                <p className="text-sm text-indigo-600 font-medium mt-2">
                  Facturé annuellement : <strong>{formatEuros(annualTotal)} / an</strong> (deux mois offerts).
                </p>
              )}
            </div>

            {/* Detail du calcul */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center gap-2">
                <Truck className="w-4 h-4 text-indigo-500" />
                <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  Détail du calcul
                </h4>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {breakdown.lines.map((line) => (
                    <tr key={line.label} className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-3 text-slate-700">{line.label}</td>
                      <td className="px-5 py-3 text-right text-slate-500 whitespace-nowrap">
                        {line.count} × {line.unitPrice} &euro;
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatEuros(line.subtotal)}
                      </td>
                    </tr>
                  ))}
                  <tr className={isAnnual ? "" : "bg-slate-50/80"}>
                    <td className={`px-5 py-3 ${isAnnual ? "text-slate-700" : "font-bold text-slate-900"}`}>
                      Total mensuel HT
                    </td>
                    <td />
                    <td
                      className={`px-5 py-3 text-right whitespace-nowrap ${isAnnual ? "text-slate-700" : "font-black text-slate-900"}`}
                    >
                      {formatEuros(monthly)}
                    </td>
                  </tr>
                  {isAnnual && (
                    <>
                      <tr className="border-t border-slate-100">
                        <td className="px-5 py-3 text-indigo-600">Remise annuelle</td>
                        <td />
                        <td className="px-5 py-3 text-right text-indigo-600 whitespace-nowrap">− 2 mois (−17 %)</td>
                      </tr>
                      <tr className="bg-slate-50/80">
                        <td className="px-5 py-3 font-bold text-slate-900">Facturé, par mois</td>
                        <td />
                        <td className="px-5 py-3 text-right font-black text-slate-900 whitespace-nowrap">
                          {formatEuros(displayMonthly)}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>

            <p className="mt-4 text-[13px] text-slate-600 bg-indigo-50/50 p-3 rounded-lg border border-indigo-100">
              Le prochain véhicule que vous ajouterez coûtera <strong>{formatEuros(nextPrice)} / mois</strong>.
              Plus votre flotte grandit, moins chaque véhicule coûte — et aucun ajout ne
              change le prix des véhicules déjà facturés.
            </p>

            {/* Ce que l'offre contient */}
            <div className="mt-8">
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">
                Inclus, quelle que soit la taille de votre flotte
              </h4>
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
                {ALL_FEATURES.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-[13px] text-slate-700">
                    <Check className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                    {FEATURE_LABELS[f] || f}
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm h-fit">
          <CardHeader className="pb-4 border-b border-slate-100">
            <CardTitle className="text-[15px] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-slate-500" /> Mode de règlement
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 pt-5 space-y-4">
            <div className="space-y-3">
              <span
                className={`inline-block text-[11px] font-bold px-2 py-1 rounded ${paid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}
              >
                {organization.subscription_status === "active"
                  ? "Abonnement actif"
                  : organization.subscription_status === "past_due"
                    ? "Paiement en retard"
                    : organization.subscription_status === "canceled"
                      ? "Abonnement résilié"
                      : "Période d'essai"}
              </span>

              <CheckoutButton
                interval={isAnnual ? "annual" : "monthly"}
                label={paid ? "Mettre à jour le paiement" : `S'abonner — ${formatEuros(displayMonthly)} / mois`}
                className="w-full rounded-lg bg-indigo-600 text-white text-sm font-semibold px-4 py-2.5 hover:bg-indigo-700 disabled:opacity-50"
              />

              {hasStripeCustomer && (
                <CheckoutButton
                  portal
                  label="Gérer mon abonnement (carte, factures, résiliation)"
                  className="w-full rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold px-4 py-2.5 hover:bg-slate-50 disabled:opacity-50"
                />
              )}

              <p className="text-[10px] text-slate-400 flex items-center gap-1">
                <CreditCard className="w-3 h-3" /> Paiement sécurisé par Stripe.
              </p>
            </div>

            <div>
              <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 mt-2">
                Détails d&apos;entreprise
              </h4>
              <div className="space-y-1 text-sm bg-slate-50 p-3 rounded-lg border border-slate-100">
                <p>
                  <span className="text-slate-500">Raison sociale :</span>{" "}
                  <span className="font-semibold text-slate-800">{organization.name}</span>
                </p>
                <p>
                  <span className="text-slate-500">N° de TVA :</span>{" "}
                  <span className="font-semibold text-slate-800">{organization.tax_id || "—"}</span>
                </p>
                <p>
                  <span className="text-slate-500">Pays :</span>{" "}
                  <span className="font-semibold text-slate-800">{organization.country || "FR"}</span>
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
