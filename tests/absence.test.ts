/**
 * Garde-fous sur les absences — cas tire des donnees reelles du 25/12/2026.
 *
 * Lancer : npx tsx tests/absence.test.ts
 */
import { readFileSync } from "node:fs";
import { periodeAbsenceRefusee, finEffective, estNonTravaille } from "../src/lib/absence";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

// --- Saisie ---------------------------------------------------------------
check("sans date de fin, c'est refuse", (periodeAbsenceRefusee("2026-10-17", "") || "").includes("obligatoire"));
check("une date de fin faite d'espaces est refusee", periodeAbsenceRefusee("2026-10-17", "   ") !== null);
check("une date de fin absente est refusee", periodeAbsenceRefusee("2026-10-17", null) !== null);
check("sans date de debut, c'est refuse", periodeAbsenceRefusee("", "2026-10-17") !== null);
check("une fin avant le debut est refusee", (periodeAbsenceRefusee("2026-10-17", "2026-10-16") || "").includes("antérieure"));
check("un seul jour passe", periodeAbsenceRefusee("2026-10-17", "2026-10-17") === null);
check("plusieurs jours passent", periodeAbsenceRefusee("2026-12-30", "2027-01-04") === null);
check("une date inventee est refusee", periodeAbsenceRefusee("2026-02-01", "2026-02-31") !== null);
check("un texte quelconque est refuse", periodeAbsenceRefusee("2026-02-01", "demain") !== null);

// --- Lecture des anciennes lignes -----------------------------------------
const mai = new Date("2026-05-01T00:00:00.000Z");
const cinqMai = new Date("2026-05-05T00:00:00.000Z");
check("sans fin, l'absence dure un jour", finEffective({ start_date: mai, end_date: null }) === mai);
check("avec une fin, elle est respectee", finEffective({ start_date: mai, end_date: cinqMai }) === cinqMai);

// --- Types ----------------------------------------------------------------
check("un conge est un jour non travaille", estNonTravaille("vacation"));
check("une presence n'en est pas un", !estNonTravaille("presence"));
check("une prime n'en est pas un", !estNonTravaille("bonus"));

// --- Le branchement -------------------------------------------------------
// Une regle juste mais non appelee ne protege personne.
const actions = readFileSync("src/lib/actions.ts", "utf8");
const dashboard = readFileSync("src/app/dispatch/dashboard/page.tsx", "utf8");
check("creation ET modification verifient la periode",
  actions.split("periodeAbsenceRefusee(start_date, end_date)").length - 1 === 2);
check("aucun calcul de cout ne prolonge une absence sans fin",
  !/evt\.end_date \?.*: endDate/.test(actions + dashboard));
for (const f of ["CreateAbsenceForm", "EditAbsenceForm"]) {
  const src = readFileSync(`src/components/forms/${f}.tsx`, "utf8");
  check(`${f} exige la date de fin`, /name="end_date" type="date" required/.test(src));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
