"use server";

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { assertBelongsToOrg, assertCanOperateRun, getMasterOrgId, requireRole, requireSession } from "@/lib/authz";
import { EVENT_TOURNEE, JOURS_CONSERVATION, jourParis, lireTournee, relireTournee, type StatutArret } from "@/lib/tournee-commune";

type Reponse = { ok: true } | { ok: false; erreur: string; confirmer?: boolean };
const echec = (e: unknown): Reponse => ({ ok: false, erreur: e instanceof Error ? e.message : "Erreur inattendue." });

/** Fonction en rodage : reservee a notre societe, comme le Suivi Livraisons. */
async function exigerExploitation() {
  const session = await requireRole(["dispatcher", "manager"]);
  if ((await getMasterOrgId()) !== session.user.organization_id) throw new Error("Interface réservée.");
  return session;
}

/** Envoie la tournee calculee au chauffeur choisi, pour un jour donne. Une seule par chauffeur et par jour. */
export async function publierTournee(driverId: string, date: string, contenu: unknown, remplacer = false): Promise<Reponse> {
  try {
    const session = await exigerExploitation();
    const orgId = session.user.organization_id;
    if (!driverId) throw new Error("Choisissez un chauffeur.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < jourParis() || date > jourParis(new Date(), 14)) {
      throw new Error("Choisissez une date entre aujourd'hui et dans deux semaines.");
    }
    await assertBelongsToOrg("driver", driverId, orgId);
    const tournee = lireTournee(contenu);
    const jour = new Date(`${date}T00:00:00Z`);
    const cle = { organization_id: orgId, event_type: EVENT_TOURNEE, driver_id: driverId, event_timestamp: jour };

    const deja = await prisma.eventsLog.findMany({ where: { ...cle, organization_id: orgId }, select: { metadata_json: true } });
    if (deja.length && !remplacer) {
      const faits = deja.reduce((n, d) => n + Object.keys(relireTournee(d.metadata_json)?.done ?? {}).length, 0);
      return {
        ok: false,
        confirmer: true,
        erreur: faits
          ? `Ce chauffeur a déjà une tournée ce jour-là, et ${faits} arrêt(s) y sont déjà pointés. La remplacer efface ce pointage.`
          : "Ce chauffeur a déjà une tournée ce jour-là. Elle sera remplacée.",
      };
    }
    await prisma.$transaction([
      // Adresses de destinataires : rien n'est garde au-dela du delai annonce.
      prisma.eventsLog.deleteMany({
        where: { organization_id: orgId, event_type: EVENT_TOURNEE, event_timestamp: { lt: new Date(`${jourParis(new Date(), -JOURS_CONSERVATION)}T00:00:00Z`) } },
      }),
      prisma.eventsLog.deleteMany({ where: { ...cle, organization_id: orgId } }),
      prisma.eventsLog.create({
        data: { ...cle, source: "admin_panel", metadata_json: { ...tournee, date, publie_le: new Date().toISOString(), done: {} } },
      }),
    ]);
    revalidatePath("/dispatch/optimisation");
    revalidatePath("/driver");
    return { ok: true };
  } catch (e) {
    return echec(e);
  }
}

export async function supprimerTournee(id: string): Promise<Reponse> {
  try {
    const session = await exigerExploitation();
    await prisma.eventsLog.deleteMany({ where: { id, organization_id: session.user.organization_id, event_type: EVENT_TOURNEE } });
    revalidatePath("/dispatch/optimisation");
    revalidatePath("/driver");
    return { ok: true };
  } catch (e) {
    return echec(e);
  }
}

/**
 * Pointe un arret (ou annule le pointage). Un chauffeur ne pointe que SA tournee.
 * L'ecriture ne touche que la cle de cet arret : deux pointages rapproches ne
 * s'ecrasent pas, ce que ferait une relecture suivie d'une reecriture complete.
 */
export async function pointerArret(id: string, index: number, statut: StatutArret | null, quand?: string): Promise<Reponse> {
  try {
    const session = await requireSession();
    const orgId = session.user.organization_id;
    const ligne = await prisma.eventsLog.findFirst({
      where: { id, organization_id: orgId, event_type: EVENT_TOURNEE },
      select: { driver_id: true, metadata_json: true },
    });
    if (!ligne) throw new Error("Cette tournée n'existe plus. Actualisez la page.");
    await assertCanOperateRun({ driver_id: ligne.driver_id });
    const t = relireTournee(ligne.metadata_json);
    if (!t || !Number.isInteger(index) || index < 0 || index >= t.stops.length) throw new Error("Arrêt inconnu.");

    const chemin = ["done", String(index)];
    if (statut === null) {
      await prisma.$executeRaw`UPDATE events_log SET metadata_json = metadata_json #- ${chemin}::text[] WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`;
    } else {
      if (statut !== "livre" && statut !== "non_livre") throw new Error("Statut inconnu.");
      // Pointage fait hors reseau : l'heure du telephone est gardee si elle est plausible.
      const dit = quand ? Date.parse(quand) : NaN;
      const now = Date.now();
      const at = new Date(dit <= now && dit > now - 24 * 3600 * 1000 ? dit : now).toISOString();
      const valeur = JSON.stringify({ s: statut, at });
      await prisma.$executeRaw`UPDATE events_log SET metadata_json = jsonb_set(metadata_json, ${chemin}::text[], ${valeur}::jsonb, true) WHERE id = ${id}::uuid AND organization_id = ${orgId}::uuid`;
    }
    return { ok: true };
  } catch (e) {
    return echec(e);
  }
}
