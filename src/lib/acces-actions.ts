"use server";

import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { requireDirection } from "@/lib/authz";
import { clearFailedAttempts } from "@/lib/login-throttle";
import { IDENTIFIANT_VALIDE, genererMotDePasse, normaliserIdentifiant, prefixeMotDePasse } from "@/lib/acces-chauffeurs";

export type AccesDonne = { id: string; nom: string; identifiant: string; motDePasse: string };
type Echec = { ok: false; erreur: string };
const echec = (e: unknown): Echec => ({ ok: false, erreur: e instanceof Error ? e.message : "Erreur inattendue." });

/** Compte chauffeur d'une fiche : lien direct, sinon meme adresse. Jamais un compte de bureau. */
async function compteDe(orgId: string, d: { user_id: string | null; email: string | null }) {
  const parLien = d.user_id ? await prisma.user.findFirst({ where: { id: d.user_id, organization_id: orgId }, select: { id: true, email: true, role: true } }) : null;
  const u = parLien ?? (d.email ? await prisma.user.findFirst({ where: { email: d.email, organization_id: orgId }, select: { id: true, email: true, role: true } }) : null);
  if (u && u.role !== "driver") throw new Error(`Le compte « ${u.email} » est un compte de bureau : il se gère dans la liste des utilisateurs.`);
  return u;
}

/**
 * Pose les identifiants choisis. Une fiche sans compte en recoit un, avec un mot de
 * passe aleatoire que personne ne connait : il ne sert qu'une fois donnerMotsDePasse
 * appele. Aucun e-mail n'est envoye. La fiche garde son adresse e-mail.
 */
export async function enregistrerIdentifiants(lignes: { id: string; identifiant: string }[]): Promise<{ ok: true; crees: number; modifies: number } | Echec> {
  try {
    const orgId = (await requireDirection()).user.organization_id;
    if (!Array.isArray(lignes) || !lignes.length || lignes.length > 200) throw new Error("Aucun chauffeur sélectionné.");
    const voulus = lignes.map((l) => ({ id: String(l.id), identifiant: normaliserIdentifiant(String(l.identifiant)) }));
    const mauvais = voulus.find((v) => !IDENTIFIANT_VALIDE.test(v.identifiant));
    if (mauvais) throw new Error(`Identifiant refusé : « ${mauvais.identifiant} ». Lettres sans accent, chiffres, point et tiret, 3 caractères au moins.`);
    if (new Set(voulus.map((v) => v.identifiant)).size !== voulus.length) throw new Error("Deux chauffeurs ont le même identifiant.");

    let crees = 0, modifies = 0;
    for (const v of voulus) {
      const d = await prisma.driver.findFirst({ where: { id: v.id, organization_id: orgId, deleted_at: null }, select: { id: true, first_name: true, last_name: true, user_id: true, email: true } });
      if (!d) throw new Error("Chauffeur introuvable. Actualisez la page.");
      const compte = await compteDe(orgId, d);
      // isolation-ok : l'identifiant est unique sur toute la table, la recherche ne peut pas etre restreinte a un espace.
      const pris = await prisma.user.findFirst({ where: { email: { equals: v.identifiant, mode: "insensitive" }, ...(compte ? { id: { not: compte.id } } : {}) }, select: { id: true } });
      if (pris) throw new Error(`L'identifiant « ${v.identifiant} » est déjà pris. Choisissez-en un autre pour ${d.first_name} ${d.last_name}.`);
      if (compte) {
        if (compte.email !== v.identifiant) { await prisma.user.updateMany({ where: { id: compte.id, organization_id: orgId }, data: { email: v.identifiant } }); modifies++; }
        if (d.user_id !== compte.id) await prisma.driver.updateMany({ where: { id: d.id, organization_id: orgId }, data: { user_id: compte.id } });
      } else {
        const u = await prisma.user.create({ data: { organization_id: orgId, email: v.identifiant, password_hash: await bcrypt.hash(randomBytes(24).toString("hex"), 10), first_name: d.first_name, last_name: d.last_name, role: "driver", status: "active" } });
        await prisma.driver.updateMany({ where: { id: d.id, organization_id: orgId }, data: { user_id: u.id } });
        crees++;
      }
    }
    revalidatePath("/dispatch/settings");
    revalidatePath("/dispatch/optimisation");
    return { ok: true, crees, modifies };
  } catch (e) {
    return echec(e);
  }
}

/** Nouveau mot de passe pour chaque chauffeur choisi. Renvoye une seule fois : la base n'en garde que l'empreinte. */
export async function donnerMotsDePasse(ids: string[]): Promise<{ ok: true; acces: AccesDonne[] } | Echec> {
  try {
    const orgId = (await requireDirection()).user.organization_id;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw new Error("Aucun chauffeur sélectionné.");
    const drivers = await prisma.driver.findMany({ where: { id: { in: ids.map(String) }, organization_id: orgId, deleted_at: null }, select: { id: true, first_name: true, last_name: true, user_id: true, email: true }, orderBy: { last_name: "asc" } });
    // Tout est verifie avant la premiere ecriture : pas de liste a moitie changee.
    const comptes = [];
    for (const d of drivers) {
      const u = await compteDe(orgId, d);
      if (!u) throw new Error(`${d.first_name} ${d.last_name} n'a pas encore d'identifiant. Enregistrez-le d'abord.`);
      comptes.push({ d, u });
    }
    const acces: AccesDonne[] = [];
    for (const { d, u } of comptes) {
      const motDePasse = genererMotDePasse(prefixeMotDePasse(u.email));
      await prisma.user.updateMany({ where: { id: u.id, organization_id: orgId }, data: { password_hash: await bcrypt.hash(motDePasse, 10) } });
      await clearFailedAttempts(u.id);
      await prisma.sessionLog.create({ data: { user_id: u.id, organization_id: orgId, action: "PASSWORD_CHANGED", created_at: new Date() } }).catch(() => {});
      acces.push({ id: d.id, nom: `${d.first_name} ${d.last_name}`.replace(/\s+/g, " ").trim(), identifiant: u.email, motDePasse });
    }
    revalidatePath("/dispatch/settings");
    return { ok: true, acces };
  } catch (e) {
    return echec(e);
  }
}
