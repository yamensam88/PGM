export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { envoyerPointHebdomadaire } from "@/lib/weekly-send";

/**
 * Declenchement manuel du point hebdomadaire.
 *
 * L'envoi automatique passe par la tache quotidienne, le lundi : l'offre Hobby
 * de Vercel n'autorise que deux taches planifiees, et elles sont deja prises.
 * Cette route sert a le declencher hors calendrier — pour verifier le rendu
 * d'un message avant de l'envoyer a des clients, par exemple.
 *
 * Elle est publique par nature : sans CRON_SECRET, n'importe qui pourrait
 * declencher un envoi en boucle a tous les clients. Tout appel non signe est
 * refuse en production.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}` && process.env.NODE_ENV === "production") {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const envoyes = await envoyerPointHebdomadaire();
  return NextResponse.json({ ok: true, envoyes });
}
