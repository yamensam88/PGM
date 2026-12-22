import { projectKmForfait, type KmForfaitProjection } from "./km-forfait";

/**
 * Le point hebdomadaire — ce que PGM a vu, envoye le lundi matin.
 *
 * Un tableau de bord attend qu'on l'ouvre. Un outil qu'on n'ouvre pas pendant
 * deux semaines est un outil qu'on resilie. Ce module construit le message qui
 * part tout seul : ce que la semaine a rapporte, ce qui a coute plus que prevu,
 * et ce qui va couter la semaine prochaine si personne ne bouge.
 *
 * Il ne contient aucun envoi ni aucun acces a la base : il recoit des chiffres
 * et rend un contenu. C'est ce qui permet de le verifier sans serveur de mail
 * et sans jeu de donnees.
 *
 * Trois regles tiennent tout le reste :
 *
 *  1. On n'ecrit que si on a quelque chose a dire. Une semaine sans tournee ne
 *     merite pas un e-mail : elle merite le silence.
 *  2. Aucun chiffre sans son sens. << 12 450 EUR >> ne dit rien ; << 12 450 EUR,
 *     soit 8 % de moins que la semaine derniere >> dit quelque chose.
 *  3. Une seule action proposee par sujet, celle qui rapporte le plus. Une
 *     liste de dix actions ne se fait pas.
 */

export interface DigestRun {
  id: string;
  date: Date | string;
  driverName?: string | null;
  vehiclePlate?: string | null;
  revenue: number;
  costDriver: number;
  costVehicle: number;
  costFuel: number;
  margin: number;
}

export interface DigestVehicle {
  plate: string;
  limit?: number | null;
  extraKmCost?: number | null;
  kmThisMonth?: number | null;
  ownershipType?: string | null;
}

export interface DigestInput {
  orgName: string;
  /** Debut de la semaine ecoulee (lundi). */
  from: Date;
  /** Fin de la semaine ecoulee (dimanche). */
  to: Date;
  /** Tournees terminees de la semaine ecoulee. */
  runs: DigestRun[];
  /** Tournees terminees de la semaine d'avant, pour la comparaison. */
  previousRuns: DigestRun[];
  /** Flotte, pour la projection des forfaits kilometriques. */
  vehicles: DigestVehicle[];
  /** Nombre d'anomalies relevees par le controle des donnees. */
  anomalies?: number;
  /** Date de reference pour la projection des forfaits. */
  today?: Date;
}

export interface DigestAlert {
  plate: string;
  projection: KmForfaitProjection;
}

export interface Digest {
  /** false quand il n'y a rien a dire : on n'envoie pas. */
  worthSending: boolean;
  orgName: string;
  periodLabel: string;
  runCount: number;
  revenue: number;
  costs: number;
  margin: number;
  /** Marge en pourcentage du chiffre d'affaires. */
  marginRate: number;
  /** Variation de la marge en euros par rapport a la semaine precedente. */
  marginDelta: number | null;
  /** Variation en pourcentage, null si la semaine precedente etait vide. */
  marginDeltaRate: number | null;
  /** Tournees a marge negative, les plus couteuses d'abord. */
  lossMakers: DigestRun[];
  /** Total perdu sur ces tournees. */
  lossTotal: number;
  /** Vehicules qui depasseront leur forfait au rythme actuel. */
  kmAlerts: DigestAlert[];
  /** Cout cumule des depassements projetes. */
  kmPenaltyTotal: number;
  anomalies: number;
}

/** Au plus trois tournees citees : de quoi agir, pas de quoi trier. */
export const MAX_LOSS_MAKERS = 3;

const n = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

const jour = (d: Date | string): string => {
  const x = d instanceof Date ? d : new Date(d);
  return `${String(x.getUTCDate()).padStart(2, "0")}/${String(x.getUTCMonth() + 1).padStart(2, "0")}`;
};

export function buildDigest(input: DigestInput): Digest {
  const runs = input.runs ?? [];
  const previous = input.previousRuns ?? [];

  const somme = (rs: DigestRun[], f: (r: DigestRun) => number) => rs.reduce((a, r) => a + n(f(r)), 0);

  const revenue = somme(runs, (r) => r.revenue);
  const costs = somme(runs, (r) => n(r.costDriver) + n(r.costVehicle) + n(r.costFuel));
  const margin = somme(runs, (r) => r.margin);
  const marginRate = revenue > 0 ? (margin / revenue) * 100 : 0;

  const previousMargin = somme(previous, (r) => r.margin);
  const marginDelta = previous.length > 0 ? margin - previousMargin : null;
  // Une variation en pourcentage n'a de sens que si la base n'est ni nulle ni
  // negative : passer de -50 EUR a +50 EUR n'est pas une hausse de 200 %.
  const marginDeltaRate =
    previous.length > 0 && previousMargin > 0 ? ((margin - previousMargin) / previousMargin) * 100 : null;

  const lossMakers = runs
    .filter((r) => n(r.margin) < 0)
    .sort((a, b) => n(a.margin) - n(b.margin))
    .slice(0, MAX_LOSS_MAKERS);
  const lossTotal = runs.filter((r) => n(r.margin) < 0).reduce((a, r) => a + n(r.margin), 0);

  const kmAlerts: DigestAlert[] = [];
  for (const v of input.vehicles ?? []) {
    const projection = projectKmForfait({
      limit: v.limit,
      extraKmCost: v.extraKmCost,
      kmSoFar: v.kmThisMonth,
      ownershipType: v.ownershipType,
      today: input.today,
    });
    if (projection.status === "risque" || projection.status === "depasse") {
      kmAlerts.push({ plate: v.plate, projection });
    }
  }
  kmAlerts.sort((a, b) => b.projection.penalty - a.projection.penalty);
  const kmPenaltyTotal = kmAlerts.reduce((a, x) => a + x.projection.penalty, 0);

  return {
    // Une semaine sans aucune tournee ne merite pas un e-mail. Envoyer dans le
    // vide apprend au destinataire a ne plus ouvrir : c'est ce qui tue un
    // message hebdomadaire, pas son contenu.
    worthSending: runs.length > 0,
    orgName: input.orgName,
    periodLabel: `du ${jour(input.from)} au ${jour(input.to)}`,
    runCount: runs.length,
    revenue,
    costs,
    margin,
    marginRate,
    marginDelta,
    marginDeltaRate,
    lossMakers,
    lossTotal,
    kmAlerts,
    kmPenaltyTotal,
    anomalies: n(input.anomalies),
  };
}

const eur = (x: number) =>
  `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Objet du message. Il doit tenir seul : beaucoup ne liront que lui. */
export function digestSubject(d: Digest): string {
  if (d.kmPenaltyTotal > 0) {
    return `PGM — marge ${eur(d.margin)} ${d.periodLabel}, ${eur(d.kmPenaltyTotal)} de dépassement à éviter`;
  }
  if (d.lossTotal < 0) {
    return `PGM — marge ${eur(d.margin)} ${d.periodLabel}, ${d.lossMakers.length} tournée(s) dans le rouge`;
  }
  return `PGM — marge ${eur(d.margin)} ${d.periodLabel}`;
}

/** Corps du message, en HTML simple : il doit survivre a tous les clients mail. */
export function digestHtml(d: Digest, appUrl: string): string {
  const pct = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)} %`;

  const variation =
    d.marginDelta == null
      ? "<p style=\"margin:4px 0 0;color:#64748b;font-size:13px;\">Première semaine mesurée : pas encore de comparaison.</p>"
      : `<p style="margin:4px 0 0;color:${d.marginDelta >= 0 ? "#15803d" : "#b91c1c"};font-size:13px;">` +
        `${d.marginDelta >= 0 ? "+" : ""}${eur(d.marginDelta)} par rapport à la semaine précédente` +
        `${d.marginDeltaRate != null ? ` (${pct(d.marginDeltaRate)})` : ""}.</p>`;

  const pertes = d.lossMakers.length
    ? `<h3 style="margin:28px 0 8px;font-size:15px;color:#0f172a;">Tournées dans le rouge</h3>
       <p style="margin:0 0 10px;color:#475569;font-size:13px;">
         ${eur(Math.abs(d.lossTotal))} perdus sur la semaine. Les plus lourdes :
       </p>
       <table style="width:100%;border-collapse:collapse;font-size:13px;">
         ${d.lossMakers
           .map(
             (r) => `<tr>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;">${jour(r.date)}</td>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${[r.driverName, r.vehiclePlate]
                 .filter(Boolean)
                 .join(" · ")}</td>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#b91c1c;font-weight:600;">${eur(
                 r.margin
               )}</td>
             </tr>`
           )
           .join("")}
       </table>`
    : "";

  const forfaits = d.kmAlerts.length
    ? `<h3 style="margin:28px 0 8px;font-size:15px;color:#0f172a;">Forfaits kilométriques</h3>
       <p style="margin:0 0 10px;color:#475569;font-size:13px;">
         ${eur(d.kmPenaltyTotal)} de dépassement si rien ne change d'ici la fin du mois.
       </p>
       <table style="width:100%;border-collapse:collapse;font-size:13px;">
         ${d.kmAlerts
           .map((a) => {
             const p = a.projection;
             const consigne =
               p.status === "depasse"
                 ? "forfait déjà dépassé"
                 : p.kmPerDayToStayWithin != null
                   ? `${Math.round(p.kmPerDayToStayWithin).toLocaleString("fr-FR")} km/jour max sur ${p.daysLeft} jours`
                   : "—";
             return `<tr>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:600;">${a.plate}</td>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#475569;">${consigne}</td>
               <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#b45309;font-weight:600;">${eur(
                 p.penalty
               )}</td>
             </tr>`;
           })
           .join("")}
       </table>`
    : "";

  const anomalies = d.anomalies
    ? `<p style="margin:24px 0 0;color:#475569;font-size:13px;">
         ${d.anomalies.toLocaleString("fr-FR")} anomalie(s) de saisie attendent dans
         <a href="${appUrl}/dispatch/controle" style="color:#4f46e5;">Contrôle des données</a>.
       </p>`
    : "";

  return `
<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:620px;margin:0 auto;padding:24px;color:#0f172a;">
  <p style="margin:0 0 4px;color:#64748b;font-size:12px;text-transform:uppercase;letter-spacing:.08em;">
    ${d.orgName} — semaine ${d.periodLabel}
  </p>
  <h2 style="margin:0 0 2px;font-size:28px;">${eur(d.margin)}</h2>
  <p style="margin:0;color:#475569;font-size:13px;">
    de marge sur ${d.runCount.toLocaleString("fr-FR")} tournée(s), ${eur(d.revenue)} facturés
    (${d.marginRate.toFixed(1)} % du chiffre d'affaires).
  </p>
  ${variation}
  ${pertes}
  ${forfaits}
  ${anomalies}
  <div style="margin:28px 0 0;">
    <a href="${appUrl}/dispatch/dashboard" style="background:#4f46e5;color:#fff;padding:11px 22px;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">
      Ouvrir le tableau de bord
    </a>
  </div>
  <p style="margin:24px 0 0;color:#94a3b8;font-size:11px;">
    Ce message est calculé sur vos tournées terminées. Pour ne plus le recevoir,
    répondez simplement « stop ».
  </p>
</div>`;
}
