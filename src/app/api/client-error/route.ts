import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { logAppError } from "@/lib/observability";

/**
 * Reception des erreurs survenues dans le navigateur.
 *
 * Reservee aux sessions authentifiees : sans cela, n'importe qui pourrait
 * remplir la table events_log d'une organisation.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const orgId = session?.user?.organization_id;
  if (!orgId) return NextResponse.json({ ok: false }, { status: 401 });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  await logAppError({
    organizationId: orgId,
    message: body?.message || "Erreur client sans message",
    stack: body?.stack || null,
    route: body?.route || null,
    digest: body?.digest || null,
    origin: "client",
  });

  return NextResponse.json({ ok: true });
}
