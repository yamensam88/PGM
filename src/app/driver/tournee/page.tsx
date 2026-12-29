import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { resolveSessionDriver } from "@/lib/authz";
import { TourneeChauffeur } from "@/components/tournee/TourneeChauffeur";
import { EVENT_TOURNEE, jourParis, relireTournee } from "@/lib/tournee-commune";

export const dynamic = "force-dynamic";

const EXPLOITATION = ["admin", "owner", "dispatcher", "manager"];

export default async function TourneePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.organization_id) redirect("/login");
  const orgId = session.user.organization_id;
  const { id } = await searchParams;
  const exploitation = EXPLOITATION.includes(session.user.role as string);
  const idValide = id && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;

  // L'exploitation ouvre une tournee precise ; un chauffeur ne voit jamais que les siennes.
  const driver = exploitation && idValide ? null : await resolveSessionDriver();
  const lignes = exploitation && idValide
    ? await prisma.eventsLog.findMany({
        where: { id: idValide, organization_id: orgId, event_type: EVENT_TOURNEE },
        select: { id: true, metadata_json: true, driver: { select: { first_name: true, last_name: true } } },
      })
    : driver
      ? await prisma.eventsLog.findMany({
          where: { organization_id: orgId, driver_id: driver.id, event_type: EVENT_TOURNEE, event_timestamp: { gte: new Date(`${jourParis()}T00:00:00Z`) } },
          select: { id: true, metadata_json: true, driver: { select: { first_name: true, last_name: true } } },
          orderBy: { event_timestamp: "asc" },
          take: 3,
        })
      : [];

  const tournees = lignes.flatMap((l) => { const t = relireTournee(l.metadata_json); return t ? [{ id: l.id, t, d: l.driver }] : []; });
  const choisie = tournees.find((x) => x.id === idValide) ?? tournees[0];

  if (!choisie) {
    return (
      <div className="mt-10 rounded-2xl border border-zinc-200 bg-white p-8 text-center">
        <h1 className="text-xl font-extrabold text-zinc-900">Pas de tournée pour l&apos;instant</h1>
        <p className="mt-2 text-[15px] text-zinc-600">Elle s&apos;affichera ici dès que l&apos;exploitation te l&apos;aura envoyée.</p>
        <Link href="/driver" className="mt-5 inline-block rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white">Retour à l&apos;accueil</Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tournees.length > 1 && (
        <nav aria-label="Choisir la tournée" className="flex gap-2">
          {tournees.map((x) => (
            <Link key={x.id} href={`/driver/tournee?id=${x.id}`} aria-current={x.id === choisie.id ? "page" : undefined}
              className={`flex-1 rounded-xl border px-3 py-2.5 text-center text-sm font-bold ${x.id === choisie.id ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300 bg-white text-zinc-700"}`}>
              {x.t.date === jourParis() ? "Aujourd'hui" : new Date(`${x.t.date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}
            </Link>
          ))}
        </nav>
      )}
      <TourneeChauffeur key={choisie.id} id={choisie.id} tournee={choisie.t} aujourdhui={jourParis()}
        apercu={exploitation && choisie.d ? `${choisie.d.first_name} ${choisie.d.last_name}` : null} />
    </div>
  );
}
