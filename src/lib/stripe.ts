import Stripe from "stripe";

/** Client Stripe — null si la clé n'est pas configurée (repli propre, pas de crash). */
// Sur Vercel (serverless), le client HTTP Node par défaut du SDK peut échouer
// (« An error occurred with our connection to Stripe »). On force le client basé sur fetch.
// La clé peut contenir un retour-ligne/espace parasite collé depuis Vercel
// ("invalid header value"). On retire tout caractère d'espacement (les clés Stripe n'en ont pas).
const STRIPE_KEY = (process.env.STRIPE_SECRET_KEY || "").replace(/\s+/g, "");
export const stripe = STRIPE_KEY
  ? new Stripe(STRIPE_KEY, {
      httpClient: Stripe.createFetchHttpClient(),
      maxNetworkRetries: 2,
    })
  : null;

export function stripeKeyDebug(): { len: number; prefix: string; suffix: string; mode: string } {
  return {
    len: STRIPE_KEY.length,
    prefix: STRIPE_KEY.slice(0, 8),
    suffix: STRIPE_KEY.slice(-4),
    mode: STRIPE_KEY.startsWith("sk_live_") ? "live" : STRIPE_KEY.startsWith("sk_test_") ? "test" : "inconnu",
  };
}

/**
 * Price ID Stripe de l'offre unique, facturee AU VEHICULE.
 *
 * Cote Stripe, ce price doit etre cree en mode « tarification par paliers »
 * (graduated), avec exactement les memes tranches que lib/pricing.ts :
 *   1 a 5 vehicules   -> 29 EUR
 *   6 a 15 vehicules  -> 22 EUR
 *   16 et au-dela     -> 16 EUR
 * La quantite envoyee au Checkout est le nombre de vehicules actifs.
 *
 * Les anciennes variables STRIPE_PRICE_STARTER_* / STRIPE_PRICE_PRO_* ne sont
 * plus lues : les paliers n'existent plus.
 */
export function fleetPriceId(interval: "monthly" | "annual"): string | null {
  const clean = (v?: string) => (v || "").replace(/\s+/g, "") || null;
  return interval === "annual"
    ? clean(process.env.STRIPE_PRICE_FLEET_ANNUAL)
    : clean(process.env.STRIPE_PRICE_FLEET_MONTHLY);
}

export function appBaseUrl(): string {
  const u = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "https://pgm-ruddy.vercel.app";
  return u.replace(/\/$/, "");
}
