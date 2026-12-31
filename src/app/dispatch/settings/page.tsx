import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/layout/UrlTabs";
import { Building2, Key, Scale, Users, Settings, Download } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageShell } from "@/components/layout/PageShell";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CreateUserForm } from "@/components/forms/CreateUserForm";
import { SettingsForms } from "@/components/settings/SettingsForms";
import { measureFuel, fuelGap } from "@/lib/fuel-measured";
import { ClientRateCardsManager } from "@/components/settings/ClientRateCardsManager";
import { DeleteUserButton } from "@/components/settings/DeleteUserButton";
import { ChangeUserPasswordButton } from "@/components/settings/ChangeUserPasswordButton";
import { AccesChauffeurs } from "@/components/settings/AccesChauffeurs";
import { proposerIdentifiant } from "@/lib/acces-chauffeurs";
import { ManageUserPermissions } from "@/components/settings/ManageUserPermissions";
import { OrganizationProfileForm } from "@/components/settings/OrganizationProfileForm";
import prisma from "@/lib/prisma";
import { sectionAccess } from "@/lib/access";
import { LockedFeatureScreen } from "@/components/plans/LockedFeatureScreen";
import { HrSettingsForm } from "@/components/settings/HrSettingsForm";
import { hrSettingsFor } from "@/lib/hr-settings";
import { ChangePasswordForm } from "@/components/settings/ChangePasswordForm";

export const dynamic = 'force-dynamic';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const sp = (await searchParams) || {};
  const SETTINGS_TABS = ["general", "users", "finances", "social", "security"] as const;
  const tabDemande = SETTINGS_TABS.includes((sp.tab || "") as (typeof SETTINGS_TABS)[number])
    ? (sp.tab as string)
    : "general";
  const session = await getServerSession(authOptions);

  if (!session?.user?.organization_id) {
    redirect("/login");
  }

  // Pendant l'essai, cette page n'est pas fermee : elle n'ouvre que l'onglet
  // << Tarifs & Couts >>. C'est le seul endroit de l'application ou se creent
  // les clients et les grilles tarifaires, et une tournee exige un client :
  // fermer la page entierement rendait l'essai inerte, tableau de bord a 0 EUR.
  // L'anti-resquille reste le plafond de volume (1 vehicule, 15 tournees).
  const acces = await sectionAccess(null);
  if (acces === "bloque") {
    return <LockedFeatureScreen />;
  }
  const enEssai = acces === "essai";

  // Pendant l'essai, un lien pointant vers un autre onglet (la Mise en route en
  // vise plusieurs) retombe sur le seul qui soit ouvert, plutot que sur un ecran vide.
  const ongletsOuverts: readonly string[] = enEssai ? ["finances"] : SETTINGS_TABS;
  const initialTab = ongletsOuverts.includes(tabDemande) ? tabDemande : "finances";

  const organization = await prisma.organization.findUnique({
    where: { id: session.user.organization_id }
  });

  const clients = await prisma.client.findMany({
    where: { organization_id: session.user.organization_id },
    include: { rate_cards: true },
    orderBy: { name: 'asc' }
  });

  const users = await prisma.user.findMany({
    where: { 
      organization_id: session.user.organization_id,
      role: { in: ['admin', 'owner', 'manager', 'dispatcher', 'hr', 'finance'] }
    },
    orderBy: { created_at: 'asc' }
  });

  // Acces des chauffeurs : la fiche RH et son compte, relies par le lien direct ou par la meme adresse.
  const [fiches, comptesChauffeurs] = await Promise.all([
    prisma.driver.findMany({
      where: { organization_id: session.user.organization_id, deleted_at: null, status: "active" },
      select: { id: true, first_name: true, last_name: true, email: true, user_id: true },
      orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
    }),
    prisma.user.findMany({
      where: { organization_id: session.user.organization_id, role: "driver", deleted_at: null },
      select: { id: true, email: true, last_login_at: true },
    }),
  ]);
  const suffixe = (organization?.name || "").split(/\s+/)[0];
  const lignesAcces = fiches.map((d) => {
    const u = comptesChauffeurs.find((c) => c.id === d.user_id) ?? comptesChauffeurs.find((c) => !!d.email && c.email === d.email);
    return {
      id: d.id, nom: `${d.first_name} ${d.last_name}`.replace(/\s+/g, " ").trim(), identifiant: u?.email ?? null,
      propose: proposerIdentifiant(d.last_name || d.first_name, suffixe),
      connexion: u?.last_login_at ? u.last_login_at.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : null,
    };
  });

  // Cout carburant reellement constate, pour le confronter a la valeur saisie.
  // Le champ « estime » ne sert qu'au simulateur : une valeur fausse s'y traduit
  // directement en appels d'offres perdus ou signes a perte.
  const fuelAgg = await prisma.dailyRun.aggregate({
    where: { organization_id: session.user.organization_id, status: "completed", fuel_consumed_liters: { gt: 0 } },
    _sum: { fuel_consumed_liters: true, cost_fuel: true },
    _count: { _all: true },
  });
  const kmAgg = await prisma.dailyRun.aggregate({
    where: { organization_id: session.user.organization_id, status: "completed" },
    _sum: { km_total: true },
  });
  const measured = measureFuel({
    fillUps: fuelAgg._count._all,
    litres: Number(fuelAgg._sum.fuel_consumed_liters || 0),
    cost: Number(fuelAgg._sum.cost_fuel || 0),
    km: Number(kmAgg._sum.km_total || 0),
  });
  const orgSettings: any = (organization?.settings_json as any) || {};
  const fuelMeasured = {
    reliable: measured.reliable,
    fillUps: measured.fillUps,
    costPerKm: measured.costPerKm,
    pricePerLitre: measured.pricePerLitre,
    consumption: measured.consumption,
    kmGap: fuelGap(orgSettings.fuel_price_per_km, measured.costPerKm),
    litreGap: fuelGap(orgSettings.fuel_price_per_liter, measured.pricePerLitre),
  };

  return (
    <PageShell width="narrow">
        <PageHeader
          icon={<Settings />}
          title="Paramètres"
          description="Gérez la configuration de votre organisation de transport."
        />

        <UrlTabs serverValue={initialTab} allowed={ongletsOuverts} className="w-full">
          {enEssai ? (
            <>
              <TabsList className="grid w-full lg:w-[240px] grid-cols-1 mb-3 bg-zinc-100 dark:bg-white h-11">
                <TabsTrigger value="finances" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white text-indigo-600 font-medium">Tarifs & Coûts</TabsTrigger>
              </TabsList>
              <p className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-[13px] leading-relaxed text-slate-700">
                Pendant votre essai, vous renseignez ici vos clients, vos grilles tarifaires et vos
                charges fixes — tout ce qu&apos;il faut pour que votre marge soit juste dès la
                première tournée. Le profil de l&apos;organisation, la gestion des utilisateurs, les
                paramètres RH et la sécurité s&apos;ouvriront à la souscription.
              </p>
            </>
          ) : (
            <TabsList className="grid w-full lg:w-[760px] grid-cols-5 mb-6 bg-zinc-100 dark:bg-white h-11">
              <TabsTrigger value="general" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white">Général</TabsTrigger>
              <TabsTrigger value="users" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white">Utilisateurs</TabsTrigger>
              <TabsTrigger value="finances" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white text-indigo-600 font-medium">Tarifs & Coûts</TabsTrigger>
              <TabsTrigger value="social" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white">RH &amp; Social</TabsTrigger>
              <TabsTrigger value="security" className="data-[state=active]:bg-white dark:data-[state=active]:bg-white">Sécurité</TabsTrigger>
            </TabsList>
          )}
          
          {/* Fermes pendant l'essai : rien n'est rendu, pas meme en arriere-plan. */}
          {!enEssai && (<>
          <TabsContent value="general" className="space-y-4">
            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Building2 className="w-5 h-5 text-indigo-500" /> Profil Organisation</CardTitle>
                <CardDescription>Informations légales et d'identification de votre entreprise.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <OrganizationProfileForm name={organization?.name || ""} taxId={organization?.tax_id} address={(((organization?.settings_json as any) || {}).address) || ""} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="users" className="space-y-4">
            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <div className="flex justify-between items-center">
                    <div>
                        <CardTitle className="flex items-center gap-2"><Users className="w-5 h-5 text-emerald-500" /> Utilisateurs Back-office</CardTitle>
                        <CardDescription>Gérez les accès RH, Exploitation et Direction.</CardDescription>
                    </div>
                    <Dialog>
                      <DialogTrigger>
                        <Button className="bg-emerald-600 text-slate-900 hover:bg-emerald-700">+ Nouvel Utilisateur</Button>
                      </DialogTrigger>
                      <DialogContent className="sm:max-w-[425px]">
                        <DialogHeader>
                          <DialogTitle>Créer un accès utilisateur</DialogTitle>
                          <DialogDescription>
                            Ajoutez un nouveau collaborateur. Ses identifiants sécurisés seront générés automatiquement.
                          </DialogDescription>
                        </DialogHeader>
                        <CreateUserForm />
                      </DialogContent>
                    </Dialog>
                </div>
              </CardHeader>
              <CardContent>
                 {users.map(user => (
                   <div key={user.id} className="flex justify-between items-center py-3 border-b border-zinc-100 dark:border-slate-200 last:border-0">
                      <div>
                          <p className="font-medium text-sm text-zinc-800 dark:text-slate-700">
                             {user.first_name || user.last_name ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : 'Utilisateur'}
                             {user.email === session.user?.email && " (Vous)"}
                          </p>
                          <p className="text-xs text-slate-500">{user.email}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className={
                          user.role === 'admin' || user.role === 'owner' ? "bg-emerald-100 text-emerald-800 border-emerald-200" :
                          user.role === 'hr' ? "bg-purple-100 text-purple-800 border-purple-200" :
                          "bg-indigo-100 text-indigo-800 border-indigo-200"
                        }>
                          {user.role === 'admin' || user.role === 'owner' ? 'Direction' :
                           user.role === 'dispatcher' || user.role === 'manager' ? 'Exploitation' :
                           user.role === 'hr' ? 'RH' :
                           user.role === 'finance' ? 'Finance' : user.role}
                        </Badge>
                        <ManageUserPermissions 
                           userId={user.id} 
                           userName={user.first_name || user.last_name ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : 'Utilisateur'}
                           initialPermissions={(user as any).permissions}
                        />
                        <ChangeUserPasswordButton 
                           userId={user.id} 
                           userName={user.first_name || user.last_name ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : 'Utilisateur'} 
                        />
                        <DeleteUserButton userId={user.id} disabled={user.email === session.user?.email} />
                      </div>
                   </div>
                 ))}
              </CardContent>
            </Card>

            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Key className="w-5 h-5 text-indigo-500" /> Accès des chauffeurs</CardTitle>
                <CardDescription>L&apos;identifiant et le mot de passe de chacun pour son interface chauffeur. Aucun e-mail n&apos;est envoyé.</CardDescription>
              </CardHeader>
              <CardContent>
                <AccesChauffeurs lignes={lignesAcces} />
              </CardContent>
            </Card>
          </TabsContent>
          </>)}

          <TabsContent value="finances" className="space-y-4">
             <ClientRateCardsManager clients={JSON.parse(JSON.stringify(clients))} />
             <SettingsForms
               initialSettings={organization?.settings_json}
               fuelMeasured={fuelMeasured}
             />
          </TabsContent>

          {/* Fermes pendant l'essai : rien n'est rendu, pas meme en arriere-plan. */}
          {!enEssai && (<>
          <TabsContent value="social" className="space-y-4">
            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Scale className="w-5 h-5 text-indigo-500" /> Paramètres sociaux</CardTitle>
                <CardDescription>
                  Base de calcul des retenues pour absence, des congés payés et de la prime d&apos;assiduité.
                  Ces règles dépendent de votre convention collective et de vos accords : PGM ne peut pas les deviner.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <HrSettingsForm settings={hrSettingsFor(organization)} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="security" className="space-y-4">
            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Key className="w-5 h-5 text-amber-500" /> Mot de passe</CardTitle>
                <CardDescription>Mettez à jour le mot de passe de votre compte administrateur.</CardDescription>
              </CardHeader>
              <CardContent>
                {/* Ce formulaire n'etait relie a AUCUNE action : deux champs et un bouton
                    qui ne faisaient rien. Personne ne pouvait donc appliquer la politique
                    de mot de passe depuis l'application. */}
                <ChangePasswordForm
                  context={{
                    email: session?.user?.email,
                    firstName: (session?.user as any)?.first_name,
                    lastName: (session?.user as any)?.last_name,
                  }}
                />
              </CardContent>
            </Card>

            {/* L'article 10 des CGV engage PGM sur la reversibilite : le client
                peut exporter ses donnees a tout moment, dans un format lisible
                par machine. Rien ne le permettait ; c'etait un manquement
                contractuel, et le droit a la portabilite du RGPD avec. */}
            <Card className="border-zinc-200 shadow-sm dark:border-slate-200 dark:bg-white/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Download className="w-5 h-5 text-indigo-500" /> Exporter mes données
                </CardTitle>
                <CardDescription>
                  Tout ce que votre espace contient, dans un seul fichier JSON : tournées,
                  chauffeurs, véhicules, clients, grilles, écritures, RH, journal.
                  Vos données vous appartiennent et sortent quand vous le décidez.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <a
                  href="/api/export"
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
                >
                  <Download className="h-4 w-4" aria-hidden />
                  Télécharger l&apos;export complet
                </a>
                <p className="text-[12px] leading-relaxed text-slate-500">
                  Les empreintes de mots de passe et les jetons de réinitialisation en sont
                  volontairement exclus : ce sont des données de l&apos;application, pas les
                  vôtres, et les faire voyager n&apos;apporterait rien.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
          </>)}
        </UrlTabs>
    </PageShell>
  );
}
