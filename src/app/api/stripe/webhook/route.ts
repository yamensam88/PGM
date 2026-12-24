import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
// La traduction des statuts Stripe vit dans un module pur et teste
// (tests/stripe-status.test.ts) : une erreur ici resilie des clients qui
// viennent de payer. C'est arrive le 24/12/2026.
import { statutPourEvenement } from "@/lib/stripe-status";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { stripe } = await import("@/lib/stripe");
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || "").replace(/\s+/g, "");
  if (!stripe || !secret) return NextResponse.json({ error: "Stripe non configuré." }, { status: 503 });

  const sig = req.headers.get("stripe-signature");
  const raw = await req.text();
  let event: any;
  try {
    event = stripe.webhooks.constructEvent(raw, sig as string, secret);
  } catch (e: any) {
    return NextResponse.json({ error: `Signature invalide: ${e.message}` }, { status: 400 });
  }

  async function applyToOrg(orgId: string, patch: { status?: string; plan?: string; customerId?: string; subscriptionId?: string; periodEnd?: number | null; billedVehicles?: number | null }) {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
    if (!org) return;
    const settings: any = (org.settings_json as any) || {};
    // Un abonnement paye met fin a l'essai : sans cela, trial_ends_at resterait en base
    // et pourrait re-verrouiller un compte pourtant a jour de paiement.
    if (patch.status === "active") delete settings.trial_ends_at;
    if (patch.customerId) settings.stripe_customer_id = patch.customerId;
    if (patch.subscriptionId) settings.stripe_subscription_id = patch.subscriptionId;
    if (patch.periodEnd) settings.current_period_end = new Date(patch.periodEnd * 1000).toISOString();
    // Facturation au vehicule : on memorise la quantite reellement facturee par
    // Stripe, pour pouvoir la comparer a la flotte reelle sur la page de facturation.
    if (patch.billedVehicles != null) {
      settings.billed_vehicles = patch.billedVehicles;
      settings.billed_vehicles_at = new Date().toISOString();
    }
    await prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(patch.status ? { subscription_status: patch.status } : {}),
        ...(patch.plan ? { subscription_plan: patch.plan } : {}),
        settings_json: settings,
      },
    });
  }

  async function orgIdFromCustomer(customerId: string): Promise<string | null> {
    try {
      const c: any = await stripe!.customers.retrieve(customerId);
      return c && !c.deleted ? c.metadata?.orgId || null : null;
    } catch {
      return null;
    }
  }

  const obj: any = event.data.object;
  try {
    if (event.type === "checkout.session.completed") {
      const orgId = obj.client_reference_id || obj.metadata?.orgId;
      const interval = obj.metadata?.interval === "annual" ? "annual" : "monthly";
      // Offre unique facturee au vehicule : le "plan" ne porte plus que la periodicite.
      const billed = Number(obj.metadata?.vehicles);
      if (orgId) {
        await applyToOrg(orgId, {
          status: "active",
          plan: `fleet-${interval}`,
          customerId: obj.customer,
          subscriptionId: obj.subscription,
          billedVehicles: Number.isFinite(billed) && billed > 0 ? billed : null,
        });

        // Le client vient de payer : c'est le moment ou la relation commence,
        // et PGM le passait entierement sous silence.
        //
        // L'ENVOI EST ATTENDU. Je l'avais d'abord lance en arriere-plan, pour
        // ne pas retarder la reponse a Stripe. C'est exactement la faute qui
        // empechait le message de bienvenue de partir depuis des mois : sur
        // Vercel, l'instance est gelee des que la reponse part, et une promesse
        // flottante n'atteint jamais Resend. Aucun envoi, aucune erreur, rien.
        //
        // Attendre coute quelques centaines de millisecondes ; Stripe en
        // autorise vingt mille. Le try/catch garantit qu'un e-mail rate ne
        // renvoie jamais une erreur a Stripe, qui rejouerait l'evenement et
        // traiterait l'organisation deux fois.
        await (async () => {
          try {
            const org = await prisma.organization.findUnique({
              where: { id: orgId },
              select: {
                name: true,
                users: {
                  where: { role: { in: ["owner", "admin"] }, deleted_at: null },
                  select: { email: true, first_name: true },
                  orderBy: { created_at: "asc" },
                  take: 1,
                },
              },
            });
            const destinataire = org?.users?.[0];
            if (!destinataire?.email) return;

            const { priceFor } = await import("@/lib/pricing");
            const { sendSubscriptionConfirmation } = await import("@/lib/emails");
            const vehicules = Number.isFinite(billed) && billed > 0 ? billed : 1;

            await sendSubscriptionConfirmation(destinataire.email, destinataire.first_name || "", {
              orgName: org?.name || "votre organisation",
              vehicles: vehicules,
              interval: interval as "monthly" | "annual",
              amountHT: priceFor(vehicules, interval as "monthly" | "annual"),
            });
          } catch (e) {
            console.error("[email] Confirmation d'abonnement non envoyee :", e);
          }
        })();
      }
    } else if (event.type.startsWith("customer.subscription.")) {
      const orgId = await orgIdFromCustomer(obj.customer);
      if (orgId) {
        // On ne se fie pas a la photo transportee par l'evenement : elle peut
        // dater de plusieurs secondes et arriver dans le desordre. On redemande
        // l'abonnement a Stripe, qui repond toujours l'etat courant. Si l'appel
        // echoue, on retombe sur la photo, c'est mieux que rien.
        let vue: any = obj;
        if (obj?.id && event.type !== "customer.subscription.deleted") {
          try {
            vue = await stripe!.subscriptions.retrieve(obj.id);
          } catch (e) {
            console.error("[stripe] Abonnement non relu, on garde la photo de l'evenement :", e);
          }
        }

        const status = statutPourEvenement(event.type, vue?.status);
        const item = vue?.items?.data?.[0];
        const qty = Number(item?.quantity);
        // API 2025-03-31 : la fin de periode a migre sur la ligne d'abonnement.
        const periodEnd = vue?.current_period_end ?? item?.current_period_end ?? null;

        await applyToOrg(orgId, {
          status: status || undefined,
          customerId: obj.customer,
          subscriptionId: vue?.id || obj.id,
          periodEnd,
          billedVehicles: Number.isFinite(qty) && qty > 0 ? qty : null,
        });
      }
    } else if (event.type === "invoice.payment_failed") {
      const orgId = await orgIdFromCustomer(obj.customer);
      if (orgId) await applyToOrg(orgId, { status: "past_due" });
    }
  } catch (e: any) {
    console.error("stripe webhook handler error:", e);
    return NextResponse.json({ error: "handler" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
