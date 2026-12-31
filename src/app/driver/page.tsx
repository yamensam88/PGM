import prisma from "@/lib/prisma";
import { AUCUNE_FICHE, resolveSessionDriver } from "@/lib/authz";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Truck, AlertTriangle, CheckCircle, Clock } from "lucide-react";
import { EVENT_TOURNEE, jourParis, relireTournee, resumeAvancement } from "@/lib/tournee-commune";

export const dynamic = 'force-dynamic';

export default async function DriverHome() {
  const session = await getServerSession(authOptions);
  
  if (!session?.user?.organization_id) {
    redirect("/login");
  }

  const orgId = session.user.organization_id;

  let driver = null;
  if (['admin', 'owner', 'dispatcher', 'manager'].includes(session.user.role as string)) {
    driver = await prisma.driver.findFirst({ where: { organization_id: orgId } });
  } else {
    driver = await prisma.driver.findFirst({ where: { organization_id: orgId, id: (await resolveSessionDriver())?.id ?? AUCUNE_FICHE } });
  }

  if (!driver) return <div className="p-4 text-center mt-20 font-bold text-zinc-500">Profil Introuvable, contactez l'exploitation.</div>;

  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

  const currentRuns = await prisma.dailyRun.findMany({
    where: { organization_id: orgId, driver_id: driver.id, date: todayUtc },
    orderBy: { created_at: "asc" }
  });

  // Tournee commune envoyee par l'exploitation : celle du jour, sinon la prochaine.
  const envoyee = await prisma.eventsLog.findFirst({
    where: { organization_id: orgId, driver_id: driver.id, event_type: EVENT_TOURNEE, event_timestamp: { gte: new Date(`${jourParis()}T00:00:00Z`) } },
    orderBy: { event_timestamp: "asc" },
    select: { id: true, metadata_json: true },
  });
  const tournee = envoyee ? relireTournee(envoyee.metadata_json) : null;
  const avancement = tournee ? resumeAvancement(tournee) : null;

  const isCompleted = currentRuns.length > 0 && currentRuns.every(r => r.status === 'completed');

  return (
    <div className="space-y-6 pt-2">
      {/* Hello Section */}
      <section className="bg-white p-5 rounded-2xl shadow-sm border border-zinc-100 flex items-center justify-between">
         <div>
           <p className="text-zinc-500 text-sm font-medium tracking-tight mb-0.5">Bonjour,</p>
           <h1 className="text-2xl font-extrabold text-zinc-900 tracking-tight leading-none">{driver.first_name} {driver.last_name}</h1>
         </div>
         <div className="w-12 h-12 bg-gradient-to-tr from-indigo-500 to-red-500 rounded-full flex items-center justify-center text-white font-extrabold text-xl shadow-md border-2 border-white">
            {driver.first_name.charAt(0)}
         </div>
      </section>

      {envoyee && tournee && avancement && (
        <Link href={`/driver/tournee?id=${envoyee.id}`} className="block rounded-2xl border-2 border-indigo-600 bg-white p-5 shadow-sm transition-transform active:scale-[0.98]">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-extrabold text-zinc-900">{tournee.date === jourParis() ? "Ma tournée à livrer" : "Ma prochaine tournée"}</h2>
            <span className="text-lg font-extrabold tabular-nums text-zinc-900">{avancement.livres + avancement.echecs} / {avancement.total}</span>
          </div>
          <p className="mt-1 text-[15px] text-zinc-600">L&apos;ordre des arrêts, Waze et le scan des colis.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tournee.clients.filter((_, i) => tournee.stops.some((s) => s.p.some(([c]) => c === i))).map((c) => (
              <span key={c.nom} className="rounded-md px-2.5 py-1 text-sm font-bold" style={{ background: c.col, color: c.txt }}>{c.nom}</span>
            ))}
          </div>
        </Link>
      )}

      {/* Hero Widget: Tournée du jour */}
      <section>
        <h2 className="text-[11px] font-bold tracking-widest uppercase text-zinc-400 mb-3 ml-2">Ma Tournée d'Aujourd'hui</h2>
        <Link href="/driver/deliveries" className="block focus:outline-none focus:ring-[4px] focus:ring-indigo-500/20 rounded-2xl transition-transform active:scale-[0.98]">
          <div className="bg-gradient-to-br from-indigo-500 to-red-600 p-6 rounded-2xl shadow-lg border border-indigo-400 text-white overflow-hidden relative">
            <div className="absolute top-0 right-0 p-4 opacity-20">
              <Truck className="w-24 h-24 transform rotate-[-10deg]" />
            </div>
            
            <div className="relative z-10">
              {isCompleted ? (
                <>
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle className="w-5 h-5 text-white" />
                    <span className="font-extrabold text-[11px] uppercase tracking-widest text-white/90">Clôturée</span>
                  </div>
                  <h3 className="text-[26px] font-black leading-tight mb-2">Terminée pour<br/>aujourd'hui</h3>
                  <p className="text-white/80 text-[13px] font-medium">Les données ont bien été transmises à l'exploitation.</p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-2">
                    <Clock className="w-5 h-5 text-white animate-pulse" />
                    <span className="font-extrabold text-[11px] uppercase tracking-widest text-white/90">En cours</span>
                  </div>
                  <h3 className="text-[26px] font-black leading-tight mb-2">Saisir les<br/>Livraisons</h3>
                  <p className="text-white/90 text-[13px] font-medium bg-white/10 px-3 py-1.5 rounded-lg inline-block backdrop-blur-sm">Cliquez ici pour renseigner vos colis</p>
                </>
              )}
            </div>
          </div>
        </Link>
      </section>

      {/* Grid Menu */}
      <section className="grid grid-cols-2 gap-4">
        <Link href="/driver/incidents" className="bg-white px-2 py-6 rounded-2xl shadow-sm border border-white flex flex-col items-center justify-center text-center focus:ring-[4px] focus:ring-indigo-500/20 transition-transform active:scale-[0.98]">
           <div className="w-14 h-14 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-3">
             <AlertTriangle className="w-7 h-7" />
           </div>
           <span className="font-bold text-zinc-900 text-[15px] mb-1">Casse / Panne</span>
           <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest">Signaler</span>
        </Link>

        {/* Historique or profile could be here */}
        <Link href="/driver/profile" className="bg-white px-2 py-6 rounded-2xl shadow-sm border border-white flex flex-col items-center justify-center text-center focus:ring-[4px] focus:ring-indigo-500/20 transition-transform active:scale-[0.98]">
           <div className="w-14 h-14 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mb-3">
             <CheckCircle className="w-7 h-7" />
           </div>
           <span className="font-bold text-zinc-900 text-[15px] mb-1">Mon Compte</span>
           <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest">Infos RH</span>
        </Link>
      </section>
    </div>
  );
}
