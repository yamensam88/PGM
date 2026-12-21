import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getMasterOrgId } from "@/lib/authz";

/**
 * Collecte des violations de la politique de securite du contenu (CSP).
 *
 * La CSP est en Report-Only depuis le debut, avec l'intention « on observe les
 * violations, puis on resserre ». Sauf que rien ne les collectait : le navigateur
 * les ecrivait dans la console de chaque visiteur, que personne ne regarde. La
 * phase d'observation ne pouvait donc jamais aboutir, et la CSP serait restee
 * Report-Only indefiniment.
 *
 * Les rapports arrivent SANS session (le navigateur les envoie sans cookies) :
 * ils sont donc rattaches a l'organisation maitresse, pas a un client.
 *
 * Deduplication : une meme violation se repete a chaque chargement de page. On
 * regroupe sur (directive, ressource bloquee) et on incremente un compteur,
 * au lieu d'ecrire des milliers de lignes identiques.
 */

export const runtime = "nodejs";

const EVENT_TYPE = "csp_violation";
const MAX_DISTINCT_PER_DAY = 200;

function short(v: unknown, max = 300): string {
  const s = String(v ?? "").trim();
  return s.length > max ? s.slice(0, max) + "…" : s;
}

export async function POST(req: NextRequest) {
  // Toujours repondre 204 : un rapport refuse ne doit jamais devenir une erreur
  // visible dans le navigateur du visiteur.
  try {
    const raw = await req.text();
    if (!raw || raw.length > 20_000) return new NextResponse(null, { status: 204 });

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return new NextResponse(null, { status: 204 });
    }

    // Deux formats coexistent selon les navigateurs : report-uri et Reporting API.
    const reports: any[] = Array.isArray(parsed) ? parsed : [parsed];
    const first = reports[0] || {};
    const body = first["csp-report"] || first.body || first;

    const directive = short(body["effective-directive"] || body.effectiveDirective || body["violated-directive"], 80);
    const blocked = short(body["blocked-uri"] || body.blockedURL, 200);
    const document = short(body["document-uri"] || body.documentURL, 200);
    if (!directive && !blocked) return new NextResponse(null, { status: 204 });

    const orgId = await getMasterOrgId();
    if (!orgId) return new NextResponse(null, { status: 204 });

    const since = new Date(Date.now() - 24 * 3600 * 1000);

    // Regroupement simple : on relit les lignes du jour et on cherche la meme
    // paire (directive, ressource). Le volume reste borne par MAX_DISTINCT_PER_DAY.
    const today = await prisma.eventsLog.findMany({
      where: { organization_id: orgId, event_type: EVENT_TYPE, event_timestamp: { gte: since } },
      select: { id: true, metadata_json: true },
      take: MAX_DISTINCT_PER_DAY + 1,
      // isolation-ok : journal technique de l'editeur.
    });

    const match = today.find((e) => {
      const m: any = e.metadata_json || {};
      return m.directive === directive && m.blocked === blocked;
    });

    if (match) {
      const m: any = match.metadata_json || {};
      await prisma.eventsLog.update({
        where: { id: match.id },
        data: {
          metadata_json: { ...m, count: Number(m.count || 1) + 1, last_seen: new Date().toISOString() },
        },
      });
      return new NextResponse(null, { status: 204 });
    }

    if (today.length > MAX_DISTINCT_PER_DAY) return new NextResponse(null, { status: 204 });

    await prisma.eventsLog.create({
      data: {
        organization_id: orgId,
        event_type: EVENT_TYPE,
        source: "system",
        metadata_json: {
          directive,
          blocked,
          document,
          count: 1,
          first_seen: new Date().toISOString(),
          last_seen: new Date().toISOString(),
        },
      },
    });

    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}
