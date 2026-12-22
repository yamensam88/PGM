/**
 * La decomposition du CA : ce qui rend le calcul contestable.
 *
 * Un total de 118,80 EUR ne se verifie pas. 76 x 1,50 + 16 x 0,30, si.
 * Ces tests verrouillent deux choses :
 *   - la somme des lignes affichees egale TOUJOURS computeRunRevenue, sinon
 *     l'ecran mentirait sur le calcul qu'il pretend expliquer ;
 *   - l'ecart au CA enregistre est bien detecte, car c'est lui qui revele
 *     qu'un autre ecran a applique une autre formule.
 */
import { explainRunRevenue, computeRunRevenue, REVENUE_DRIFT_TOLERANCE } from "../src/lib/finance";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const grille = {
  base_daily_flat: 0,
  unit_price_stop: 0.5,
  unit_price_package: 1.5,
  bonus_relay_point: 0.3,
};

const tournee = (o: Record<string, unknown> = {}) => ({
  rate_card: grille,
  stops_completed: 0,
  packages_delivered: 0,
  packages_relay: 0,
  packages_advised_relay: 0,
  ...o,
});

console.log("\n--- Le cas de reference du 21/12, repris de la base ---------------\n");
{
  const run = tournee({ packages_delivered: 76, packages_relay: 16, revenue_calculated: 118.8 });
  const e = explainRunRevenue(run);
  check("le total vaut 118,80 EUR", Math.abs(e.total - 118.8) < 0.001, String(e.total));
  check("aucun ecart avec le CA enregistre", e.drift === 0, String(e.drift));
  check("la ligne des directs annonce 76 x 1,50 EUR",
    e.lines.some((l) => l.detail.includes("76 ×") && Math.abs(l.amount - 114) < 0.001));
  check("la ligne des relais annonce 16 x 0,30 EUR",
    e.lines.some((l) => l.detail.includes("16 ×") && Math.abs(l.amount - 4.8) < 0.001));
}

console.log("\n--- La somme des lignes EGALE toujours le CA calcule ---------------\n");
{
  let ecarts = 0;
  for (const d of [0, 1, 7, 76, 300]) {
    for (const r of [0, 1, 16, 50]) {
      for (const c of [0, 5, 40]) {
        for (const ar of [0, 3]) {
          const run = tournee({ packages_delivered: d, packages_relay: r, packages_advised_relay: ar, stops_completed: c });
          const e = explainRunRevenue(run);
          if (Math.abs(e.total - computeRunRevenue(run)) > 0.001) ecarts++;
        }
      }
    }
  }
  check("120 combinaisons : la decomposition ne s'ecarte jamais du calcul", ecarts === 0, `${ecarts} ecart(s)`);
}

console.log("\n--- Le forfait journalier ------------------------------------------\n");
{
  const run = tournee({ rate_card: { ...grille, base_daily_flat: 45 }, packages_delivered: 10 });
  const e = explainRunRevenue(run);
  check("le forfait apparait en ligne", e.lines.some((l) => l.label.includes("Forfait") && l.amount === 45));
  check("forfait + colis = 60 EUR", Math.abs(e.total - 60) < 0.001, String(e.total));

  const sansForfait = explainRunRevenue(tournee({ packages_delivered: 10 }));
  check("pas de ligne forfait quand il est nul", !sansForfait.lines.some((l) => l.label.includes("Forfait")));
}

console.log("\n--- L'ecart qui revele une autre formule ---------------------------\n");
{
  // Ce qu'aurait produit un ecran prelevant les relais sur les livres :
  // 60 x 1,50 + 16 x 0,30 = 94,80 au lieu de 118,80.
  const run = tournee({ packages_delivered: 76, packages_relay: 16, revenue_calculated: 94.8 });
  const e = explainRunRevenue(run);
  check("l'ecart de 24 EUR est detecte", Math.abs((e.drift ?? 0) + 24) < 0.001, String(e.drift));
  check("l'ecart depasse la tolerance d'arrondi", Math.abs(e.drift ?? 0) > REVENUE_DRIFT_TOLERANCE);
}
{
  const run = tournee({ packages_delivered: 76, packages_relay: 16, revenue_calculated: 118.81 });
  const e = explainRunRevenue(run);
  check("un centime d'arrondi ne declenche rien", Math.abs(e.drift ?? 0) <= REVENUE_DRIFT_TOLERANCE, String(e.drift));
}

console.log("\n--- Sans grille tarifaire, on n'invente rien -----------------------\n");
{
  const e = explainRunRevenue({ stops_completed: 10, packages_delivered: 80, revenue_calculated: 120 });
  check("l'absence de grille est signalee", e.missingRateCard === true);
  check("aucune ligne n'est fabriquee", e.lines.length === 0);
  check("aucun ecart n'est annonce sans grille", e.drift === null);
}

console.log("\n--- Une tournee non cloturee ---------------------------------------\n");
{
  const e = explainRunRevenue(tournee({ packages_delivered: 0 }));
  check("CA nul, lignes quand meme presentes", e.total === 0 && e.lines.length > 0);
  check("pas d'ecart annonce sans CA enregistre", e.drift === null);
}

console.log("\n--- Valeurs aberrantes ---------------------------------------------\n");
{
  const e = explainRunRevenue(tournee({ packages_delivered: -5, packages_relay: 10, packages_advised_relay: 40 }));
  check("aucune ligne negative", e.lines.every((l) => l.amount >= 0));
  check("total positif ou nul", e.total >= 0, String(e.total));
}
{
  const e = explainRunRevenue(tournee({ packages_delivered: "76" as unknown as number, packages_relay: null }));
  check("une chaine est lue comme un nombre", Math.abs(e.total - 114) < 0.001, String(e.total));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
