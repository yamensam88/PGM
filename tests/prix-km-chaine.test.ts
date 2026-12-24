/**
 * Le prix au kilometre, de bout en bout.
 *
 * Il a d'abord ete ajoute au calcul et aux formulaires de saisie, mais PAS a
 * l'endroit ou l'exploitant lit sa grille. Le resultat etait une carte
 * d'apparence complete — forfait, colis, collecte, relais — et un chiffre
 * d'affaires qu'aucune ligne affichee n'expliquait.
 *
 * Ces tests balayent le code pour que le prix au kilometre ne puisse plus
 * manquer nulle part : la ou on le saisit, la ou on le lit, la ou on le
 * recalcule, et la ou l'on juge qu'une grille est complete.
 */
import fs from "fs";
import path from "path";
import { rateCardHasPrice } from "../src/lib/readiness";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}
const ROOT = process.cwd();
const lire = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

console.log("\n--- La ou l'on saisit une grille -----------------------------------\n");
{
  const f = lire("src/components/forms/RateCardForms.tsx");
  check("le formulaire de creation porte le champ",
    (f.match(/name="unit_price_km"/g) || []).length === 2,
    String((f.match(/name="unit_price_km"/g) || []).length));

  const a = lire("src/lib/actions.ts");
  check("createRateCard l'enregistre", a.includes("unit_price_km,"));
  check("updateRateCard l'enregistre aussi",
    (a.match(/unit_price_km,/g) || []).length >= 2,
    String((a.match(/unit_price_km,/g) || []).length));
}

console.log("\n--- La ou l'on LIT une grille --------------------------------------\n");
{
  // C'est l'oubli d'origine : la carte recapitulative des Parametres.
  const m = lire("src/components/settings/ClientRateCardsManager.tsx");
  check("la carte de la grille affiche le prix au km", m.includes("unit_price_km"));
  check("elle l'affiche avec trois decimales", /unit_price_km[^)]*\)\.toFixed\(3\)/.test(m));

  const d = lire("src/components/finances/DirectionRealPrices.tsx");
  check("l'ecran des prix reels l'affiche", d.includes("unit_price_km"));
  check("et permet de le corriger", d.includes('name="unit_price_km"'));
}

console.log("\n--- La ou l'on recalcule -------------------------------------------\n");
{
  const dash = lire("src/app/dispatch/dashboard/page.tsx");
  // En mode « prix reels », le cockpit recalcule le CA de chaque tournee. Sans
  // km_total, un client paye au kilometre verrait son CA s'effondrer au moment
  // de basculer, sans qu'aucun ecran n'explique pourquoi.
  const appel = dash.slice(dash.indexOf("computeRunRevenue({ rate_card: realRate"));
  check("le mode « prix reels » transmet le kilometrage",
    appel.slice(0, 400).includes("km_total"));

  const a = lire("src/lib/actions.ts");
  // On ne compte que les APPELS au calcul du CA : km_total apparait aussi dans
  // les ecritures en base, qui n'ont rien a voir avec la facturation.
  const appels = a.split("\n").filter((l) => l.includes("computeRunRevenue({") && l.includes("km_total:"));
  check("les quatre ecrans de cloture transmettent le kilometrage",
    appels.length === 4, String(appels.length));
  check("et le prix au kilometre",
    (a.match(/unit_price_km: price_km/g) || []).length === 4,
    String((a.match(/unit_price_km: price_km/g) || []).length));
}

console.log("\n--- La ou l'on juge qu'une grille est complete ----------------------\n");
{
  // Un donneur d'ordre qui paie la distance a une grille complete SANS aucun
  // prix au colis. La signaler comme << sans tarif >> serait crier au loup.
  check("une grille au kilometre seul est reconnue comme tarifee",
    rateCardHasPrice({ unit_price_km: 1.2 }) === true);
  check("une grille vide reste signalee",
    rateCardHasPrice({}) === false);
  check("un prix au kilometre nul ne suffit pas",
    rateCardHasPrice({ unit_price_km: 0 }) === false);
  check("une grille au colis reste reconnue",
    rateCardHasPrice({ unit_price_package: 1.5 }) === true);

  for (const p of ["src/app/dispatch/dashboard/page.tsx", "src/app/dispatch/mise-en-route/page.tsx"]) {
    const src = lire(p);
    const sel = src.slice(src.indexOf("unit_price_stop: true"));
    check(`${path.basename(path.dirname(p))} charge la colonne depuis la base`,
      sel.slice(0, 260).includes("unit_price_km: true"));
  }
}

console.log("\n--- Le schema -------------------------------------------------------\n");
{
  const schema = lire("prisma/schema.prisma");
  const bloc = schema.slice(schema.indexOf("model RateCard"), schema.indexOf("model RateCard") + 1400);
  check("la colonne est declaree", bloc.includes("unit_price_km"));
  check("avec un defaut a zero, pour ne rien changer aux grilles existantes",
    /unit_price_km\s+Decimal\?\s+@default\(0\)/.test(bloc));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
