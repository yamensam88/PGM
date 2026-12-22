"use server";

import prisma from "@/lib/prisma";
import { Resend } from "resend";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { assertStrongPassword } from "@/lib/password";

const resend = new Resend(process.env.RESEND_API_KEY);

/**
 * Un identifiant ressemble-t-il a une adresse e-mail exploitable ?
 *
 * La colonne `email` de la table users sert d'IDENTIFIANT DE CONNEXION. Sur cette
 * base, 17 comptes sur 31 y portent un nom d'utilisateur (« sami », « fuentes.pgm »)
 * et non une adresse. Pour ceux-la, l'ancien code posait un jeton, appelait Resend
 * avec une destination invalide, puis annoncait « un e-mail a ete envoye ».
 * L'utilisateur attendait un message qui ne partirait jamais.
 */
function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((value || "").trim());
}

export type PasswordResetOutcome =
  /** Un e-mail est parti (ou le compte n'existe pas : meme reponse, pour ne pas reveler lequel). */
  | "sent_or_unknown"
  /** Le compte existe mais son identifiant n'est pas une adresse : seul un responsable peut agir. */
  | "no_email"
  /** L'envoi a echoue cote serveur. */
  | "send_failed";

export async function requestPasswordReset(
  formData: FormData
): Promise<{ success: boolean; outcome?: PasswordResetOutcome; error?: string }> {
  try {
    const identifier = ((formData.get("email") as string) || "").trim();
    if (!identifier) throw new Error("Identifiant requis.");

    // isolation-ok : recherche du compte a la connexion, avant toute session.
    // C'est cette requete qui ETABLIT l'organisation ; elle ne peut pas en dependre.
    const user = await prisma.user.findUnique({ where: { email: identifier } });

    // Compte inconnu : meme reponse qu'un envoi reussi, pour ne pas reveler
    // quels identifiants existent.
    if (!user) return { success: true, outcome: "sent_or_unknown" };

    if (!looksLikeEmail(user.email)) {
      return { success: true, outcome: "no_email" };
    }

    const resetToken = crypto.randomBytes(32).toString("hex");
    const resetTokenExpires = new Date(Date.now() + 3600 * 1000); // 1 heure

    await prisma.user.update({
      where: { id: user.id },
      data: { reset_token: resetToken, reset_token_expires: resetTokenExpires },
    });

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
    const baseUrl = appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl;
    const resetLink = `${baseUrl}/reset-password?token=${resetToken}`;

    // Expediteur : tant que RESEND_FROM n'est pas renseigne avec un domaine verifie,
    // Resend n'accepte que l'adresse de bac a sable, qui ne distribue qu'au titulaire
    // du compte Resend. Aucun client ne recevra donc son lien.
    const from = process.env.RESEND_FROM || "PGM <onboarding@resend.dev>";

    try {
      const sent = await resend.emails.send({
        from,
        to: user.email,
        subject: "Réinitialisation de votre mot de passe PGM",
        html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
           <h2 style="color: #171a1f;">Réinitialisation de mot de passe</h2>
           <p>Bonjour ${user.first_name || "utilisateur"},</p>
           <p>Vous avez demandé à réinitialiser le mot de passe de votre compte PGM.</p>
           <p>Cliquez sur le bouton ci-dessous pour en choisir un nouveau :</p>
           <a href="${resetLink}" style="display: inline-block; padding: 12px 24px; background-color: #4f46e5; color: white; text-decoration: none; border-radius: 6px; margin: 20px 0; font-weight: bold;">Réinitialiser mon mot de passe</a>
           <p>Ce lien expire dans une heure.</p>
           <p style="color: #666; font-size: 13px;">Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe actuel reste inchangé.</p>
        </div>
      `,
      });
      if ((sent as any)?.error) {
        console.error("Resend a refuse l'envoi :", (sent as any).error);
        return { success: false, outcome: "send_failed" };
      }
    } catch (sendErr) {
      console.error("Echec d'envoi du lien de reinitialisation :", sendErr);
      return { success: false, outcome: "send_failed" };
    }

    return { success: true, outcome: "sent_or_unknown" };
  } catch (err: any) {
    console.error("Erreur requestPasswordReset:", err);
    return { success: false, outcome: "send_failed", error: "Impossible d'envoyer l'e-mail pour le moment." };
  }
}

export async function performPasswordReset(formData: FormData) {
  try {
    const token = formData.get("token") as string;
    const password = formData.get("password") as string;

    if (!token || !password) throw new Error("Paramètres manquants.");

    // isolation-ok : reinitialisation de mot de passe, avant toute session.
  const user = await prisma.user.findFirst({
      where: {
        reset_token: token,
        reset_token_expires: { gt: new Date() }
      }
    });

    if (!user) throw new Error("Ce lien de réinitialisation est invalide ou a expiré.");

    // Meme politique que partout ailleurs (12 car. mini + controle des fuites connues).
    // L'ancien seuil de 6 caracteres laissait passer des mots de passe triviaux.
    await assertStrongPassword(password, {
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
    });

    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password_hash: hashedPassword,
        reset_token: null,
        reset_token_expires: null
      }
    });

    return { success: true };
  } catch (err: any) {
    console.error("Erreur performPasswordReset:", err);
    return { success: false, error: err.message || "Erreur lors de la réinitialisation de votre mot de passe." };
  }
}
