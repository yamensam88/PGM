import prisma from "@/lib/prisma";
import { isSectionBlocked } from "@/lib/access";
import { LockedFeatureScreen } from "@/components/plans/LockedFeatureScreen";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Users, UserCheck, UserX, Receipt, CalendarClock, BriefcaseMedical, Plus, Palmtree } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CreateEmployeeForm } from "@/components/forms/CreateEmployeeForm";
import { EditAbsenceForm } from "@/components/forms/EditAbsenceForm";
import { EditPenaltyForm } from "@/components/forms/EditPenaltyForm";
import { CreateAbsenceDialog, CreatePenaltyDialog } from "@/components/hr/HrActionDialogs";
import { HrDocumentManager } from "@/components/hr/HrDocumentManager";
import { DateRangePicker } from "@/components/dashboard/DateRangePicker";
import { EditNetSalaryForm } from "@/components/forms/EditNetSalaryForm";
import { EditGlobalCostForm } from "@/components/forms/EditGlobalCostForm";
import { EditEmployeeDialog } from "@/components/hr/EditEmployeeDialog";
import { EditBonusForm } from "@/components/forms/EditBonusForm";
import { BonusActions } from "@/components/hr/BonusActions";
import { GlobalCalendar } from "@/components/dashboard/GlobalCalendar";
import { DriverMetricBox } from "@/components/dashboard/DriverMetricBox";
import { computeChauffeurHeadcount } from "@/lib/headcount";
import { resolvePeriod, parisToday } from "@/lib/period";
import { hrSettingsFor } from "@/lib/hr-settings";
import { contractLabel, isSalarie as isSalarieWorker } from "@/lib/worker";
import { computeLeaveBalance } from "@/lib/leave";
import { computeAbsenceDeduction, evaluateAttendanceBonus } from "@/lib/payroll";
import { EmployeeCalendarDialog } from "@/components/hr/EmployeeCalendarDialog";

export const dynamic = 'force-dynamic';

export default async function HumanResourcesPage(props: { searchParams: Promise<{ filter?: string, from?: string, to?: string }> }) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.organization_id) {
    redirect("/login");
  }
  const orgId = session.user.organization_id;

  if (await isSectionBlocked("hr")) {
    return <LockedFeatureScreen />;
  }

  const searchParams = await props.searchParams;
  const filter = searchParams.filter;
  const fromParam = searchParams.from;
  const toParam = searchParams.to;

  // Periode : resolution UNIQUE (lib/period).
  // BUG CORRIGE : la RH utilisait 'monthly' par defaut pendant que la Direction et
  // l'Exploitation utilisaient 'daily'. Le selecteur de dates, lui, affichait 'daily'.
  // D'ou trois effectifs differents affiches pour la meme journee.
  const period = resolvePeriod({ filter, from: fromParam, to: toParam });
  const today = parisToday();
  const startDate = period.startDate;
  const endDate = period.endDate;

  // Parametres sociaux de l'organisation (horaire de reference, methode de retenue,
  // periode de conges, fondement de la prime). Sans eux, tout calcul social est arbitraire.
  const hrOrg = await prisma.organization.findUnique({ where: { id: orgId }, select: { settings_json: true } });
  const hrSettings = hrSettingsFor(hrOrg);

  // Fetch Drivers with their HR events
  const rawDrivers = await prisma.driver.findMany({
    where: { organization_id: orgId },
    include: {
      hr_events: {
        where: {
          OR: [
            {
              start_date: { lte: endDate },
              OR: [
                { end_date: { gte: startDate } },
                { end_date: null }
              ]
            },
            {
              event_type: { in: ['vacation', 'sick_leave'] },
              start_date: { gt: endDate }
            }
          ]
        },
        orderBy: { start_date: 'desc' }
      },
      hr_documents: true,
      daily_runs: {
        where: { 
           status: 'completed',
           date: { gte: startDate, lte: endDate }
        },
        select: { id: true, date: true }
      }
    },
    orderBy: { first_name: 'asc' }
  });

  const todayStart = new Date(today);
  const todayEnd = new Date(today);
  todayEnd.setHours(23, 59, 59, 999);

  const todayRunsData = await prisma.dailyRun.findMany({
    where: {
      organization_id: orgId,
      date: { gte: todayStart, lte: todayEnd }
    },
    select: { driver_id: true }
  });
  const todayRunsDriverIds = new Set(todayRunsData.map(r => r.driver_id));

  const drivers = rawDrivers.map(d => ({
    ...d,
    daily_base_cost: d.daily_base_cost ? Number(d.daily_base_cost) : 0,
    hourly_cost: d.hourly_cost ? Number(d.hourly_cost) : null,
    quality_rating: d.quality_rating ? Number(d.quality_rating) : 0,
    performance_score: d.performance_score ? Number(d.performance_score) : 0,
  }));

  // Conges payes : source de verite UNIQUE (lib/leave), avec periode de reference,
  // plafond annuel, regle de report et arrondi a la demi-journee. Cet ecran recalculait
  // auparavant son propre solde, sans aucune de ces regles — d'ou des soldes a 50 jours.
  const calculateDynamicLeaveBalance = (d: any) => computeLeaveBalance(d, hrSettings).balance;

  // Calculate high-level KPIs
  const totalDrivers = drivers.length;
  const activeDrivers = drivers.filter(d => d.status === 'active').length;
  
  // A simplistic presence rate (active vs total)
  const presenceRate = totalDrivers > 0 ? Math.round((activeDrivers / totalDrivers) * 100) : 0;
  
  // Total cost calculation based on daily base cost (Mon-Sat, 6 days a week - holidays = ~25.33 days/month)
  const activeDriversOnly = drivers.filter(d => d.status === 'active');
  const estimatedMonthlyPayroll = activeDriversOnly.reduce((sum, d) => {
     return sum + (d.hourly_cost ? Number(d.hourly_cost) : (Number(d.daily_base_cost||0) * 25.33));
  }, 0);
  const dailyPayrollBase = estimatedMonthlyPayroll / 30.44;

  const periodRunsCalendar = await prisma.dailyRun.findMany({
    where: {
      organization_id: orgId,
      date: { gte: startDate, lte: endDate },
      status: { not: 'cancelled' }
    },
    select: { id: true, date: true, driver_id: true, status: true, client: { select: { name: true } } }
  });

  const calendarEvents = drivers.flatMap(d => (d as any).hr_events?.map((e: any) => {
     let color = "#6366f1";
     let title = d.first_name + " " + d.last_name;
     if (e.event_type === "vacation") { color = "#10b981"; title += " (Congés)"; }
     else if (e.event_type === "sick_leave") { color = "#f59e0b"; title += " (Maladie)"; }
     else if (e.event_type === "absence") { color = "#ef4444"; title += " (Abs.)"; }
     else if (e.event_type === "presence") { color = "#6366f1"; title += " (Dispo)"; }

     const endDate = e.end_date ? new Date(e.end_date) : new Date(e.start_date);
     endDate.setDate(endDate.getDate() + 1); // FullCalendar exclusive end borders need to encompass the next day for full day events

     return {
        id: "hr_" + e.id,
        title: title,
        start: new Date(e.start_date).toISOString().split('T')[0],
        end: endDate.toISOString().split('T')[0],
        allDay: true,
        backgroundColor: color,
     };
  }) || []);

  return (
    <div className="min-h-screen bg-[#f8f9fc] text-slate-800 p-6 md:p-8 font-sans antialiased">
      <div className="max-w-[1600px] mx-auto space-y-8 pb-12">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-end gap-x-6 gap-y-4 pb-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 flex items-center gap-3">
              <Users className="w-8 h-8 text-indigo-500" /> Ressources Humaines
            </h1>
            <p className="text-slate-500 mt-1.5 text-[15px]">
              Gérez les contrats, plannings, absences et fiches de paies de votre effectif de manière centralisée.
            </p>
          </div>

          <div className="flex flex-col items-end gap-3 z-10 w-full md:w-auto">
            <div className="flex items-center gap-3">
               <DateRangePicker />
               <Dialog>
                 <DialogTrigger render={<Button className="bg-indigo-600 hover:bg-indigo-700 text-slate-900 shadow-sm flex items-center gap-2" />}>
                   <Plus className="w-4 h-4" /> Ajouter un salarié
                 </DialogTrigger>
                 <DialogContent className="sm:max-w-xl p-0 overflow-y-auto max-h-[85vh] bg-white border-slate-200 text-slate-800">
                   <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-xl font-bold flex items-center justify-between text-slate-900">Nouveau Salarié</h2>
                   </div>
                   <div className="px-6 pb-6 pt-4 bg-[#f8f9fc]">
                      <CreateEmployeeForm />
                   </div>
                 </DialogContent>
               </Dialog>
            </div>
          </div>
        </header>

        {/* KPIs Section (Premium Dark View) */}
        {(() => {
          // Effectif chauffeur — source de verite UNIQUE (lib/headcount), sur la PERIODE selectionnee.
          // (Identique a l'Exploitation : meme perimetre, meme logique, meme periode.)
          const runDriverIds = periodRunsCalendar.map((r: any) => r.driver_id).filter(Boolean) as string[];
          const hc = computeChauffeurHeadcount({ drivers: drivers as any, runDriverIds, startDate, endDate });
          const actifsChauffeurs = hc.actifs;
          const presentsChauffeurs = hc.presents;
          const absentsChauffeurs = hc.absents;
          const congesChauffeurs = hc.conges;
          const nonAffectesChauffeurs = hc.nonAffectes;
          const presentsChauffeursSet = hc.presentsSet;
          const absentsChauffeursSet = hc.absentsSet;
          const congesChauffeursSet = hc.congesSet;
          const nonAffectesSet = hc.nonAffectesSet;

          return (
            <div>
              <div className="bg-white border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] ring-1 ring-slate-900/5 rounded-2xl p-5 hover:shadow-[0_8px_30px_rgb(0,0,0,0.04)] transition-all duration-300 w-full lg:w-fit flex flex-col justify-between">
                <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-4 whitespace-nowrap">Effectifs chauffeurs · période</h3>
                <div className="flex justify-between items-center pb-2">
                  <div className="text-center flex-1 px-4">
                     <DriverMetricBox 
                       valueClass="text-2xl 2xl:text-3xl text-slate-800" 
                       labelClass="text-slate-400" 
                       count={actifsChauffeurs} 
                       label={actifsChauffeurs > 1 ? 'Actifs' : 'Actif'} 
                       title="Effectif Actif" 
                       drivers={hc.activeList as any} 
                     />
                  </div>
                  <div className="w-px h-12 bg-slate-200/50 my-1 mx-2"></div>
                  <div className="text-center flex-1 px-4">
                     <DriverMetricBox 
                       valueClass="text-2xl 2xl:text-3xl text-emerald-500" 
                       labelClass="text-emerald-500/70" 
                       count={presentsChauffeurs} 
                       label={presentsChauffeurs > 1 ? 'Présents' : 'Présent'} 
                       title="Personnels Présents" 
                       drivers={drivers.filter(d => presentsChauffeursSet.has(d.id))} 
                     />
                  </div>
                  <div className="w-px h-12 bg-slate-200/50 my-1 mx-2"></div>
                  <div className="text-center flex-1 px-4">
                     <DriverMetricBox 
                       valueClass="text-2xl 2xl:text-3xl text-[#0A1A2F]" 
                       labelClass="text-[#0A1A2F]/60" 
                       count={absentsChauffeurs} 
                       label={absentsChauffeurs > 1 ? 'Absents' : 'Absent'} 
                       title="Personnels Absents" 
                       drivers={drivers.filter(d => absentsChauffeursSet.has(d.id))} 
                     />
                  </div>
                  <div className="w-px h-12 bg-slate-200/50 my-1 mx-2"></div>
                  <div className="text-center flex-1 px-4">
                     <DriverMetricBox 
                       valueClass="text-2xl 2xl:text-3xl text-teal-500" 
                       labelClass="text-teal-400" 
                       count={congesChauffeurs} 
                       label={congesChauffeurs > 1 ? 'Congés' : 'Congé'} 
                       title="Personnels en Congés" 
                       drivers={drivers.filter(d => congesChauffeursSet.has(d.id))} 
                     />
                  </div>
                  <div className="w-px h-12 bg-slate-200/50 my-1 mx-2"></div>
                  <div className="text-center flex-1 px-4">
                     <DriverMetricBox 
                       valueClass="text-2xl 2xl:text-3xl text-indigo-500" 
                       labelClass="text-indigo-500/80" 
                       count={nonAffectesChauffeurs} 
                       label="Non Affectés" 
                       title="Personnels Non Affectés" 
                       drivers={drivers.filter(d => nonAffectesSet.has(d.id))} 
                     />
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        <Tabs defaultValue="directory" className="space-y-6 pt-4">
           <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <TabsList className="bg-white border border-slate-200 p-1 rounded-lg w-full overflow-x-auto justify-start no-scrollbar hide-scrollbar">
                <TabsTrigger value="directory" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Suivi Présence & Effectif</TabsTrigger>
                <TabsTrigger value="admin" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Administratif & Paie</TabsTrigger>
                <TabsTrigger value="absences" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Congés & Incidents</TabsTrigger>
                <TabsTrigger value="planning" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Planning Chauffeurs</TabsTrigger>
                <TabsTrigger value="primes" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Droit Prime</TabsTrigger>
                <TabsTrigger value="archives" className="text-xs shrink-0 data-[state=active]:bg-[#27272a] data-[state=active]:text-slate-900 data-[state=active]:shadow-sm rounded-md transition-all">Anciens Salariés</TabsTrigger>
              </TabsList>
           </div>

           <TabsContent value="planning" className="space-y-4">
              <GlobalCalendar events={calendarEvents} />
           </TabsContent>

           <TabsContent value="directory" className="space-y-4">
              <Card className="border-slate-200 bg-white shadow-none overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                     <table className="w-full text-[13px] text-left">
                        <thead className="text-[11px] text-slate-500 uppercase tracking-wider bg-[#f8f9fc] border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-4 font-semibold">Salarié</th>
                            <th className="px-6 py-4 font-semibold text-center">Aujourd'hui</th>
                            <th className="px-6 py-4 font-semibold">Poste & Contrat</th>
                            <th className="px-6 py-4 font-semibold text-center">J. Présence (Mois)</th>
                            <th className="px-6 py-4 font-semibold text-center">J. Maladie</th>
                            <th className="px-6 py-4 font-semibold text-center">Abs. Injustifiées</th>
                            <th className="px-6 py-4 font-semibold text-center">Congés Restants</th>
                            <th className="px-6 py-4 font-semibold text-center">Droit Prime</th>
                            <th className="px-6 py-4 font-semibold text-right">Entrée / Sortie</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-[#27272a]/50">
                          {drivers.filter(d => d.status === 'active').map(driver => {
                             const calculateDates = (events: any[], type: string, strictPeriod: boolean = false) => {
                               const dates: Date[] = [];
                               const dateStrings = new Set<string>();
                               
                               // We reset hours to 0 to make reliable integer comparisons
                               const sDate = new Date(startDate); sDate.setHours(0,0,0,0);
                               const eDate = new Date(endDate); eDate.setHours(23,59,59,999);
                               
                               events.filter((e: any) => e.event_type === type).forEach((e: any) => {
                                  let current = new Date(e.start_date);
                                  current.setHours(0,0,0,0);
                                  const end = e.end_date ? new Date(e.end_date) : new Date(e.start_date);
                                  end.setHours(0,0,0,0);
                                  while (current <= end) {
                                    if (!strictPeriod || (current.getTime() >= sDate.getTime() && current.getTime() <= eDate.getTime())) {
                                       const dStr = current.toISOString();
                                       if (!dateStrings.has(dStr)) {
                                          dateStrings.add(dStr);
                                          dates.push(new Date(current));
                                       }
                                    }
                                    current.setDate(current.getDate() + 1);
                                  }
                               });
                               return dates;
                             };

                             const presentDatesSet = new Set<string>();
                             const presentDates: Date[] = [];
                             
                             const sDate = new Date(startDate); sDate.setHours(0,0,0,0);
                             const eDate = new Date(endDate); eDate.setHours(23,59,59,999);
                             
                             // Add system runs
                             (driver.daily_runs || []).forEach((r: any) => {
                                 const rDate = new Date(r.date);
                                 if (rDate.getTime() >= sDate.getTime() && rDate.getTime() <= eDate.getTime()) {
                                    rDate.setHours(0,0,0,0);
                                    const dStr = rDate.toISOString();
                                    if (!presentDatesSet.has(dStr)) {
                                        presentDatesSet.add(dStr);
                                        presentDates.push(new Date(rDate));
                                    }
                                 }
                             });
                             
                             // Add manual presences
                             const manualPresencesDates = calculateDates(((driver as any).hr_events || []), 'presence', true);
                             manualPresencesDates.forEach(d => {
                                 d.setHours(0,0,0,0);
                                 const dStr = d.toISOString();
                                 if (!presentDatesSet.has(dStr)) {
                                     presentDatesSet.add(dStr);
                                     presentDates.push(new Date(d));
                                 }
                             });
                             const presentDays = presentDates.length;

                             const sickDates = calculateDates(((driver as any).hr_events || []), 'sick_leave');
                             const unjustifiedAbsDates = calculateDates(((driver as any).hr_events || []), 'absence', true);
                             const vacationDates = calculateDates(((driver as any).hr_events || []), 'vacation');

                             const sickDays = sickDates.length;
                             const unjustifiedAbs = unjustifiedAbsDates.length;
                             const leaveBalance = calculateDynamicLeaveBalance(driver);
                             const driverIsSalarie = isSalarieWorker(driver as any);

                             // Retenue pour absence : strictement proportionnelle et justifiee.
                             // L'ancien calcul retenait le COUT EMPLOYEUR journalier, superieur
                             // au montant licite, et n'affichait aucune base de calcul.
                             const deduction = computeAbsenceDeduction({
                               monthlySalary: (driver as any).monthly_net_salary,
                               absenceDays: unjustifiedAbs,
                               settings: hrSettings,
                               isSalarie: driverIsSalarie,
                               referenceDate: endDate,
                             });

                             // Prime d'assiduite : evaluee seulement si l'employeur a declare
                             // le contrat ou l'accord qui la fonde. L'ancienne regle etait codee
                             // en dur et retirait la prime des le premier jour d'arret maladie.
                             const bonus = evaluateAttendanceBonus({
                               settings: hrSettings,
                               isSalarie: driverIsSalarie,
                               presenceDays: presentDays,
                               sickDays,
                               unjustifiedAbsenceDays: unjustifiedAbs,
                               sanctions: ((driver as any).hr_events || []).filter((e: any) => e.event_type === 'sanction').length,
                             });

                             const todayObj = new Date();
                             todayObj.setHours(0,0,0,0);
                             const tonightObj = new Date();
                             tonightObj.setHours(23,59,59,999);

                             const upcomingLeaves = ((driver as any).hr_events || []).filter((e: any) => 
                               ['vacation', 'sick_leave'].includes(e.event_type) && 
                               new Date(e.start_date).getTime() > tonightObj.getTime()
                             ).sort((a: any, b: any) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());
                             const nextLeave = upcomingLeaves.length > 0 ? upcomingLeaves[0] : null;

                             const currentLeaves = ((driver as any).hr_events || []).filter((e: any) => 
                               ['vacation', 'sick_leave'].includes(e.event_type) && 
                               new Date(e.start_date).getTime() <= tonightObj.getTime() &&
                               ((e.end_date ? new Date(e.end_date).getTime() : new Date(e.start_date).getTime()) >= todayObj.getTime())
                             );
                             const currentLeave = currentLeaves.length > 0 ? currentLeaves[0] : null;

                             let todayStatusBadge = <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200 shadow-none font-medium text-[10px] px-2 py-0">En attente</Badge>;
                             
                             const isPresentToday = todayRunsDriverIds.has(driver.id) || ((driver as any).hr_events || []).some((e: any) => 
                                e.status === 'active' && e.event_type === 'presence' && 
                                new Date(e.start_date).getTime() <= tonightObj.getTime() &&
                                ((e.end_date ? new Date(e.end_date).getTime() : new Date(e.start_date).getTime()) >= todayObj.getTime())
                             );
                             
                             const isCongesToday = !isPresentToday && ((driver as any).hr_events || []).some((e: any) => 
                                e.status === 'active' && e.event_type === 'vacation' && 
                                new Date(e.start_date).getTime() <= tonightObj.getTime() &&
                                ((e.end_date ? new Date(e.end_date).getTime() : new Date(e.start_date).getTime()) >= todayObj.getTime())
                             );
                             
                             const isAbsentToday = !isPresentToday && !isCongesToday && ((driver as any).hr_events || []).some((e: any) => 
                                e.status === 'active' && ['absence', 'sick_leave'].includes(e.event_type) && 
                                new Date(e.start_date).getTime() <= tonightObj.getTime() &&
                                ((e.end_date ? new Date(e.end_date).getTime() : new Date(e.start_date).getTime()) >= todayObj.getTime())
                             );

                             if (isPresentToday) todayStatusBadge = <Badge variant="outline" className="bg-emerald-50 text-emerald-600 border-emerald-200 shadow-none font-medium text-[10px] px-2 py-0">En Tournée</Badge>;
                             else if (isCongesToday) todayStatusBadge = <Badge variant="outline" className="bg-teal-50 text-teal-600 border-teal-200 shadow-none font-medium text-[10px] px-2 py-0">En Congés</Badge>;
                             else if (isAbsentToday) todayStatusBadge = <Badge variant="outline" className="bg-indigo-50 text-indigo-600 border-indigo-200 shadow-none font-medium text-[10px] px-2 py-0">Absent</Badge>;

                             return (
                             <tr key={driver.id} className="hover:bg-slate-50 transition-colors">
                                <td className="px-6 py-4 text-center">
                                  {todayStatusBadge}
                                </td>
                                <td className="px-6 py-4">
                                  <div className="flex items-start justify-between min-w-[200px]">
                                    <div>
                                      <p className="font-semibold text-slate-700">{driver.first_name} {driver.last_name}</p>
                                      <p className="text-slate-500 text-[11px]">{driver.email || 'Pas email recensé'}</p>
                                      {currentLeave ? (
                                        <Badge className="mt-1.5 bg-indigo-100 text-indigo-700 hover:bg-indigo-200 border-indigo-200 shadow-none text-[10px] font-bold px-1.5 py-0 leading-tight">
                                          {currentLeave.event_type === 'vacation' ? '⛱️ En congés' : '🤒 En arrêt'} {currentLeave.end_date ? `jusqu'au ${format(new Date(currentLeave.end_date), 'dd/MM')}` : ''}
                                        </Badge>
                                      ) : nextLeave ? (
                                        <div className="flex">
                                          <Badge className="mt-1.5 bg-amber-100 text-amber-700 hover:bg-amber-200 border-amber-200 shadow-none text-[10px] font-bold px-1.5 py-0 leading-tight">
                                            🔜 {nextLeave.event_type === 'vacation' ? 'Congés' : 'Arrêt'} à partir du {format(new Date(nextLeave.start_date), 'dd/MM')}
                                          </Badge>
                                        </div>
                                      ) : null}
                                    </div>
                                    <div className="pl-2">
                                      <EditEmployeeDialog employee={driver} />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-4 space-y-1.5">
                                  <Badge variant="outline" className={driver.status === 'active' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-white text-slate-500 border-slate-300'}>
                                    {(driver as any).job_title || 'Chauffeur'}
                                  </Badge>
                                  {/* Un seul libelle coherent : « CDI » et « Independant » ne peuvent
                                      pas coexister sur une meme fiche (voir lib/worker.ts). */}
                                  <p className="text-[10px] uppercase text-slate-500 font-semibold tracking-wider">{contractLabel(driver as any)}</p>
                                  {!isSalarieWorker(driver as any) && (
                                    <Badge className="bg-amber-50 text-amber-700 border border-amber-200 shadow-none text-[10px] font-bold">Charge externe</Badge>
                                  )}
                                </td>
                                <td className="px-6 py-4 font-medium text-center text-slate-600">
                                   <EmployeeCalendarDialog title="Jours de Présence (Mois Actuel)" subtitle={`${driver.first_name} ${driver.last_name}`} dates={presentDates} colorType="emerald">
                                     {presentDays} j
                                   </EmployeeCalendarDialog>
                                </td>
                                <td className="px-6 py-4 font-medium text-center text-red-400">
                                   <EmployeeCalendarDialog title="Jours de Maladie" subtitle={`${driver.first_name} ${driver.last_name}`} dates={sickDates} colorType="orange">
                                     {sickDays > 0 ? `${sickDays} j` : '-'}
                                   </EmployeeCalendarDialog>
                                </td>
                                <td className="px-6 py-4 text-center">
                                  <EmployeeCalendarDialog title="Absences Injustifiées (Mois Actuel)" subtitle={`${driver.first_name} ${driver.last_name}`} dates={unjustifiedAbsDates} colorType="red">
                                    {unjustifiedAbs > 0 ? (
                                      <div className="flex flex-col items-center">
                                        <span className="font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded text-[11px]">{unjustifiedAbs} j</span>
                                        {deduction.blockedReason ? (
                                          <span className="text-[10px] text-slate-500 mt-1 max-w-[180px] leading-snug">{deduction.blockedReason}</span>
                                        ) : (
                                          <>
                                            <span className="text-[10px] text-red-500 font-semibold mt-1">
                                              −{deduction.amount.toFixed(2)} €
                                            </span>
                                            {/* La base de calcul doit etre visible : sans elle, ni
                                                l'employeur ni le salarie ne peuvent verifier que la
                                                retenue est bien proportionnelle (art. L1331-2). */}
                                            <span className="text-[9px] text-slate-400 mt-0.5 max-w-[190px] leading-snug">{deduction.formula}</span>
                                            <span className="text-[9px] text-slate-400 italic">Proposition — à valider en paie</span>
                                          </>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="font-medium text-slate-400">-</span>
                                    )}
                                  </EmployeeCalendarDialog>
                                </td>
                                <td className="px-6 py-4 font-medium text-center text-indigo-400">
                                  <EmployeeCalendarDialog title="Historique des Congés Pris" subtitle={`${driver.first_name} ${driver.last_name}`} dates={vacationDates} colorType="blue">
                                    <span className="bg-indigo-50 px-2 py-0.5 rounded text-[11px] font-bold">{leaveBalance > 0 ? `${leaveBalance.toLocaleString('fr-FR')} j` : '0 j'}</span>
                                  </EmployeeCalendarDialog>
                                </td>
                                <td className="px-6 py-4 text-center">
                                    {bonus.unavailable ? (
                                       <span className="text-[10px] text-slate-400 leading-snug block max-w-[150px] mx-auto" title={bonus.warning || bonus.reason}>
                                         Non paramétrée
                                       </span>
                                    ) : bonus.granted ? (
                                       <Badge className="bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border-none font-medium text-xs" title={bonus.reason}>Oui</Badge>
                                    ) : (
                                       <Badge className="bg-red-500/10 text-red-400 hover:bg-red-500/20 border-none font-medium text-xs" title={bonus.reason}>Non</Badge>
                                    )}
                                </td>
                                <td className="px-6 py-4 text-right whitespace-nowrap">
                                   <p className="text-slate-600 text-xs">In: {driver.hire_date ? format(new Date(driver.hire_date), 'dd/MM/yy') : '-'}</p>
                                   <p className="text-zinc-600 text-[11px]">Out: -</p>
                                </td>
                             </tr>
                           )})}
                       </tbody>
                     </table>
                  </div>
              </Card>
           </TabsContent>

           <TabsContent value="admin" className="space-y-4">
              <Card className="border-slate-200 bg-white shadow-none overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                     <table className="w-full text-[13px] text-left">
                       <thead className="text-[11px] text-slate-500 uppercase tracking-wider bg-[#f8f9fc] border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-4 font-semibold">Salarié</th>
                            <th className="px-6 py-4 font-semibold">Coût Global / Mois</th>
                            <th className="px-6 py-4 font-semibold">Salaire Net (Est.)</th>
                            <th className="px-6 py-4 font-semibold">RDV Médical Obligatoire</th>
                            <th className="px-6 py-4 font-semibold text-right">Fiche de Paie & Contrat</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-[#27272a]/50">
                          {drivers.filter(d => d.status === 'active').map(driver => {
                             // Use EXACT stored monthly cost (in hourly_cost) if available, otherwise fallback to multiplying daily by 25.33
                             const monthlyCost = driver.hourly_cost ? Number(driver.hourly_cost) : (Number(driver.daily_base_cost || 0) * 25.33);
                             // Use DB value if exists, else fallback to 75% estimation
                             const hasCustomNet = driver.monthly_net_salary !== null && driver.monthly_net_salary !== undefined;
                             const netSalary = hasCustomNet ? Number(driver.monthly_net_salary) : (monthlyCost * 0.75);
                             const medExp = (driver as any).medical_visit_expiration ? new Date((driver as any).medical_visit_expiration) : null;
                             const medicalKnown = !!medExp;
                             const isMedicalDue = medExp ? medExp.getTime() < Date.now() : false;

                             return (
                             <tr key={driver.id} className="hover:bg-white/[0.02] transition-colors">
                                <td className="px-6 py-4">
                                  <p className="font-semibold text-slate-700">{driver.first_name} {driver.last_name}</p>
                                </td>
                                <td className="px-6 py-4">
                                   <div className="flex items-center gap-2">
                                      <span className="font-medium text-indigo-400">
                                         {monthlyCost.toFixed(2)} €
                                      </span>
                                      <Dialog>
                                        <DialogTrigger render={<button className="text-slate-400 hover:text-indigo-500 text-[11px] font-semibold ml-1 underline decoration-transparent hover:decoration-indigo-500/30 underline-offset-2 transition-all" />}>
                                           Modifier
                                        </DialogTrigger>
                                        <DialogContent className="sm:max-w-sm bg-white border-slate-200 text-slate-800">
                                           <DialogHeader>
                                              <DialogTitle className="text-slate-800">Coût Mensuel Global : {driver.first_name}</DialogTitle>
                                              <DialogDescription className="text-slate-500">
                                                Redéfinissez le coût patronal mensuel. Le coût journalier déduit pour les tournées sera recalculé automatiquement (sur 25.33 jours).
                                              </DialogDescription>
                                           </DialogHeader>
                                           <EditGlobalCostForm driverId={driver.id} initialCost={monthlyCost} />
                                        </DialogContent>
                                      </Dialog>
                                   </div>
                                </td>
                                <td className="px-6 py-4">
                                   <div className="flex items-center gap-2">
                                      <span className={`font-medium ${hasCustomNet ? 'text-emerald-500 font-bold' : 'text-emerald-400/80'}`}>
                                         {netSalary.toFixed(2)} € {hasCustomNet ? '' : '(Est.)'}
                                      </span>
                                      <Dialog>
                                        <DialogTrigger render={<button className="text-slate-400 hover:text-indigo-500 text-[11px] font-semibold ml-1 underline decoration-transparent hover:decoration-indigo-500/30 underline-offset-2 transition-all" />}>
                                           Modifier
                                        </DialogTrigger>
                                        <DialogContent className="sm:max-w-sm bg-white border-slate-200">
                                           <DialogHeader>
                                              <DialogTitle className="text-slate-800">Salaire Net : {driver.first_name}</DialogTitle>
                                              <DialogDescription className="text-slate-500">Définissez manuellement le salaire net pour annuler l'estimation automatique.</DialogDescription>
                                           </DialogHeader>
                                           <EditNetSalaryForm driverId={driver.id} initialNetSalary={hasCustomNet ? netSalary : ''} />
                                        </DialogContent>
                                      </Dialog>
                                   </div>
                                </td>
                                <td className="px-6 py-4">
                                    {!medicalKnown ? (
                                        <span className="text-[11px] text-slate-400 font-medium bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">Non renseignée</span>
                                    ) : isMedicalDue ? (
                                        <span className="text-[11px] font-semibold text-red-500 bg-red-500/10 px-2.5 py-1 rounded-md border border-red-500/20">À programmer (expirée le {format(medExp!, 'dd/MM/yyyy')})</span>
                                    ) : (
                                        <span className="text-[11px] text-emerald-600 font-medium">À jour (jusqu'au {format(medExp!, 'dd/MM/yyyy')})</span>
                                    )}
                                </td>
                                <td className="px-6 py-4 flex justify-end">
                                  {/* Wrapping HrDocumentManager so it has the dark context if needed */}
                                  <div>
                                    <HrDocumentManager driver={driver as any} />
                                  </div>
                                </td>
                             </tr>
                           )})}
                       </tbody>
                     </table>
                  </div>
              </Card>
           </TabsContent>

           <TabsContent value="absences" className="space-y-4">
               <div className="flex justify-end gap-3 mb-4">
                  <CreateAbsenceDialog drivers={drivers} />
                  <CreatePenaltyDialog drivers={drivers} />
               </div>
               
               <Card className="border-slate-200 bg-white shadow-none overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                     <table className="w-full text-[13px] text-left">
                       <thead className="text-[11px] text-slate-500 uppercase tracking-wider bg-[#f8f9fc] border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-4 font-semibold">Salarié</th>
                            <th className="px-6 py-4 font-semibold">Type d'Événement</th>
                            <th className="px-6 py-4 font-semibold">Période</th>
                            <th className="px-6 py-4 font-semibold">Notes</th>
                             <th className="px-6 py-4 font-semibold">Statut</th>
                             <th className="px-6 py-4 font-semibold text-right">Actions</th>
                           </tr>
                       </thead>
                       <tbody className="divide-y divide-[#27272a]/50">
                          {drivers.flatMap(d => ((d as any).hr_events || []).map((e: any) => ({...e, driver: d})))
                           .sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime())
                           .map(event => (
                             <tr key={event.id} className="hover:bg-white/[0.02] transition-colors">
                                <td className="px-6 py-4 font-medium text-slate-700">
                                  {event.driver.first_name} {event.driver.last_name}
                                </td>
                                <td className="px-6 py-4">
                                  <Badge variant="outline" className={
                                    event.event_type === 'sick_leave' ? 'bg-red-500/10 text-red-400 border-red-500/20' : 
                                    event.event_type === 'vacation' ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' :
                                    event.event_type === 'sanction' ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' :
                                    'bg-white text-slate-500 border-slate-300'
                                  }>
                                    {event.event_type === 'sick_leave' ? 'Maladie' : 
                                     event.event_type === 'vacation' ? 'Congés' : 
                                     event.event_type === 'sanction' ? 'Sanction' : event.event_type}
                                  </Badge>
                                </td>
                                <td className="px-6 py-4 text-slate-500 font-medium whitespace-nowrap">
                                  {format(new Date(event.start_date), 'dd/MM/yyyy')} 
                                  {event.end_date ? ` au ${format(new Date(event.end_date), 'dd/MM/yyyy')}` : ''}
                                </td>
                                <td className="px-6 py-4 text-slate-500 max-w-xs truncate">
                                  {event.notes || '-'}
                                </td>
                                <td className="px-6 py-4">
                                   <span className="capitalize text-[11px] font-semibold tracking-wider text-slate-500">{event.status}</span>
                                </td>
                                <td className="px-6 py-4 flex justify-end">
                                  {['sick_leave', 'vacation', 'absence', 'sanction'].includes(event.event_type) && (
                                    <Dialog>
                                      <DialogTrigger render={<button className={`text-slate-400 hover:text-${event.event_type === 'sanction' ? 'red' : 'blue'}-500 text-[11px] font-semibold underline decoration-transparent hover:decoration-${event.event_type === 'sanction' ? 'red' : 'blue'}-500/30 underline-offset-2 transition-all`} />}>Modifier</DialogTrigger>
                                      <DialogContent className="sm:max-w-[500px] bg-white border-slate-200 text-slate-800">
                                        <DialogHeader>
                                          <DialogTitle className={event.event_type === 'sanction' ? "text-red-500" : "text-indigo-500"}>Modifier {event.event_type === 'sanction' ? 'la pénalité' : "l'événement"}</DialogTitle>
                                          <DialogDescription className="text-slate-500">Mettez à jour les informations enregistrées.</DialogDescription>
                                        </DialogHeader>
                                        {event.event_type === 'sanction' ? (
                                          <EditPenaltyForm event={event} drivers={drivers} />
                                        ) : (
                                          <EditAbsenceForm event={event} drivers={drivers} />
                                        )}
                                      </DialogContent>
                                    </Dialog>
                                  )}
                                </td>
                             </tr>
                          ))}
                          {drivers.flatMap(d => (d as any).hr_events || []).length === 0 && (
                            <tr>
                               <td colSpan={6} className="px-6 py-8 text-center text-slate-500 font-medium">Aucun événement RH enregistré (absences, maladies, sanctions).</td>
                            </tr>
                          )}
                       </tbody>
                     </table>
                  </div>
              </Card>
           </TabsContent>

           <TabsContent value="primes" className="space-y-4">
              <Card className="border-slate-200 bg-white shadow-none overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                     <table className="w-full text-[13px] text-left">
                        <thead className="text-[11px] text-slate-500 uppercase tracking-wider bg-[#f8f9fc] border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-4 font-semibold">Salarié</th>
                            <th className="px-6 py-4 font-semibold">Cible Prime / Mois</th>
                            <th className="px-6 py-4 font-semibold text-center">Éligibilité Automatique</th>
                            <th className="px-6 py-4 font-semibold text-right">Décision (Mois Courant)</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-[#27272a]/50">
                          {drivers.filter(d => d.status === 'active').map(driver => {
                             const sDate = new Date(startDate); sDate.setHours(0,0,0,0);
                             const eDate = new Date(endDate); eDate.setHours(23,59,59,999);
                             
                             const presentDatesSet = new Set<string>();
                             (driver.daily_runs || []).forEach((r: any) => {
                                 const rDate = new Date(r.date);
                                 if (rDate.getTime() >= sDate.getTime() && rDate.getTime() <= eDate.getTime()) {
                                    rDate.setHours(0,0,0,0);
                                    presentDatesSet.add(rDate.toISOString());
                                 }
                             });
                             ((driver as any).hr_events || []).forEach((e: any) => {
                                 if (e.event_type !== 'presence') return;
                                 let current = new Date(e.start_date);
                                 current.setHours(0,0,0,0);
                                 const end = e.end_date ? new Date(e.end_date) : new Date(e.start_date);
                                 end.setHours(0,0,0,0);
                                 while (current <= end) {
                                     if (current.getTime() >= sDate.getTime() && current.getTime() <= eDate.getTime()) {
                                         presentDatesSet.add(current.toISOString());
                                     }
                                     current.setDate(current.getDate() + 1);
                                 }
                             });
                             const presentDays = presentDatesSet.size;
                             
                             const sickDays = ((driver as any).hr_events || []).filter((e: any) => e.event_type === 'sick_leave').length * 2;
                             const sanctions = ((driver as any).hr_events || []).filter((e: any) => e.event_type === 'sanction').length;
                             
                             const getsBonus = sickDays === 0 && sanctions === 0 && presentDays >= 10;
                             const defaultBonusAmt = (driver as any).base_bonus_amount ? Number((driver as any).base_bonus_amount) : 0;
                             
                             // Find the current period's decision
                             const bonusEvents = ((driver as any).hr_events || []).filter((e: any) => 
                                 e.event_type === 'bonus' && 
                                 new Date(e.start_date).getTime() >= sDate.getTime() &&
                                 new Date(e.start_date).getTime() <= eDate.getTime()
                             );
                             const currentBonusEvent = bonusEvents.length > 0 ? bonusEvents[0] : null;

                             return (
                             <tr key={driver.id} className="hover:bg-white/[0.02] transition-colors">
                                <td className="px-6 py-4">
                                  <p className="font-semibold text-slate-700">{driver.first_name} {driver.last_name}</p>
                                  <p className="text-slate-500 text-[11px]">{driver.email || 'Pas email recensé'}</p>
                                </td>
                                <td className="px-6 py-4">
                                   <div className="flex items-center gap-2">
                                      <span className="font-bold text-indigo-600">
                                         {defaultBonusAmt.toFixed(2)} €
                                      </span>
                                      <Dialog>
                                        <DialogTrigger render={<button className="text-slate-400 hover:text-indigo-500 text-[11px] font-semibold ml-1 underline decoration-transparent hover:decoration-indigo-500/30 underline-offset-2 transition-all" />}>
                                           Modifier
                                        </DialogTrigger>
                                        <DialogContent className="sm:max-w-sm bg-white border-slate-200 text-slate-800">
                                           <DialogHeader>
                                              <DialogTitle className="text-slate-800">Prime cible : {driver.first_name}</DialogTitle>
                                              <DialogDescription className="text-slate-500">
                                                Définissez le montant de base de la prime mensuelle (objectif à 100%).
                                              </DialogDescription>
                                           </DialogHeader>
                                           <EditBonusForm driverId={driver.id} initialAmount={defaultBonusAmt} />
                                        </DialogContent>
                                      </Dialog>
                                   </div>
                                </td>
                                <td className="px-6 py-4 text-center">
                                    <div className="flex flex-col items-center justify-center space-y-1">
                                      {getsBonus ? (
                                         <Badge className="bg-emerald-50 text-emerald-600 border border-emerald-200/50 shadow-none font-medium text-xs">Favorable</Badge>
                                      ) : (
                                         <Badge className="bg-indigo-50 text-indigo-600 border border-indigo-200/50 shadow-none font-medium text-xs">Défavorable</Badge>
                                      )}
                                      <span className="text-[10px] text-slate-400">({presentDays}j prés. / {sickDays} abs. / {sanctions} sanct.)</span>
                                    </div>
                                </td>
                                <td className="px-6 py-4 flex justify-end">
                                   <BonusActions 
                                      driverId={driver.id}
                                      currentMonth={sDate.getMonth()}
                                      currentYear={sDate.getFullYear()}
                                      amount={defaultBonusAmt}
                                      currentStatus={currentBonusEvent ? currentBonusEvent.status : null}
                                   />
                                </td>
                             </tr>
                           )})}
                       </tbody>
                     </table>
                  </div>
              </Card>
           </TabsContent>

           <TabsContent value="archives" className="space-y-4">
              <Card className="border-slate-200 bg-white shadow-none overflow-hidden rounded-xl">
                  <div className="overflow-x-auto">
                     <table className="w-full text-[13px] text-left">
                        <thead className="text-[11px] text-slate-500 uppercase tracking-wider bg-[#f8f9fc] border-b border-slate-200">
                          <tr>
                            <th className="px-6 py-4 font-semibold">Salarié Archivé</th>
                            <th className="px-6 py-4 font-semibold">Poste</th>
                            <th className="px-6 py-4 font-semibold">Date de Sortie</th>
                            <th className="px-6 py-4 font-semibold">Motif</th>
                            <th className="px-6 py-4 font-semibold">Notes & Commentaires</th>
                            <th className="px-6 py-4 font-semibold text-right">In/Out</th>
                          </tr>
                       </thead>
                       <tbody className="divide-y divide-[#27272a]/50">
                          {drivers.filter(d => d.status === 'inactive').map(driver => (
                             <tr key={driver.id} className="bg-slate-50/50 hover:bg-slate-100/50 transition-colors opacity-80 hover:opacity-100">
                                <td className="px-6 py-4">
                                  <div className="flex items-start justify-between min-w-[200px]">
                                    <div>
                                      <p className="font-semibold text-slate-700">{driver.first_name} {driver.last_name}</p>
                                      <p className="text-slate-500 text-[11px]">{driver.email || 'Pas email recensé'}</p>
                                    </div>
                                    <div className="pl-2">
                                      <EditEmployeeDialog employee={driver} />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-6 py-4 space-y-1.5">
                                  <Badge variant="outline" className="bg-white text-slate-500 border-slate-300">
                                    {(driver as any).job_title || 'Chauffeur'}
                                  </Badge>
                                </td>
                                <td className="px-6 py-4 text-slate-600 font-medium">
                                  {(driver as any).departure_date ? format(new Date((driver as any).departure_date), 'dd/MM/yyyy') : '-'}
                                </td>
                                <td className="px-6 py-4">
                                  <Badge className="bg-slate-100 text-slate-600 border border-slate-200 shadow-none font-medium text-[11px]">
                                     {(driver as any).departure_reason || 'Raison inconnue'}
                                  </Badge>
                                </td>
                                <td className="px-6 py-4 text-slate-500 text-[11px] max-w-xs truncate">
                                  {(driver as any).departure_comments || '-'}
                                </td>
                                <td className="px-6 py-4 text-right whitespace-nowrap">
                                   <p className="text-slate-600 text-[11px]">In : {driver.hire_date ? format(new Date(driver.hire_date), 'dd/MM/yy') : '-'}</p>
                                   <p className="text-slate-600 text-[11px]">Out : {(driver as any).departure_date ? format(new Date((driver as any).departure_date), 'dd/MM/yy') : '-'}</p>
                                </td>
                             </tr>
                           ))}
                           {drivers.filter(d => d.status === 'inactive').length === 0 && (
                             <tr>
                                <td colSpan={6} className="px-6 py-8 text-center text-slate-500 font-medium bg-slate-50/50">Aucun ancien salarié archivé.</td>
                             </tr>
                           )}
                       </tbody>
                     </table>
                  </div>
              </Card>
           </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
