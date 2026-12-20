import "server-only";
import prisma from "@/lib/prisma";

/**
 * observability.ts — journalisation des erreurs dans la base de l'organisation.
 *
 * Pourquoi ici et pas chez un prestataire : PGM n'a aucun compte de supervision,
 * et en attendre un revenait a ne rien journaliser du tout. Les erreurs sont donc
 * ecrites dans events_log, la table qui porte deja l'historique d'exploitation,
 * et relues dans le Super Admin. Le jour ou un vrai outil est branche, ce fichier
 * est le seul point a modifier.
 *
 * Regle absolue : aucune donnee personnelle dans un journal d'erreur. Ni nom, ni
 * e-mail, ni telephone, ni plaque. Seulement l'organisation, la route et la pile.
 */

export const ERROR_EVENT_TYPE = "app_error";

/** Coupe une chaine et retire les valeurs qui ressemblent a une donnee personnelle. */
function sanitize(value: unknown, max = 2000): string {
  let s = String(value ?? "");
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]");
  s = s.replace(/\b(?:\+33|0)[1-9](?:[ .-]?\d{2}){4}\b/g, "[tel]");
  s = s.replace(/\b[A-Z]{2}-\d{3}-[A-Z]{2}\b/gi, "[plaque]");
  return s.length > max ? s.slice(0, max) + "…" : s;
}

export interface AppErrorInput {
  organizationId: string;
  message: string;
  stack?: string | null;
  route?: string | null;
  /** "client" (navigateur) ou "server". */
  origin?: "client" | "server";
  digest?: string | null;
}

/**
 * Enregistre une erreur. Ne leve jamais : une panne de journalisation ne doit pas
 * ajouter une panne a la panne.
 */
export async function logAppError(input: AppErrorInput): Promise<void> {
  try {
    if (!input.organizationId) return;
    await prisma.eventsLog.create({
      data: {
        organization_id: input.organizationId,
        event_type: ERROR_EVENT_TYPE,
        source: input.origin === "client" ? "mobile_app" : "system",
        metadata_json: {
          message: sanitize(input.message, 500),
          stack: input.stack ? sanitize(input.stack, 4000) : null,
          route: input.route ? sanitize(input.route, 300) : null,
          digest: input.digest ? sanitize(input.digest, 100) : null,
          origin: input.origin || "server",
          at: new Date().toISOString(),
        },
      },
    });
  } catch {
    // volontairement silencieux
  }
}

/**
 * Enveloppe une action serveur : en cas d'exception, l'erreur est journalisee
 * puis relancee telle quelle, pour ne rien changer au comportement existant.
 */
export async function withErrorLogging<T>(
  organizationId: string,
  route: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (e: any) {
    await logAppError({
      organizationId,
      message: e?.message || String(e),
      stack: e?.stack || null,
      route,
      origin: "server",
    });
    throw e;
  }
}
