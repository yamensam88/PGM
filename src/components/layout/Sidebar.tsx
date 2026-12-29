"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { LayoutDashboard, Route, Truck, Users, ShieldAlert, BarChart3, Settings, Briefcase, History, CreditCard, Menu, Map, Lock, Radio, Clock, ClipboardCheck, ShieldCheck, Waypoints } from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

const navItems = [
  { name: "Direction", href: "/dispatch/dashboard", icon: LayoutDashboard },
  { name: "Mise en route", href: "/dispatch/mise-en-route", icon: ClipboardCheck },
  { name: "Contrôle données", href: "/dispatch/controle", icon: ShieldCheck },
  { name: "Exploitation & Flotte", href: "/dispatch/runs", icon: Route },
  { name: "Tournée commune", href: "/dispatch/optimisation", icon: Waypoints },
  { name: "RH", href: "/dispatch/hr", icon: Users },
  { name: "Simulateur / Reprise", href: "/dispatch/retroactive", icon: History },
  { name: "Suivi Livraisons", href: "/dispatch/tracking", icon: Radio },
  { name: "Cockpit Direction", href: "/dispatch/direction", icon: Lock },
  { name: "Paramètres", href: "/dispatch/settings", icon: Settings },
  { name: "Abonnement", href: "/dispatch/settings/billing", icon: CreditCard },
  { name: "Super Admin", href: "/super-admin", icon: ShieldAlert },
  { name: "Interface Chauffeur", href: "/driver", icon: Truck },
  { name: "Suivi Véhic.", href: "https://pro.viafleet.io/", icon: Map, external: true },
  { name: "Portail CP", href: "https://gestiontournee.colisprive.com/Mop/", icon: Briefcase, external: true },
  { name: "Portail GF", href: "https://cps.gofoexpress.fr/login", icon: Truck, external: true },
  // Mobilic : lien externe visible par défaut. La Direction peut le désactiver par
  // utilisateur via Paramètres > Utilisateurs > Accès & Permissions (comme Portail CP/GF).
  { name: "Mobilic", href: "https://mobilic.beta.gouv.fr/login", icon: Clock, external: true },
];

const allowedPaths: Record<string, string[]> = {
  admin: ['/dispatch/mise-en-route', '/dispatch/controle', '/dispatch/dashboard', '/dispatch/runs', '/dispatch/optimisation', '/dispatch/hr', '/dispatch/retroactive', '/dispatch/tracking', '/dispatch/settings', '/dispatch/settings/billing', '/driver'],
  owner: ['/dispatch/mise-en-route', '/dispatch/controle', '/dispatch/dashboard', '/dispatch/runs', '/dispatch/optimisation', '/dispatch/hr', '/dispatch/retroactive', '/dispatch/tracking', '/dispatch/direction', '/dispatch/settings', '/dispatch/settings/billing', '/super-admin', '/driver'],
  dispatcher: ['/dispatch/runs', '/dispatch/optimisation', '/driver'],
  manager: ['/dispatch/runs', '/dispatch/optimisation', '/driver'],
  hr: ['/dispatch/hr'],
  finance: ['/dispatch/mise-en-route', '/dispatch/controle', '/dispatch/dashboard', '/dispatch/retroactive'],
};

export function Sidebar({ userRole = 'dispatcher', isSuperAdmin = false, userPermissions = {}, planFeatures = [], isTrialing = false, isMasterOrg = false }: { userRole?: string, isSuperAdmin?: boolean, userPermissions?: any, planFeatures?: string[], isTrialing?: boolean, isMasterOrg?: boolean }) {
  return (
    <Suspense fallback={<div className="w-64 bg-white border-r border-slate-100/60 h-screen fixed hidden md:block"></div>}>
      <div className="flex flex-col w-64 bg-white border-r border-slate-100/60 text-slate-600 h-screen fixed top-0 left-0 hidden md:flex z-50 shadow-[4px_0_24px_rgba(0,0,0,0.01)]">
        <SidebarContent userRole={userRole} isSuperAdmin={isSuperAdmin} userPermissions={userPermissions} planFeatures={planFeatures} isTrialing={isTrialing} isMasterOrg={isMasterOrg} />
      </div>
    </Suspense>
  );
}

export function MobileSidebar({ userRole = 'dispatcher', isSuperAdmin = false, userPermissions = {}, planFeatures = [], isTrialing = false, isMasterOrg = false }: { userRole?: string, isSuperAdmin?: boolean, userPermissions?: any, planFeatures?: string[], isTrialing?: boolean, isMasterOrg?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden text-slate-500 hover:text-indigo-500 mr-2" />}>
        <Menu className="w-6 h-6" />
      </SheetTrigger>
      <SheetContent side="left" className="p-0 w-64 bg-white border-r-0">
        <Suspense fallback={<div className="w-full h-full bg-white"></div>}>
           <div className="flex flex-col w-full bg-white text-slate-600 h-full">
             <SidebarContent userRole={userRole} isSuperAdmin={isSuperAdmin} userPermissions={userPermissions} planFeatures={planFeatures} isTrialing={isTrialing} isMasterOrg={isMasterOrg} onNavItemClick={() => setOpen(false)} />
           </div>
        </Suspense>
      </SheetContent>
    </Sheet>
  );
}

const featureByHref: Record<string, string> = {
  "/dispatch/hr": "hr",
  "/dispatch/retroactive": "simulator",
  "/dispatch/direction": "margin_diagnostic",
};

function SidebarContent({ userRole, isSuperAdmin, userPermissions = {}, planFeatures = [], isTrialing = false, isMasterOrg = false, onNavItemClick }: { userRole: string, isSuperAdmin: boolean, userPermissions?: any, planFeatures?: string[], isTrialing?: boolean, isMasterOrg?: boolean, onNavItemClick?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const filter = searchParams.get("filter");
  const urlFrom = searchParams.get("from");
  const urlTo = searchParams.get("to");

  let queryString = "";
  if (urlFrom && urlTo) {
    queryString = `?from=${urlFrom}&to=${urlTo}`;
  } else if (filter) {
    queryString = `?filter=${filter}`;
  }

  return (
    <>
      {/* Brand */}
      <div className="flex h-[72px] items-center px-6 border-b border-slate-100/60">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-white rounded-lg shadow-sm flex items-center justify-center shrink-0 border border-slate-200 p-0.5">
            <img src="/logo.png" alt="PGM Icon" className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col justify-center truncate">
            <span className="text-xl font-extrabold tracking-tight text-slate-900 leading-none">PGM</span>
            <span className="text-[10px] font-bold tracking-widest text-[#4f46e5] mt-1 truncate uppercase">Pilotage • Gestion • Maîtrise</span>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-6 px-3 space-y-1 block">
        {navItems.map((item) => {
          const isActive = !item.external && pathname.startsWith(item.href);
          
          let isAllowed = item.external ? true : (allowedPaths[userRole]?.includes(item.href) || false);


          // Override with granular permissions if defined for this specific interface
          if (userPermissions && typeof userPermissions[item.href] === 'boolean') {
              isAllowed = userPermissions[item.href];
          }

          const Icon = item.icon;
          const reqFeat = featureByHref[item.href];

          // Masquages stricts : jamais exposes.
          if (item.name === "Super Admin" && !isSuperAdmin) {
             return null;
          }
          if (item.name === "Cockpit Direction" && userRole !== "owner") {
             return null;
          }
          // Portails CP / GF : interfaces internes a NOTRE societe (compte maitre). Visibles par toute l'equipe ;
          // l'acces individuel se gere via Parametres > Utilisateurs > Acces & Permissions.
          if ((item.name === "Portail CP" || item.name === "Portail GF") && !isMasterOrg) {
             return null;
          }
          // Suivi Livraisons : interface INTERNE, reservee a notre societe (compte maitre). Jamais visible chez les abonnes.
          // Tournee commune : en rodage chez nous avant d'etre proposee aux abonnes.
          if ((item.name === "Suivi Livraisons" || item.name === "Tournée commune") && !isMasterOrg) {
             return null;
          }

          // Verrouillage : essai (tout sauf Direction / Exploitation / Abonnement) ou palier (fonctionnalite absente).
          // La mise en route reste ouverte pendant l'essai : c'est exactement la
          // periode ou un client en a besoin, et elle n'expose aucune donnee —
          // seulement l'etat de remplissage de son propre espace.
          // Les Parametres restent ouverts pendant l'essai, mais la page n'y
          // laisse voir que l'onglet << Tarifs & Couts >>. Sans cela, le
          // prospect ne pouvait creer ni client ni grille tarifaire — donc
          // aucune tournee, donc aucune marge : l'essai ne montrait rien.
          const trialAlwaysOpen = ["/dispatch/dashboard", "/dispatch/runs", "/dispatch/settings", "/dispatch/settings/billing", "/dispatch/mise-en-route", "/dispatch/controle", "/dispatch/hr"];
          const trialLocked = isTrialing && !trialAlwaysOpen.includes(item.href);
          const planLocked = !!reqFeat && !planFeatures.includes(reqFeat);
          const locked = trialLocked || planLocked;

          // Refus par role (hors offre) -> entree grisee, non cliquable.
          if (!isAllowed && !locked) {
             return (
               <span key={item.name} className="flex items-center px-4 py-3 text-[13px] font-medium rounded-xl text-zinc-600 opacity-50 cursor-not-allowed">
                 <Icon className="flex-shrink-0 w-4 h-4 mr-3 text-zinc-600" />
                 {item.name}
               </span>
             );
          }

          // Verrouillage d'offre : VISIBLE avec cadenas. Clic -> ecran "Disponible apres souscription" (sauf liens externes).
          if (locked) {
             if (item.external || !item.href.startsWith("/dispatch")) {
                return (
                  <span key={item.name} className="flex items-center justify-between px-4 py-3 text-[13px] font-medium rounded-xl text-zinc-400 opacity-60 cursor-not-allowed">
                    <span className="flex items-center"><Icon className="flex-shrink-0 w-4 h-4 mr-3 text-zinc-400" />{item.name}</span>
                    <Lock className="w-3.5 h-3.5 text-zinc-400" />
                  </span>
                );
             }
             return (
               <Link key={item.name} href={item.href} id={`tour-nav-${item.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`} className="block group" onClick={onNavItemClick}>
                 <span className="flex items-center justify-between px-4 py-3 text-[13px] font-medium rounded-xl text-slate-400 hover:bg-slate-50 transition-all">
                   <span className="flex items-center"><Icon className="flex-shrink-0 w-4 h-4 mr-3 text-slate-300 group-hover:text-slate-400" />{item.name}</span>
                   <Lock className="w-3.5 h-3.5 text-slate-300 group-hover:text-indigo-400" />
                 </span>
               </Link>
             );
          }

          const targetHref = (item.href.startsWith("/dispatch") && !item.external) ? `${item.href}${queryString}` : item.href;
          const safeId = `tour-nav-${item.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;

          return (
            <Link key={item.name} href={targetHref} id={safeId} className="block group" onClick={onNavItemClick} target={item.external ? "_blank" : undefined} rel={item.external ? "noopener noreferrer" : undefined}>
              <span
                className={`flex items-center px-4 py-3 text-[13px] font-semibold rounded-xl transition-all relative ${
                  isActive
                    ? "bg-indigo-50 text-indigo-600"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`flex-shrink-0 w-4 h-4 mr-3 transition-colors ${
                    isActive ? "text-indigo-500" : "text-slate-400 group-hover:text-slate-600"
                  }`}
                />
                {item.name}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
