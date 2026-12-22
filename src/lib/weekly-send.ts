/**
 * L'envoi du point hebdomadaire.
 *
 * Separe de toute route : il est declenche par la tache quotidienne le lundi,
 * parce que l'offre Hobby de Vercel n'autorise que deux taches planifiees et
 * qu'elles sont deja prises. Le garder ici permet aussi de le declencher a la
 * main, sans dupliquer une ligne de logique.
 */
import prisma from "@/lib/prisma";
import { buildDigest, digestSubject, digestHtml } from "@/lib/weekly-digest";
import { sendWeeklyDigest } from "@/lib/emails";
import { auditRuns } from "@/lib/data-audit";

export async function envoyerPointHebdomadaire(reference?: Date): Promise<number> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
  const now = reference ?? new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  // Semaine ecoulee : du lundi au dimanche precedant le jour d'envoi.
  const jourSemaine = today.getUTCDay(); // 0 = dimanche
  const dimanche = new Date(today);
  dimanche.setUTCDate(today.getUTCDate() - (jourSemaine === 0 ? 7 : jourSemaine));
  const lundi = new Date(dimanche);
  lundi.setUTCDate(dimanche.getUTCDate() - 6);
  const lundiPrecedent = new Date(lundi);
  lundiPrecedent.setUTCDate(lundi.getUTCDate() - 7);
  const dimanchePrecedent = new Date(lundi);
  dimanchePrecedent.setUTCDate(lundi.getUTCDate() - 1);

  const debutDuMois = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

  const champs = {
    id: true,
    date: true,
    revenue_calculated: true,
    cost_driver: true,
    cost_vehicle: true,
    cost_fuel: true,
    margin_net: true,
    driver: { select: { first_name: true, last_name: true } },
    vehicle: { select: { plate_number: true } },
  } as const;

  const nombre = (v: unknown) => {
    const x = Number(v ?? 0);
    return Number.isFinite(x) ? x : 0;
  };
  const enDigest = (r: any) => ({
    id: r.id,
    date: r.date,
    driverName: r.driver ? `${r.driver.first_name ?? ""} ${r.driver.last_name ?? ""}`.trim() : null,
    vehiclePlate: r.vehicle?.plate_number ?? null,
    revenue: nombre(r.revenue_calculated),
    costDriver: nombre(r.cost_driver),
    costVehicle: nombre(r.cost_vehicle),
    costFuel: nombre(r.cost_fuel),
    margin: nombre(r.margin_net),
  });

  // isolation-ok : on parcourt tous les espaces pour envoyer a CHACUN le sien.
  // Le contenu de chaque message, lui, est filtre par org.id a chaque requete.
  const organisations = await prisma.organization.findMany({
    where: { subscription_status: { in: ["active", "trialing"] } },
    include: { users: { where: { role: { in: ["owner", "admin"] } } } },
  });

  let envoyes = 0;
  let ignores = 0;

  for (const org of organisations) {
    try {
      const [semaine, precedente, vehicules, duMois] = await Promise.all([
        prisma.dailyRun.findMany({
          where: { organization_id: org.id, status: "completed", date: { gte: lundi, lte: dimanche } },
          select: champs,
        }),
        prisma.dailyRun.findMany({
          where: {
            organization_id: org.id,
            status: "completed",
            date: { gte: lundiPrecedent, lte: dimanchePrecedent },
          },
          select: champs,
        }),
        prisma.vehicle.findMany({
          where: { organization_id: org.id, status: "active" },
          select: {
            id: true,
            plate_number: true,
            monthly_km_limit: true,
            extra_km_cost: true,
            ownership_type: true,
          },
        }),
        prisma.dailyRun.findMany({
          where: { organization_id: org.id, status: "completed", date: { gte: debutDuMois, lte: today } },
          select: { vehicle_id: true, km_total: true },
        }),
      ]);

      // Kilometres du mois par vehicule, sur km_total : la meme valeur que le
      // calcul des couts, et que l'ecran Vehicules.
      const kmParVehicule = new Map<string, number>();
      for (const r of duMois) {
        if (!r.vehicle_id) continue;
        kmParVehicule.set(r.vehicle_id, (kmParVehicule.get(r.vehicle_id) ?? 0) + nombre(r.km_total));
      }

      // Anomalies de saisie : le meme controle que l'ecran, sur la semaine.
      const anomalies = auditRuns(
        semaine.map((r) => ({
          id: r.id,
          date: r.date,
          status: "completed",
          revenue_calculated: nombre(r.revenue_calculated),
          cost_driver: nombre(r.cost_driver),
          cost_vehicle: nombre(r.cost_vehicle),
          cost_fuel: nombre(r.cost_fuel),
          margin_net: nombre(r.margin_net),
        }))
      ).affected;

      const digest = buildDigest({
        orgName: org.name,
        from: lundi,
        to: dimanche,
        runs: semaine.map(enDigest),
        previousRuns: precedente.map(enDigest),
        vehicles: vehicules.map((v) => ({
          plate: v.plate_number,
          limit: v.monthly_km_limit,
          extraKmCost: nombre(v.extra_km_cost),
          kmThisMonth: kmParVehicule.get(v.id) ?? 0,
          ownershipType: v.ownership_type,
        })),
        anomalies,
        today,
      });

      if (!digest.worthSending) {
        ignores++;
        continue;
      }

      const sujet = digestSubject(digest);
      const corps = digestHtml(digest, appUrl);
      for (const u of org.users) {
        if (await sendWeeklyDigest(u.email, digest, sujet, corps)) envoyes++;
      }
    } catch (e) {
      // L'echec d'un espace ne doit pas priver les autres de leur message.
      console.error(`[cron:weekly] espace ${org.id} ignore :`, e instanceof Error ? e.message : e);
      ignores++;
    }
  }

  console.log(`[point hebdomadaire] ${envoyes} message(s) envoye(s), ${ignores} espace(s) ignore(s).`);
  return envoyes;
}
