import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Waypoints } from "lucide-react";
import prisma from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getMasterOrgId } from "@/lib/authz";
import { LockedFeatureScreen } from "@/components/plans/LockedFeatureScreen";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell } from "@/components/layout/PageShell";
import { AutoRefresh } from "@/components/tracking/AutoRefresh";
import { OptimisationTournees, type SuiviTournee } from "@/components/tournee/OptimisationTournees";
import { EVENT_PREPARATION, EVENT_TOURNEE, JOURS_CONSERVATION, jourParis, type ResumePreparation, jourPropose, relireTournee, resumeAvancement } from "@/lib/tournee-commune";

export const dynamic = "force-dynamic";

export default async function OptimisationPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) redirect("/login");
  const orgId = session.user.organization_id;
  if ((await getMasterOrgId()) !== orgId) {
    return <LockedFeatureScreen title="Interface réservée" message="La tournée commune est en cours de rodage, réservée à votre société." />;
  }

  const [drivers, comptes, lignes, brouillons] = await Promise.all([
    prisma.driver.findMany({
      where: { organization_id: orgId, deleted_at: null, status: "active" },
      select: { id: true, first_name: true, last_name: true, email: true, user_id: true },
      orderBy: [{ first_name: "asc" }, { last_name: "asc" }],
    }),
    prisma.user.findMany({ where: { organization_id: orgId, deleted_at: null, role: "driver" }, select: { id: true, email: true } }),
    prisma.eventsLog.findMany({
      where: { organization_id: orgId, event_type: EVENT_TOURNEE, event_timestamp: { gte: new Date(`${jourParis(new Date(), -1)}T00:00:00Z`) } },
      select: { id: true, metadata_json: true, driver: { select: { first_name: true, last_name: true } } },
      orderBy: { event_timestamp: "desc" },
      take: 60,
    }),
    // Le resume seulement : une preparation pese plusieurs centaines d'adresses, chargees au clic.
    prisma.$queryRaw<{ id: string; resume: ResumePreparation | null }[]>`
      SELECT id::text AS id, metadata_json->'resume' AS resume FROM events_log
      WHERE organization_id = ${orgId}::uuid AND event_type = ${EVENT_PREPARATION} AND event_timestamp >= ${new Date(`${jourParis(new Date(), -JOURS_CONSERVATION)}T00:00:00Z`)}
      ORDER BY event_timestamp DESC LIMIT 10`,
  ]);

  const ids = new Set(comptes.map((u) => u.id));
  const mails = new Set(comptes.map((u) => u.email.toLowerCase()));
  const suivi: SuiviTournee[] = lignes.flatMap((l) => {
    const t = relireTournee(l.metadata_json);
    if (!t) return [];
    return [{
      id: l.id,
      chauffeur: l.driver ? `${l.driver.first_name} ${l.driver.last_name}` : "Chauffeur supprimé",
      date: t.date,
      km: t.km,
      colis: t.stops.reduce((n, s) => n + s.p.length, 0),
      carte: { depot: t.depot, arrivee: t.arrivee, clients: t.clients, stops: t.stops, mode: t.mode, done: t.done },
      ...resumeAvancement(t),
    }];
  });

  return (
    <PageShell>
      <PageHeader
        icon={<Waypoints />}
        title="Tournée commune"
        description="Les colis de plusieurs clients dans une seule tournée, envoyée au téléphone du chauffeur."
        actions={<AutoRefresh seconds={60} />}
      />
      <OptimisationTournees
        chauffeurs={drivers.map((d) => ({
          id: d.id,
          nom: `${d.first_name} ${d.last_name}`,
          compte: (!!d.user_id && ids.has(d.user_id)) || (!!d.email && mails.has(d.email.toLowerCase())),
        }))}
        suivi={suivi}
        preparations={brouillons.flatMap((b) => (b.resume ? [{ id: b.id, ...b.resume }] : []))}
        aujourdhui={jourParis()}
        jourPropose={jourPropose()}
      />
    </PageShell>
  );
}
