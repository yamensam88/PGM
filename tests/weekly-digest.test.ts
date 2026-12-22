/**
 * Tests du point hebdomadaire.
 *
 * Un message automatique se juge sur deux choses : ce qu'il dit, et ce qu'il
 * s'interdit de dire. Les pieges verifies ici sont ceux qui font resilier :
 * envoyer dans le vide, annoncer une hausse de 200 % quand on passe de -50 a
 * +50 EUR, et noyer trois actions utiles sous dix lignes de contexte.
 */
import {
  buildDigest,
  digestSubject,
  digestHtml,
  MAX_LOSS_MAKERS,
  type DigestRun,
  type DigestVehicle,
} from "../src/lib/weekly-digest";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log("✅ " + label);
  } else {
    failures.push(label + (detail ? ` (${detail})` : ""));
    console.log("❌ " + label + (detail ? ` (${detail})` : ""));
  }
}

const LUNDI = new Date(Date.UTC(2026, 11, 14));
const DIMANCHE = new Date(Date.UTC(2026, 11, 20));
const plat = (s: string) => s.replace(/\s/g, " ");

const run = (o: Partial<DigestRun> & { id: string }): DigestRun => ({
  date: "2026-12-15",
  driverName: "jean dupont",
  vehiclePlate: "HK-212-CR",
  revenue: 200,
  costDriver: 70,
  costVehicle: 40,
  costFuel: 25,
  margin: 65,
  ...o,
});

const base = (o: Partial<Parameters<typeof buildDigest>[0]> = {}) =>
  buildDigest({
    orgName: "PGM Europe",
    from: LUNDI,
    to: DIMANCHE,
    runs: [run({ id: "a" }), run({ id: "b" })],
    previousRuns: [run({ id: "p1" })],
    vehicles: [],
    today: new Date(Date.UTC(2026, 11, 21)),
    ...o,
  });

{
  const d = base({ runs: [] });
  check("une semaine sans tournee ne vaut pas un e-mail", d.worthSending === false);
}

{
  const d = base();
  check("une semaine avec des tournees vaut un e-mail", d.worthSending === true);
  check("le chiffre d'affaires est la somme des tournees", d.revenue === 400);
  check("la marge est la somme des marges", d.margin === 130);
  check("les couts sont la somme des trois postes", d.costs === 270);
  check("le taux de marge est rapporte au CA", Math.abs(d.marginRate - 32.5) < 0.01, String(d.marginRate));
  check("la periode est lisible", d.periodLabel === "du 14/12 au 20/12", d.periodLabel);
}

{
  // 130 cette semaine contre 65 la precedente : +65 EUR, +100 %.
  const d = base();
  check("la variation en euros est calculee", d.marginDelta === 65);
  check("la variation en pourcentage aussi", Math.abs((d.marginDeltaRate ?? 0) - 100) < 0.01);
}

{
  const d = base({ previousRuns: [] });
  check("sans semaine precedente, aucune variation inventee", d.marginDelta === null);
  check("et aucun pourcentage", d.marginDeltaRate === null);
  check("le message le dit au lieu de se taire", digestHtml(d, "https://x").includes("Première semaine"));
}

{
  // Le piege : passer d'une marge negative a une marge positive.
  const d = base({ previousRuns: [run({ id: "p1", margin: -50 })] });
  check("la variation en euros reste juste", d.marginDelta === 180);
  check(
    "mais aucun pourcentage n'est annonce sur une base negative",
    d.marginDeltaRate === null,
    String(d.marginDeltaRate)
  );
}

{
  const d = base({
    runs: [
      run({ id: "a", margin: 65 }),
      run({ id: "b", margin: -120 }),
      run({ id: "c", margin: -40 }),
      run({ id: "d", margin: -300 }),
      run({ id: "e", margin: -15 }),
    ],
  });
  check("les tournees dans le rouge sont citees", d.lossMakers.length === MAX_LOSS_MAKERS);
  check("la plus lourde vient en premier", d.lossMakers[0].margin === -300);
  check("la perte totale compte TOUTES les tournees negatives", d.lossTotal === -475, String(d.lossTotal));
  check("au plus trois sont citees", MAX_LOSS_MAKERS === 3);
}

{
  const d = base({ runs: [run({ id: "a", margin: 65 })] });
  check("sans tournee negative, aucune section rouge", d.lossMakers.length === 0 && d.lossTotal === 0);
  check("et le corps du message n'en parle pas", !digestHtml(d, "https://x").includes("dans le rouge"));
}

{
  // Au 21 decembre : 17 jours ouvres ecoules sur 26.
  // 3 400 km sur un forfait de 4 000 : 200 km/jour, projection 5 200 km.
  const vehicles: DigestVehicle[] = [
    { plate: "HK-212-CR", limit: 4000, extraKmCost: 0.18, kmThisMonth: 3400, ownershipType: "rented" },
    { plate: "HB-941-CY", limit: 4000, extraKmCost: 0.18, kmThisMonth: 900, ownershipType: "rented" },
    { plate: "GT-078-JE", limit: 0, extraKmCost: 0.18, kmThisMonth: 9000, ownershipType: "owned" },
  ];
  const d = base({ vehicles });
  check("seuls les vehicules en risque sont cites", d.kmAlerts.length === 1, String(d.kmAlerts.length));
  check("le vehicule tranquille n'apparait pas", !d.kmAlerts.some((a) => a.plate === "HB-941-CY"));
  check("le vehicule en propriete n'apparait pas", !d.kmAlerts.some((a) => a.plate === "GT-078-JE"));
  check("le cout du depassement est chiffre", d.kmPenaltyTotal > 0);
  const html = plat(digestHtml(d, "https://x"));
  check("le message donne la consigne journaliere", /km\/jour max sur \d+ jours/.test(html));
}

{
  const vehicles: DigestVehicle[] = [
    { plate: "A", limit: 4000, extraKmCost: 0.18, kmThisMonth: 3400, ownershipType: "rented" },
    { plate: "B", limit: 4000, extraKmCost: 0.18, kmThisMonth: 5000, ownershipType: "rented" },
  ];
  const d = base({ vehicles });
  check("les vehicules sont classes par cout decroissant",
    d.kmAlerts[0].projection.penalty >= d.kmAlerts[1].projection.penalty);
  check("un forfait deja depasse est inclus", d.kmAlerts.some((a) => a.projection.status === "depasse"));
}

{
  const d = base({ anomalies: 12 });
  const html = digestHtml(d, "https://pgm.supply");
  check("les anomalies de saisie sont rappelees", html.includes("12 anomalie(s)"));
  check("avec le lien vers le controle", html.includes("/dispatch/controle"));
}

{
  const d = base({ anomalies: 0 });
  check("sans anomalie, rien n'est dit", !digestHtml(d, "https://x").includes("anomalie"));
}

{
  // L'objet doit tenir seul : beaucoup ne liront que lui.
  const d1 = base();
  check("l'objet porte la marge", plat(digestSubject(d1)).includes("130,00 €"));

  const d2 = base({ runs: [run({ id: "a", margin: -120 })] });
  check("l'objet signale le rouge quand il y en a", digestSubject(d2).includes("rouge"));

  const d3 = base({
    vehicles: [{ plate: "A", limit: 4000, extraKmCost: 0.18, kmThisMonth: 3400, ownershipType: "rented" }],
  });
  check("le depassement passe avant le reste dans l'objet", digestSubject(d3).includes("dépassement"));
}

{
  const d = base();
  const html = digestHtml(d, "https://pgm.supply");
  check("le lien du tableau de bord pointe sur le bon domaine", html.includes("https://pgm.supply/dispatch/dashboard"));
  check("une sortie est offerte", html.includes("stop"));
  check("le nom de l'organisation apparait", html.includes("PGM Europe"));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
