export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireDirection } from "@/lib/authz";

/**
 * Export complet des donnees de l'organisation.
 *
 * L'article 10 des CGV engage PGM la-dessus : << Le Client peut exporter ses
 * donnees a tout moment depuis son espace, dans un format structure et lisible
 * par machine. >> Rien ne le permettait. Un client qui demande son export et ne
 * l'obtient pas, avec un contrat qui le lui promet, c'est un manquement
 * contractuel — et c'est aussi le droit a la portabilite du RGPD.
 *
 * Le format est du JSON : structure, lisible par machine, et sans dependance a
 * installer. Chaque table est exportee telle quelle, filtree sur l'organisation
 * de la session. Rien d'autre ne sort.
 *
 * Ce qui est volontairement EXCLU : les empreintes de mots de passe et les
 * jetons de reinitialisation. Ce sont des donnees de l'application, pas du
 * client, et les exporter serait leur faire traverser un reseau et un disque
 * pour rien.
 */
export async function GET() {
  let session;
  try {
    session = await requireDirection();
  } catch {
    return new NextResponse("Non autorise", { status: 401 });
  }
  const orgId = session.user.organization_id;
  const ou = { where: { organization_id: orgId } };

  const [
    organisation,
    utilisateurs,
    chauffeurs,
    vehicules,
    clients,
    grilles,
    zones,
    tournees,
    ecritures,
    pleins,
    entretiens,
    incidents,
    evenementsRh,
    documentsRh,
    journal,
    messages,
  ] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId } }),
    prisma.user.findMany({
      ...ou,
      // L'empreinte du mot de passe et le jeton de reinitialisation ne sortent pas.
      select: {
        id: true, email: true, role: true, first_name: true, last_name: true,
        phone: true, status: true, permissions: true,
        last_login_at: true, created_at: true, updated_at: true,
      },
    }),
    prisma.driver.findMany(ou),
    prisma.vehicle.findMany(ou),
    prisma.client.findMany(ou),
    prisma.rateCard.findMany(ou),
    prisma.zone.findMany(ou),
    prisma.dailyRun.findMany(ou),
    prisma.financialEntry.findMany(ou),
    prisma.fuelLog.findMany(ou),
    prisma.maintenanceLog.findMany(ou),
    prisma.incident.findMany(ou),
    prisma.hrEvent.findMany(ou),
    prisma.hrDocument.findMany(ou),
    prisma.eventsLog.findMany(ou),
    prisma.internalMessage.findMany(ou),
  ]);

  const donnees = {
    _meta: {
      application: "PGM",
      organisation: organisation?.name ?? null,
      organisation_id: orgId,
      exporte_le: new Date().toISOString(),
      note:
        "Export integral des donnees de cette organisation. Les empreintes de mots de passe " +
        "et les jetons de reinitialisation en sont volontairement exclus.",
    },
    organisation,
    utilisateurs,
    chauffeurs,
    vehicules,
    clients,
    grilles_tarifaires: grilles,
    zones,
    tournees,
    ecritures_financieres: ecritures,
    pleins_carburant: pleins,
    entretiens,
    incidents,
    evenements_rh: evenementsRh,
    documents_rh: documentsRh,
    journal_evenements: journal,
    messages_internes: messages,
  };

  const jour = new Date().toISOString().slice(0, 10);
  const nom = `pgm-export-${(organisation?.name ?? "organisation").replace(/[^\w-]/g, "_")}-${jour}.json`;

  // Decimal et Date ne sont pas serialisables tels quels : Prisma rend des
  // Decimal, qui deviennent des objets vides sans ce traitement.
  const corps = JSON.stringify(
    donnees,
    (_k, v) => {
      if (v && typeof v === "object" && typeof (v as any).toNumber === "function") {
        return (v as any).toNumber();
      }
      if (typeof v === "bigint") return Number(v);
      return v;
    },
    2
  );

  return new NextResponse(corps, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nom}"`,
      "Cache-Control": "no-store",
    },
  });
}
