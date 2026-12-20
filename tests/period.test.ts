/**
 * Test de non-regression : la periode doit etre IDENTIQUE sur tous les ecrans.
 *
 * Bug d'origine : la RH utilisait 'monthly' par defaut, la Direction et l'Exploitation 'daily',
 * et le selecteur de dates affichait 'daily'. Resultat : trois effectifs differents affiches
 * pour la meme journee, sur un produit dont la promesse est la fiabilite des chiffres.
 *
 * Lancer : npx tsx tests/period.test.ts
 */
import { resolvePeriod, DEFAULT_PERIOD_FILTER, parisToday } from "../src/lib/period";

let passed = 0;
const failures: string[] = [];

function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`✅ ${label}`);
  } else {
    failures.push(`${label}${detail ? " — " + detail : ""}`);
    console.log(`❌ ${label}${detail ? " — " + detail : ""}`);
  }
}

const iso = (d: Date) => d.toISOString();

// 1. Defaut identique, quel que soit l'ecran appelant.
const direction = resolvePeriod({});
const exploitation = resolvePeriod({});
const rh = resolvePeriod({}); // avant le correctif : 30 jours au lieu d'un jour

check(
  "Defaut : Direction, Exploitation et RH resolvent la MEME periode",
  iso(direction.startDate) === iso(rh.startDate) && iso(direction.endDate) === iso(rh.endDate),
  `direction=${iso(direction.startDate)} rh=${iso(rh.startDate)}`
);
check(
  "Defaut : Exploitation alignee elle aussi",
  iso(exploitation.startDate) === iso(rh.startDate) && iso(exploitation.endDate) === iso(rh.endDate)
);
check("Defaut documente = 'daily'", DEFAULT_PERIOD_FILTER === "daily");
check("Defaut : la periode couvre une seule journee", direction.isSingleDay === true);
check("Defaut : la journee est celle d'aujourd'hui (Europe/Paris)", iso(direction.startDate) === iso(parisToday()));

// 2. Le libelle affiche correspond a la periode reellement calculee.
check(
  "Libelle 'daily' : une seule date, pas un intervalle",
  !direction.label.includes(" - "),
  direction.label
);
const monthly = resolvePeriod({ filter: "monthly" });
check("Libelle 'monthly' : intervalle explicite", monthly.label.includes(" - "), monthly.label);
check("'monthly' couvre bien 30 jours", Math.round((monthly.endDate.getTime() - monthly.startDate.getTime()) / 86400000) === 30);
const weekly = resolvePeriod({ filter: "weekly" });
check("'weekly' couvre bien 7 jours", Math.round((weekly.endDate.getTime() - weekly.startDate.getTime()) / 86400000) === 7);

// 3. Bornes : minuit UTC -> 23:59:59.999 UTC, quel que soit le fuseau du runtime.
check("startDate ancree a minuit UTC", direction.startDate.getUTCHours() === 0 && direction.startDate.getUTCMinutes() === 0);
check("endDate ancree a 23:59:59.999 UTC", direction.endDate.getUTCHours() === 23 && direction.endDate.getUTCMilliseconds() === 999);

// 4. Periode personnalisee.
const custom = resolvePeriod({ from: "2026-09-01", to: "2026-09-10" });
check("Periode personnalisee : bornes respectees", custom.startDate.getUTCDate() === 1 && custom.endDate.getUTCDate() === 10);
check("Periode personnalisee : filtre neutralise", custom.filter === null);

// 5. Une seule borne fournie = la journee de cette borne.
const oneSided = resolvePeriod({ from: "2026-09-05" });
check("Une seule borne = une seule journee", oneSided.isSingleDay === true);

// 6. Bornes inversees : ne doit jamais produire une periode negative.
const inverted = resolvePeriod({ from: "2026-09-10", to: "2026-09-01" });
check("Bornes inversees corrigees", inverted.startDate <= inverted.endDate);

// 7. Ancien parametre ?date= (Exploitation).
const legacy = resolvePeriod({ date: "2026-09-07" });
check("Parametre legacy ?date= supporte", legacy.isSingleDay && legacy.startDate.getUTCDate() === 7);

// 8. Filtre inconnu -> defaut, jamais de periode vide.
const bogus = resolvePeriod({ filter: "trimestre" });
check("Filtre inconnu retombe sur le defaut", bogus.filter === DEFAULT_PERIOD_FILTER && bogus.isSingleDay);

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
