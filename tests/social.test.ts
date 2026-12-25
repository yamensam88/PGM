/**
 * Tests de conformite sociale : statut du travailleur, retenues, conges payes.
 *
 * Lancer : npx tsx tests/social.test.ts
 */
import { normalizeWorker, contractLabel, isIndependant, accruesPaidLeave, costCategoryOf, contractOptionsFor } from "../src/lib/worker";
import { computeAbsenceDeduction, evaluateAttendanceBonus, workingDaysInMonth } from "../src/lib/payroll";
import { readFileSync } from "node:fs";
import { computeLeaveBalance, leaveEventsFilter, leavePeriodStart, roundHalfDay } from "../src/lib/leave";
import { DEFAULT_HR_SETTINGS, type HrSettings } from "../src/lib/hr-settings";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}
const near = (a: number, b: number, eps = 0.02) => Math.abs(a - b) < eps;

// ─────────────────────────── 1. Salarié / indépendant ───────────────────────────
console.log("\n── Statut du travailleur ──");

const cdiIndependant = normalizeWorker({ worker_type: "independant", employment_type: "CDI" });
check("Un indépendant ne peut pas porter un CDI", cdiIndependant.employment_type === "Sous-traitance", cdiIndependant.employment_type);
check("La correction est expliquée, pas silencieuse", !!cdiIndependant.corrected, String(cdiIndependant.corrected));

const salarieSousTraitance = normalizeWorker({ worker_type: "salarie", employment_type: "Sous-traitance" });
check("Un salarié ne peut pas porter un contrat de prestation", salarieSousTraitance.employment_type === "CDI");

const cdd = normalizeWorker({ worker_type: "salarie", employment_type: "CDD" });
check("Un contrat valide est conservé tel quel", cdd.employment_type === "CDD" && cdd.corrected === null);
check("La casse est tolérée", normalizeWorker({ worker_type: "salarie", employment_type: "cdi" }).employment_type === "CDI");

check("Libellé cohérent pour un indépendant", contractLabel({ worker_type: "independant", employment_type: "CDI" }) === "Indépendant · Sous-traitance",
  contractLabel({ worker_type: "independant", employment_type: "CDI" }));
check("Libellé cohérent pour un salarié", contractLabel({ worker_type: "salarie", employment_type: "CDD" }) === "Salarié · CDD");
check("Aucun libellé ne combine « CDI » et « Indépendant »",
  !contractLabel({ worker_type: "independant", employment_type: "CDI" }).includes("CDI"));

check("Un indépendant est une charge externe", costCategoryOf({ worker_type: "independant" }) === "charge_externe");
check("Un salarié relève de la masse salariale", costCategoryOf({ worker_type: "salarie" }) === "masse_salariale");
check("Un indépendant n'acquiert pas de congés payés", accruesPaidLeave({ worker_type: "independant" }) === false);
check("Les contrats proposés dépendent du statut",
  !contractOptionsFor("independant").includes("CDI" as any) && contractOptionsFor("salarie").includes("CDI" as any));

// ─────────────────────────── 2. Retenue pour absence ───────────────────────────
console.log("\n── Retenue pour absence ──");

const s: HrSettings = { ...DEFAULT_HR_SETTINGS };
/** Salaire mensuel BRUT du cas de test. */
const SALAIRE = 2000;

const d3 = computeAbsenceDeduction({ monthlyGrossSalary: SALAIRE, absenceDays: 3, settings: s, isSalarie: true });
// 2000 / 151,67 = 13,1866 €/h ; 3 j × 7 h = 21 h → 276,92 €
check("Retenue proportionnelle aux heures de référence", near(d3.amount, 276.92, 0.05), String(d3.amount));
check("La base de calcul est affichable", d3.formula.includes("151.67") && d3.formula.includes("21"), d3.formula);

const dIndep = computeAbsenceDeduction({ monthlyGrossSalary: SALAIRE, absenceDays: 3, settings: s, isSalarie: false });
check("Aucune retenue possible sur un indépendant", dIndep.amount === 0 && !!dIndep.blockedReason);

const dNoSalary = computeAbsenceDeduction({ monthlyGrossSalary: 0, absenceDays: 3, settings: s, isSalarie: true });
check("Sans salaire de référence, aucune retenue n'est proposée", dNoSalary.amount === 0 && !!dNoSalary.blockedReason);

const dHuge = computeAbsenceDeduction({ monthlyGrossSalary: SALAIRE, absenceDays: 40, settings: s, isSalarie: true });
check("La retenue ne peut jamais dépasser le salaire du mois", dHuge.amount <= SALAIRE, String(dHuge.amount));
check("Le plafonnement est signalé dans la formule", dHuge.formula.includes("plafonné"));

// Le bug d'origine : on retenait le COUT EMPLOYEUR journalier (ex. 108 €/j).
const ancienCalcul = 3 * 108; // 324 € — au-dessus du montant licite
check("Le nouveau calcul est inférieur à l'ancien (coût employeur)", d3.amount < ancienCalcul, `${d3.amount} vs ${ancienCalcul}`);

const dTrent = computeAbsenceDeduction({ monthlyGrossSalary: SALAIRE, absenceDays: 3, settings: { ...s, deductionMethod: "trentiemes" }, isSalarie: true });
check("Méthode des trentièmes : 2000 ÷ 30 × 3 = 200 €", near(dTrent.amount, 200));

const wd = workingDaysInMonth(new Date(Date.UTC(2026, 8, 15))); // septembre 2026
check("Jours ouvrés de septembre 2026 = 22", wd === 22, String(wd));

check("Zéro jour d'absence → aucune retenue", computeAbsenceDeduction({ monthlyGrossSalary: SALAIRE, absenceDays: 0, settings: s, isSalarie: true }).amount === 0);

// ─────────────────────────── 3. Prime d'assiduité ───────────────────────────
console.log("\n── Prime d'assiduité ──");

const bDefault = evaluateAttendanceBonus({ settings: s, isSalarie: true, presenceDays: 20, sickDays: 0, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Prime désactivée par défaut", bDefault.unavailable === true && bDefault.granted === false);

const sansFondement: HrSettings = { ...s, bonusEnabled: true, bonusLegalBasis: "" };
const bSansBase = evaluateAttendanceBonus({ settings: sansFondement, isSalarie: true, presenceDays: 20, sickDays: 0, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Activée sans fondement écrit : refusée et expliquée", bSansBase.unavailable === true && !!bSansBase.warning);
check("L'avertissement cite l'article L1331-2", (bSansBase.warning || "").includes("L1331-2"));

const avecFondement: HrSettings = { ...s, bonusEnabled: true, bonusLegalBasis: "Accord du 12/03/2025, art. 4" };
const bOk = evaluateAttendanceBonus({ settings: avecFondement, isSalarie: true, presenceDays: 20, sickDays: 0, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Conditions remplies : prime accordée", bOk.granted === true);

// Le bug d'origine : la prime tombait dès le 1er jour d'arrêt maladie, sans paramétrage.
const bMalade = evaluateAttendanceBonus({ settings: avecFondement, isSalarie: true, presenceDays: 20, sickDays: 4, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Un arrêt maladie ne fait plus perdre la prime par défaut", bMalade.granted === true);

const sickLoss: HrSettings = { ...avecFondement, bonusLostOnSickLeave: true };
const bMaladeOpt = evaluateAttendanceBonus({ settings: sickLoss, isSalarie: true, presenceDays: 20, sickDays: 4, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Si l'employeur l'active, la perte s'applique…", bMaladeOpt.granted === false);
check("…mais le risque de discrimination est signalé", (bMaladeOpt.warning || "").includes("L1132-1"));

const bIndep = evaluateAttendanceBonus({ settings: avecFondement, isSalarie: false, presenceDays: 20, sickDays: 0, unjustifiedAbsenceDays: 0, sanctions: 0 });
check("Jamais de prime d'assiduité pour un indépendant (indice de subordination)", bIndep.unavailable === true);

const bAbs = evaluateAttendanceBonus({ settings: avecFondement, isSalarie: true, presenceDays: 20, sickDays: 0, unjustifiedAbsenceDays: 2, sanctions: 0 });
check("Absence injustifiée : prime refusée avec motif chiffré", bAbs.granted === false && bAbs.reason.includes("2"));

// ─────────────────────────── 4. Congés payés ───────────────────────────
console.log("\n── Congés payés ──");

const on = new Date(Date.UTC(2026, 8, 16)); // 16 septembre 2026
const ps = leavePeriodStart(on, s);
check("Période de référence : 1er juin 2026", ps.getUTCFullYear() === 2026 && ps.getUTCMonth() === 5 && ps.getUTCDate() === 1,
  ps.toISOString());
check("Avant le 1er juin, on est sur la période précédente",
  leavePeriodStart(new Date(Date.UTC(2026, 2, 10)), s).getUTCFullYear() === 2025);

const ancien = {
  worker_type: "salarie",
  hire_date: "2024-09-02",
  paid_leave_balance: 40,        // reliquat manifestement dérivé
  paid_leave_reference_date: null,
  hr_events: [],
};
const b = computeLeaveBalance(ancien, s, on);
check("Le solde ne dépasse plus le plafond annuel + report", b.balance <= s.leaveAnnualCap + s.leaveCarryOverCap, String(b.balance));
check("Acquisition plafonnée à 25 jours", b.accruedCurrent <= 25, String(b.accruedCurrent));
check("Le report est plafonné", b.carriedOver <= s.leaveCarryOverCap);
check("Le solde est arrondi à la demi-journée", b.balance * 2 === Math.round(b.balance * 2), String(b.balance));
check("Les bornes de période sont exposées", b.periodStart.getUTCMonth() === 5 && b.periodEnd.getUTCMonth() === 4);

const sansReport: HrSettings = { ...s, leaveCarryOverAllowed: false };
const b2 = computeLeaveBalance(ancien, sansReport, on);
check("Report interdit : le reliquat est perdu et affiché comme tel", b2.carriedOver === 0 && b2.lost === 40, `${b2.carriedOver}/${b2.lost}`);

const avecConges = {
  worker_type: "salarie",
  hire_date: "2020-01-01",
  paid_leave_balance: 0,
  hr_events: [{ event_type: "vacation", start_date: "2026-08-03", end_date: "2026-08-07" }],
};
const b3 = computeLeaveBalance(avecConges, s, on);
check("Congés pris décomptés, bornes incluses (5 jours)", b3.taken === 5, String(b3.taken));

const indep = { worker_type: "independant", hire_date: "2024-01-01", paid_leave_balance: 30, hr_events: [] };
const b4 = computeLeaveBalance(indep, s, on);
check("Un indépendant a un solde de congés nul", b4.balance === 0 && !!b4.note);

// Jours reellement travailles : mardi-samedi, le lundi en heures supplementaires.
const pris = (settings: HrSettings, ...periodes: [string, string | null][]) =>
  computeLeaveBalance({
    worker_type: "salarie", hire_date: "2024-01-01", paid_leave_balance: 0,
    hr_events: periodes.map(([start_date, end_date]) => ({ event_type: "vacation", start_date, end_date })),
  }, settings, on).taken;
const marSam: HrSettings = { ...s, leaveWorkingDays: [2, 3, 4, 5, 6] };
const ouvrables: HrSettings = { ...s, leaveUnit: "ouvrables" };
check("Mardi-samedi : une semaine entière vaut 5 jours", pris(marSam, ["2026-08-24", "2026-08-30"]) === 5);
check("Mardi-samedi : un lundi ne consomme rien", pris(marSam, ["2026-09-07", "2026-09-07"]) === 0);
check("Mardi-samedi : un samedi consomme un jour", pris(marSam, ["2026-09-05", "2026-09-05"]) === 1);
check("Lundi-vendredi par défaut : le samedi ne consomme rien", pris(s, ["2026-09-05", "2026-09-05"]) === 0);
check("Ouvrables : une semaine vaut 6 jours", pris(ouvrables, ["2026-08-24", "2026-08-30"]) === 6);
check("Un jour férié n'est pas décompté", pris(s, ["2026-07-13", "2026-07-17"]) === 4);
check("Deux lignes sur le même jour ne comptent qu'une fois", pris(s, ["2026-09-08", "2026-09-09"], ["2026-09-09", null]) === 2);

// Le solde ne doit pas dependre des dates affichees (corrige le 25/12/2026).
const filtre = leaveEventsFilter(s, on);
check("Les congés chargés couvrent toute la période de référence",
  filtre.start_date.lte.toISOString().startsWith("2027-05-31") &&
  (filtre.OR[0] as any).end_date.gte.toISOString().startsWith("2026-06-01"));
check("Une ligne sans fin ne compte que dans sa propre période",
  (filtre.OR[1] as any).end_date === null && (filtre.OR[1] as any).start_date.gte.toISOString().startsWith("2026-06-01"));
const actionsSrc = readFileSync("src/lib/actions.ts", "utf8");
const rhSrc = readFileSync("src/app/dispatch/hr/page.tsx", "utf8");
check("La fiche chauffeur n'invente plus 25 jours", !/25 - vacationDays/.test(actionsSrc));
check("La fiche et la page RH chargent les mêmes congés",
  actionsSrc.includes("...leaveEventsFilter(leaveSettings)") && rhSrc.includes("...leaveEventsFilter(hrSettings)"));

check("Arrondi demi-journée : 8,62 → 8,5", roundHalfDay(8.62) === 8.5);
check("Arrondi demi-journée : 0,02 → 0", roundHalfDay(0.02) === 0);

// ---------------------------------------------------------------------------
// La retenue se calcule sur le BRUT, jamais sur le net.
// Corrige le 21/12/2026 : la page RH passait monthly_net_salary a un calcul
// qui annonce du brut. Sur un salaire de 2 600 € brut / 2 000 € net, chaque
// journee d'absence etait sous-retenue d'environ 23 %, sans que rien ne le
// signale — ni a l'employeur, ni au salarie.
// ---------------------------------------------------------------------------
{
  const BRUT = 2600;
  const NET = 2000;
  const reglages = { ...s, deductionMethod: "trentiemes" as const };

  const surBrut = computeAbsenceDeduction({ monthlyGrossSalary: BRUT, absenceDays: 3, settings: reglages, isSalarie: true });
  const surNet = computeAbsenceDeduction({ monthlyGrossSalary: NET, absenceDays: 3, settings: reglages, isSalarie: true });

  check("la retenue sur le brut vaut 3/30 du brut",
    Math.abs(surBrut.amount - (BRUT / 30) * 3) < 0.01, String(surBrut.amount));
  check("calculer sur le net donnerait un montant plus faible",
    surNet.amount < surBrut.amount);
  check("l'ecart depasse 20 % sur ce cas",
    (surBrut.amount - surNet.amount) / surBrut.amount > 0.2,
    String((surBrut.amount - surNet.amount) / surBrut.amount));
  // toLocaleString("fr-FR") separe les milliers par une espace insecable fine :
  // une comparaison naive sur « 2 600 » echoue sans que rien ne soit faux.
  const sansEspaces = (t: string) => t.replace(/\s/g, "");
  check("la formule affichee cite le montant utilise",
    sansEspaces(surBrut.formula).includes("2600"), surBrut.formula);

  // Sans brut renseigne, aucun montant n'est propose : mieux vaut rien
  // qu'un chiffre injustifiable sur un bulletin de paie.
  const sansBrut = computeAbsenceDeduction({ monthlyGrossSalary: null, absenceDays: 3, settings: reglages, isSalarie: true });
  check("sans salaire brut, aucune retenue n'est proposee", sansBrut.amount === 0);
  check("et la raison parle bien du brut",
    (sansBrut.blockedReason || "").includes("BRUT"), String(sansBrut.blockedReason));
}

console.log("");
if (failures.length) {
  console.error(`❌ ${failures.length} TEST(S) EN ECHEC :`);
  failures.forEach((f) => console.error("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
