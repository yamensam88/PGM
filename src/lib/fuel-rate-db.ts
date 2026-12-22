import "server-only";
import prisma from "@/lib/prisma";
import { resolveFuelRate, MAX_KM_PER_RUN, type FuelRate } from "@/lib/fuel-allocation";

/**
 * fuel-rate-db.ts — Le taux de repartition, lu dans l'historique.
 *
 * Le cout carburant d'une tournee est desormais reparti au kilometre. Le taux
 * n'est PAS un parametre a saisir : c'est une mesure, tiree des pleins deja
 * enregistres. Un parametre tape a la main est exactement ce qui a laisse un
 * << 0,23 EUR/km >> trainer des mois alors que la realite etait 0,138.
 *
 * Priorite au taux du vehicule lui-meme quand il repose sur assez de pleins —
 * un gros fourgon et un petit utilitaire n'ont pas la meme norme, et une
 * moyenne de flotte accuserait le mauvais. A defaut, la flotte. A defaut, rien,
 * et l'appelant conserve alors le calcul aux litres.
 *
 * Les kilometrages aberrants sont exclus du denominateur : une journee a
 * 15 129 km ecraserait la consommation moyenne et rendrait tout vehicule
 * vertueux.
 */

/** Fenetre de mesure : assez longue pour lisser les pleins, assez courte pour suivre le prix du gasoil. */
export const RATE_WINDOW_MONTHS = 12;

export interface FuelRateContext {
  /** Taux par vehicule, deja resolu. */
  byVehicle: Map<string, FuelRate>;
  /** Taux de flotte, utilise en repli. */
  fleet: FuelRate;
}

async function histoire(orgId: string, since: Date, vehicleId?: string) {
  const ou = vehicleId
    ? { organization_id: orgId, vehicle_id: vehicleId }
    : { organization_id: orgId };

  const [pleins, km] = await Promise.all([
    prisma.fuelLog.aggregate({
      where: { ...ou, fueled_at: { gte: since } },
      _count: { _all: true },
      _sum: { liters: true, total_cost: true },
    }),
    prisma.dailyRun.aggregate({
      where: {
        ...ou,
        status: "completed",
        date: { gte: since },
        km_total: { gt: 0, lte: MAX_KM_PER_RUN },
      },
      _sum: { km_total: true },
    }),
  ]);

  return {
    fillUps: pleins._count._all,
    litres: Number(pleins._sum.liters ?? 0),
    cost: Number(pleins._sum.total_cost ?? 0),
    km: Number(km._sum.km_total ?? 0),
  };
}

/**
 * Taux de repartition pour un vehicule donne. Une requete par appel : a
 * reserver aux cloture unitaires. Pour une liste, passer par loadFuelRates.
 */
export async function fuelRateFor(orgId: string, vehicleId: string | null | undefined): Promise<FuelRate> {
  const since = new Date();
  since.setMonth(since.getMonth() - RATE_WINDOW_MONTHS);

  const [duVehicule, deLaFlotte] = await Promise.all([
    vehicleId ? histoire(orgId, since, vehicleId) : Promise.resolve(null),
    histoire(orgId, since),
  ]);
  return resolveFuelRate(duVehicule, deLaFlotte);
}

/**
 * Taux pour toute la flotte en une fois, pour les ecrans qui affichent une
 * liste. Evite une requete par ligne.
 */
export async function loadFuelRates(orgId: string): Promise<FuelRateContext> {
  const since = new Date();
  since.setMonth(since.getMonth() - RATE_WINDOW_MONTHS);

  const [pleins, km, flotte] = await Promise.all([
    prisma.fuelLog.groupBy({
      by: ["vehicle_id"],
      where: { organization_id: orgId, fueled_at: { gte: since } },
      _count: { _all: true },
      _sum: { liters: true, total_cost: true },
    }),
    prisma.dailyRun.groupBy({
      by: ["vehicle_id"],
      where: {
        organization_id: orgId,
        status: "completed",
        date: { gte: since },
        km_total: { gt: 0, lte: MAX_KM_PER_RUN },
      },
      _sum: { km_total: true },
    }),
    histoire(orgId, since),
  ]);

  const kmParVehicule = new Map<string, number>();
  for (const k of km) {
    if (k.vehicle_id) kmParVehicule.set(k.vehicle_id, Number(k._sum.km_total ?? 0));
  }

  const fleet = resolveFuelRate(flotte, flotte);
  const byVehicle = new Map<string, FuelRate>();
  for (const p of pleins) {
    if (!p.vehicle_id) continue;
    byVehicle.set(
      p.vehicle_id,
      resolveFuelRate(
        {
          fillUps: p._count._all,
          litres: Number(p._sum.liters ?? 0),
          cost: Number(p._sum.total_cost ?? 0),
          km: kmParVehicule.get(p.vehicle_id) ?? 0,
        },
        flotte
      )
    );
  }

  return { byVehicle, fleet };
}
