import { Resend } from "resend";
import { TRIAL_DURATION_DAYS } from "@/lib/plans";
import { formatEurosCents, withVat } from "@/lib/pricing";

const resend = new Resend(process.env.RESEND_API_KEY || "re_missing_api_key");

/**
 * Expediteur des messages sortants.
 *
 * L'adresse de repli `onboarding@resend.dev` est l'adresse de bac a sable de
 * Resend : elle n'accepte d'envoyer qu'au proprietaire du compte. Tout message
 * destine a un client part donc dans le vide, sans erreur visible nulle part.
 * Pour que les e-mails partent reellement, il faut verifier un domaine chez
 * Resend et poser RESEND_FROM sur Vercel.
 */
const fromEmail = process.env.RESEND_FROM || "PGM <onboarding@resend.dev>";

/** Vrai tant que l'expediteur est l'adresse de bac a sable de Resend. */
export const EMAIL_SANDBOX = !process.env.RESEND_FROM;

/**
 * Un envoi rate ne doit jamais faire echouer l'action en cours, mais il ne doit
 * pas disparaitre non plus : sans trace, personne ne sait que les clients ne
 * recoivent rien. C'est exactement la panne qui court aujourd'hui.
 */
function signaler(quoi: string, destinataire: string, erreur: unknown) {
  const detail = erreur instanceof Error ? erreur.message : String(erreur);
  const domaine = destinataire.includes("@") ? destinataire.split("@")[1] : "?";
  console.error(
    `[email] ${quoi} NON ENVOYE vers @${domaine} : ${detail}` +
      (EMAIL_SANDBOX
        ? " — RESEND_FROM n'est pas defini : l'expediteur de bac a sable n'ecrit qu'au proprietaire du compte Resend."
        : "")
  );
}

/** Un identifiant de connexion n'est pas forcement une adresse e-mail. */
function estUneAdresse(v: string): boolean {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

export async function sendWelcomeEmail(to: string, ownerName: string, orgName: string) {
  if (!estUneAdresse(to)) {
    console.error("[email] Bienvenue non envoye : l'identifiant du compte n'est pas une adresse e-mail.");
    return;
  }
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
    await resend.emails.send({
      from: fromEmail,
      to,
      subject: `Bienvenue sur PGM, ${ownerName} !`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #0A2540;">Bienvenue sur PGM (Pilotage Gestion Maîtrise)</h2>
           <p>Bonjour ${ownerName},</p>
           <p>Nous sommes ravis d'accueillir <strong>${orgName}</strong> sur notre plateforme.</p>
           <p>Votre période d'essai de ${TRIAL_DURATION_DAYS} jours vient de commencer. Vous avez maintenant accès à l'ensemble de nos fonctionnalités d'exploitation, de suivi RH et de pilotage financier.</p>
           <div style="margin: 30px 0;">
             <a href="${appUrl}/login" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Accéder à mon espace</a>
           </div>
           <p>Si vous avez la moindre question, n'hésitez pas à répondre directement à cet e-mail.</p>
           <p>À très vite sur PGM !</p>
        </div>
      `
    });
  } catch (error) {
    signaler("Message de bienvenue", to, error);
  }
}

export async function sendTrialWarningEmail(to: string, ownerName: string) {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
    await resend.emails.send({
      from: fromEmail,
      to,
      subject: "⚠️ Il ne vous reste que 48h d'essai sur PGM",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #4f46e5;">Votre essai gratuit expire bientôt</h2>
           <p>Bonjour ${ownerName},</p>
           <p>Votre période d'essai gratuit sur PGM prend fin dans <strong>48 heures</strong>.</p>
           <p>Pour continuer à utiliser la plateforme sans interruption de service, pensez à configurer votre facturation dès maintenant.</p>
           <div style="margin: 30px 0;">
             <a href="${appUrl}/dispatch/settings/billing" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Configurer ma facturation</a>
           </div>
        </div>
      `
    });
  } catch (error) {
    signaler("Alerte fin d'essai", to, error);
  }
}

export async function sendRenewalWarningEmail(to: string, ownerName: string, daysLeft: number) {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000';
    await resend.emails.send({
      from: fromEmail,
      to,
      subject: `Information : Renouvellement de votre abonnement PGM dans ${daysLeft} jours`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #4f46e5;">Renouvellement imminent</h2>
           <p>Bonjour ${ownerName},</p>
           <p>Nous vous informons que votre abonnement PGM se renouvellera automatiquement dans <strong>${daysLeft} jours</strong>.</p>
           <p>Vous n'avez aucune action à effectuer si vous souhaitez conserver votre offre actuelle.</p>
           <div style="margin: 30px 0;">
             <a href="${appUrl}/dispatch/settings/billing" style="background-color: #f1f5f9; color: #0f172a; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; border: 1px solid #cbd5e1;">Gérer mon abonnement</a>
           </div>
        </div>
      `
    });
  } catch (error) {
    signaler("Alerte renouvellement", to, error);
  }
}

export async function sendInvoiceEmail(to: string, ownerName: string, amount: number) {
  try {
    await resend.emails.send({
      from: fromEmail,
      to,
      subject: `Votre reçu de paiement PGM (${amount}€)`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #10b981;">Paiement confirmé</h2>
           <p>Bonjour ${ownerName},</p>
           <p>Nous avons bien reçu votre paiement de <strong>${amount}€</strong> pour votre abonnement PGM.</p>
           <p>Vous retrouverez votre facture téléchargeable directement dans votre espace client.</p>
           <p>Merci pour votre confiance !</p>
        </div>
      `
    });
  } catch (error) {
    signaler("Facture", to, error);
  }
}

/**
 * Confirmation d'abonnement.
 *
 * Le webhook Stripe mettait l'organisation en << actif >> et c'est tout :
 * personne n'etait prevenu. Le client venait de payer, et le produit ne lui
 * disait rien. C'est le moment ou la relation commerciale commence, et PGM le
 * passait sous silence.
 *
 * Le montant annonce est recalcule depuis NOTRE grille, pas repris de Stripe :
 * c'est le seul moyen d'etre certain qu'il correspond a ce qui etait affiche
 * avant le paiement. Il est dit HT, parce qu'il l'est.
 */
export async function sendSubscriptionConfirmation(
  to: string,
  ownerName: string,
  details: { orgName: string; vehicles: number; interval: "monthly" | "annual"; amountHT: number }
) {
  if (!estUneAdresse(to)) {
    console.error("[email] Confirmation d'abonnement non envoyee : identifiant sans adresse e-mail.");
    return;
  }
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
    const euros = (x: number) =>
      `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € HT`;
    const periode = details.interval === "annual" ? "par an" : "par mois";
    const vehicules = `${details.vehicles} véhicule${details.vehicles > 1 ? "s" : ""}`;

    await resend.emails.send({
      from: fromEmail,
      to,
      subject: `Votre abonnement PGM est actif — ${vehicules}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #0A2540;">Votre abonnement est actif</h2>
           <p>Bonjour ${ownerName},</p>
           <p>L'abonnement de <strong>${details.orgName}</strong> est en place. Toutes les fonctions
              de PGM sont ouvertes, sans limite de tournées ni de véhicules.</p>
           <table style="width:100%; border-collapse:collapse; margin:24px 0; font-size:14px;">
             <tr style="border-bottom:1px solid #e5e7eb;">
               <td style="padding:10px 0; color:#64748b;">Flotte couverte</td>
               <td style="padding:10px 0; text-align:right; font-weight:600;">${vehicules}</td>
             </tr>
             <tr style="border-bottom:1px solid #e5e7eb;">
               <td style="padding:10px 0; color:#64748b;">Périodicité</td>
               <td style="padding:10px 0; text-align:right; font-weight:600;">${details.interval === "annual" ? "Annuelle (deux mois offerts)" : "Mensuelle"}</td>
             </tr>
             <tr>
               <td style="padding:10px 0; color:#64748b;">Montant</td>
               <td style="padding:10px 0; text-align:right; font-weight:700;">${euros(details.amountHT)} ${periode}<br><span style="font-weight:400; color:#64748b;">soit ${formatEurosCents(withVat(details.amountHT))} TTC</span></td>
             </tr>
           </table>
           <p style="font-size:13px; color:#64748b;">Votre facture et votre moyen de paiement se gèrent
              depuis Abonnement &gt; Gérer mon abonnement. Si votre flotte change, le montant suit :
              un véhicule qui sort de la flotte sort de la facture.</p>
           <div style="margin: 28px 0;">
             <a href="${appUrl}/dispatch/settings/billing" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Voir mon abonnement</a>
           </div>
           <p>Merci de votre confiance.</p>
        </div>
      `,
    });
  } catch (error) {
    signaler("Confirmation d'abonnement", to, error);
  }
}

export async function sendDeliveryAlertEmail(to: string, alert: { portal?: string; title: string; message?: string }) {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
    await resend.emails.send({
      from: fromEmail,
      to,
      subject: `[PGM] Alerte livraison \u2014 ${alert.title}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #e11d48;">\u26a0\ufe0f Alerte livraison \u2014 ${alert.portal || "Portail"}</h2>
           <p style="font-size:16px;font-weight:bold;color:#0f172a;">${alert.title}</p>
           <p style="color:#475569;">${alert.message || ""}</p>
           <div style="margin: 28px 0;">
             <a href="${appUrl}/dispatch/tracking" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Voir le suivi des livraisons</a>
           </div>
           <p style="font-size:12px;color:#94a3b8;">Alerte automatique de l\u2019agent de suivi PGM.</p>
        </div>
      `
    });
  } catch (error) {
    signaler("Alerte livraison", to, error);
  }
}

/**
 * Le point hebdomadaire. Contrairement aux autres messages, celui-ci part sans
 * qu'on l'ait demande : il doit donc etre irreprochable sur deux points.
 * D'abord ne jamais partir dans le vide — buildDigest le dit par worthSending,
 * et l'appelant s'y tient. Ensuite offrir une sortie, qui est dans le pied du
 * message. Un envoi automatique sans porte de sortie se termine en plainte.
 */
export async function sendWeeklyDigest(
  to: string,
  digest: { worthSending: boolean; orgName: string },
  subject: string,
  html: string
) {
  if (!estUneAdresse(to)) {
    console.error("[email] Point hebdomadaire non envoye : l'identifiant du compte n'est pas une adresse e-mail.");
    return false;
  }
  if (!digest.worthSending) return false;
  try {
    await resend.emails.send({ from: fromEmail, to, subject, html });
    return true;
  } catch (error) {
    signaler("Point hebdomadaire", to, error);
    return false;
  }
}
