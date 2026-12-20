/**
 * login-throttle.ts — Limitation des tentatives de connexion.
 *
 * Sans cela, une politique de mot de passe ne sert a rien : un attaquant essaie simplement
 * des milliers de combinaisons. L'application tournant en serverless (Vercel), un compteur en
 * memoire ne survivrait pas d'une requete a l'autre : on s'appuie sur la table session_logs,
 * qui existe deja, en reutilisant la colonne `action`.
 */

import prisma from "@/lib/prisma";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_WINDOW_MINUTES = 15;

export const ACTION_LOGIN_FAILED = "LOGIN_FAILED";

function windowStart(): Date {
  return new Date(Date.now() - LOCKOUT_WINDOW_MINUTES * 60 * 1000);
}

/** Nombre d'echecs recents pour ce compte. */
export async function recentFailureCount(userId: string): Promise<number> {
  try {
    // isolation-ok : compteur par compte, avant qu'une organisation soit connue.
    return await prisma.sessionLog.count({
      where: { user_id: userId, action: ACTION_LOGIN_FAILED, created_at: { gte: windowStart() } },
    });
  } catch {
    return 0; // jamais bloquer une connexion legitime a cause d'une erreur de compteur
  }
}

/** true si le compte doit etre temporairement refuse. */
export async function isLockedOut(userId: string): Promise<boolean> {
  return (await recentFailureCount(userId)) >= MAX_FAILED_ATTEMPTS;
}

export async function recordFailedAttempt(userId: string, organizationId: string): Promise<void> {
  try {
    await prisma.sessionLog.create({
      data: { user_id: userId, organization_id: organizationId, action: ACTION_LOGIN_FAILED, created_at: new Date() },
    });
  } catch {
    /* le compteur ne doit jamais casser le flux d'authentification */
  }
}

export async function clearFailedAttempts(userId: string): Promise<void> {
  try {
    // isolation-ok : purge des echecs d'UN compte, identifie par sa cle primaire.
    await prisma.sessionLog.deleteMany({
      where: { user_id: userId, action: ACTION_LOGIN_FAILED },
    });
  } catch {
    /* idem */
  }
}

export const LOCKOUT_MESSAGE = `Trop de tentatives infructueuses. Ce compte est bloque pendant ${LOCKOUT_WINDOW_MINUTES} minutes. Utilisez "Mot de passe oublie ?" si besoin.`;
