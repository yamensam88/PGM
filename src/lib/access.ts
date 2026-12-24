import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { orgCan, type Feature } from "@/lib/plans";

/**
 * Etat d'acces d'une section.
 *
 *   "ouvert" : abonnement actif, rien a restreindre.
 *   "essai"  : periode d'essai. La page decide elle-meme ce qu'elle ouvre.
 *   "bloque" : ni abonnement actif ni essai — ecran de souscription.
 */
export type SectionAccess = "ouvert" | "essai" | "bloque";

export async function sectionAccess(feature: Feature | null): Promise<SectionAccess> {
  const session = (await getServerSession(authOptions)) as any;
  const orgId = session?.user?.organization_id;
  if (!orgId) return "ouvert";

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { subscription_plan: true, subscription_status: true },
  });

  if ((org?.subscription_status || "").toLowerCase() === "trialing") return "essai";
  if (feature && !orgCan(org, feature)) return "bloque";
  return "ouvert";
}

/**
 * Garde côté page (fiable, basé sur la session + la base — indépendant de tout en-tête).
 *
 * Renvoie true si la section doit être bloquée :
 *  - pendant l'essai : le simulateur, la reprise rétroactive, le RH et le
 *    diagnostic de marge restent fermés. C'est un choix commercial assumé :
 *    ces fonctions se consomment en une seule utilisation, et quelqu'un
 *    pourrait chiffrer son appel d'offres puis repartir sans jamais payer ;
 *  - sinon : bloquée tant que l'abonnement n'est pas actif (toutes les fonctions
 *    sont incluses dans l'offre unique facturée au véhicule).
 *
 * Les pages Direction (dashboard) et Exploitation (runs) n'appellent PAS ce garde.
 *
 * Les Paramètres, eux, n'utilisent plus ce garde tout ou rien : ils appellent
 * sectionAccess() et n'ouvrent pendant l'essai que l'onglet « Tarifs & Coûts ».
 * Les fermer entièrement rendait l'essai inerte — clients et grilles tarifaires
 * ne se créent QUE là, et une tournée exige un client : aucune tournée n'était
 * créable, et le tableau de bord d'un prospect restait à 0 €. Le garde-fou
 * contre l'usage gratuit, ce sont les plafonds de volume (TRIAL_LIMITS), pas
 * l'impossibilité de saisir ses propres données.
 */
export async function isSectionBlocked(feature: Feature | null): Promise<boolean> {
  return (await sectionAccess(feature)) !== "ouvert";
}
