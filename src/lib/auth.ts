import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import {
  isLockedOut,
  recordFailedAttempt,
  clearFailedAttempts,
  LOCKOUT_MESSAGE,
} from "@/lib/login-throttle";

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Identifiant", type: "text", placeholder: "ex: jean.dupont ou admin" },
        password: { label: "Mot de passe", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("Email et mot de passe requis.");
        }

        // isolation-ok : la connexion precede l'organisation. L'identifiant est
        // unique sur toute la base, donc la recherche ne peut pas etre filtree ici.
        const exact = await prisma.user.findFirst({
          where: { email: credentials.email },
        });
        // Un telephone met une majuscule au debut et parfois une espace a la fin.
        // isolation-ok : meme raison que ci-dessus.
        const user = exact ?? await prisma.user.findFirst({
          where: { email: credentials.email.trim().toLowerCase() },
        });

        // Message volontairement identique pour un compte inexistant et un mot de passe faux :
        // preciser lequel des deux est en cause permet d'enumerer les comptes existants.
        if (!user) {
          throw new Error("Identifiant ou mot de passe incorrect.");
        }

        // Limitation des tentatives : sans cela, la politique de mot de passe ne protege rien.
        if (await isLockedOut(user.id)) {
          throw new Error(LOCKOUT_MESSAGE);
        }

        if (user.status === "suspended") {
          throw new Error("Ce compte est suspendu. Contactez l'administrateur de votre espace.");
        }

        // La colonne deleted_at existe sur users mais n'etait lue nulle part.
        // Aujourd'hui la suppression d'un compte est definitive, donc le cas ne
        // se presente pas ; le jour ou l'archivage remplace la suppression — et
        // il le devrait, pour garder la trace des connexions — un compte
        // archive resterait utilisable sans cette ligne. Un salarie parti qui
        // se reconnecte, c'est le genre d'oubli qu'on decouvre trop tard.
        if (user.deleted_at) {
          throw new Error("Identifiant ou mot de passe incorrect.");
        }

        const isValid = await bcrypt.compare(credentials.password, user.password_hash);

        if (!isValid) {
          await recordFailedAttempt(user.id, user.organization_id);
          throw new Error("Identifiant ou mot de passe incorrect.");
        }

        await clearFailedAttempts(user.id);

        // --- AUDIT LOGGING ---
        const now = new Date();
        await prisma.user.update({
          where: { id: user.id },
          data: {
             last_login_at: now,
             last_active_at: now,
          }
        });

        await prisma.sessionLog.create({
           data: {
              user_id: user.id,
              organization_id: user.organization_id,
              action: "LOGIN",
              created_at: now
           }
        });
        // ---------------------

        return {
          id: user.id,
          email: user.email,
          role: user.role,
          organization_id: user.organization_id,
          first_name: user.first_name,
          last_name: user.last_name,
          permissions: (user as any).permissions,
        };
      },
    }),
  ],
  session: {
    strategy: "jwt",
    // 12 h glissantes au lieu de 30 jours : un poste d'exploitation partage ne doit pas
    // rester ouvert un mois sur les couts de revient et les donnees RH de l'entreprise.
    maxAge: 12 * 60 * 60,
    updateAge: 60 * 60,
  },
  callbacks: {
    async jwt({ token, user }: { token: any, user: any }) {
      if (user) {
        token.role = user.role;
        token.organization_id = user.organization_id;
        token.first_name = user.first_name;
        token.last_name = user.last_name;
        token.permissions = (user as any).permissions;
      }
      return token;
    },
    async session({ session, token }: { session: any, token: any }) {
      if (token && session.user) {
        session.user.id = token.sub;
        session.user.role = token.role;
        session.user.organization_id = token.organization_id;
        session.user.first_name = token.first_name;
        session.user.last_name = token.last_name;
        session.user.permissions = token.permissions;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  // SÉCURITÉ : aucun secret de repli. NextAuth refuse de signer les sessions en prod si NEXTAUTH_SECRET est absent.
  secret: process.env.NEXTAUTH_SECRET,
};
