/**
 * Les e-mails doivent etre ATTENDUS, et aucun bouton ne doit payer par surprise.
 *
 * ── La panne muette ─────────────────────────────────────────────────────────
 *
 * Le message de bienvenue n'est jamais parti, pendant des mois, et personne ne
 * pouvait le savoir : aucune erreur dans les journaux, aucune trace chez
 * Resend, rien. L'appel etait lance sans await, pour << ne pas bloquer la
 * creation du compte >>. Sur Vercel, l'instance qui sert une action serveur est
 * GELEE des que la reponse part : la promesse flottante n'avait jamais le temps
 * d'atteindre Resend.
 *
 * La preuve etait dans le code : tous les autres envois du projet etaient
 * attendus, et tous arrivaient. Celui-la etait le seul a ne pas l'etre, et le
 * seul a ne jamais partir.
 *
 * Ce test balaie le code et echoue si un envoi redevient flottant.
 *
 * ── Le bouton qui payait ────────────────────────────────────────────────────
 *
 * Les onglets << Mensuel >> / << Annuel >> de l'ecran Abonnement etaient des
 * formulaires appelant updateBillingInterval, qui ouvrait Stripe Checkout
 * IMMEDIATEMENT — et sans le nombre de vehicules choisi. Cliquer sur
 * << Annuel >> pour comparer les prix envoyait droit a la page de paiement,
 * pour un seul vehicule.
 */
import fs from "fs";
import path from "path";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}
const ROOT = process.cwd();
const lire = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

console.log("\n--- Aucun envoi d'e-mail en arriere-plan ---------------------------\n");
{
  const fichiers: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); }
      else if (/\.tsx?$/.test(e.name)) fichiers.push(p);
    }
  };
  walk(path.join(ROOT, "src"));

  // Un appel a une fonction send*Email / sendWeeklyDigest doit etre precede de
  // await (eventuellement a travers un `return`). Tout le reste est flottant.
  const APPEL = /\b(send[A-Z]\w*(?:Email|Digest|Confirmation)|sendWeeklyDigest)\s*\(/g;
  const flottants: string[] = [];
  for (const f of fichiers) {
    if (f.endsWith(path.join("lib", "emails.ts"))) continue; // les definitions
    const src = fs.readFileSync(f, "utf8");
    const lignes = src.split("\n");
    lignes.forEach((l, i) => {
      APPEL.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = APPEL.exec(l))) {
        const avant = l.slice(0, m.index);
        if (/\b(await|import|from|export)\b/.test(avant)) continue;
        if (/^\s*(\/\/|\*)/.test(l)) continue; // commentaire
        flottants.push(`${path.relative(ROOT, f)}:${i + 1}  ${l.trim().slice(0, 100)}`);
      }
    });
  }
  check("tout envoi d'e-mail est attendu", flottants.length === 0,
    flottants.length ? "\n     " + flottants.join("\n     ") : "");
}

console.log("\n--- Le message de bienvenue, en particulier ------------------------\n");
{
  const a = lire("src/lib/actions.ts");
  check("sendWelcomeEmail est attendu", a.includes("await sendWelcomeEmail("));
  check("il n'est plus lance en arriere-plan",
    !/\n\s*sendWelcomeEmail\(/.test(a));
  check("un echec d'e-mail ne fait jamais echouer l'inscription",
    a.slice(a.indexOf("await sendWelcomeEmail(") - 200, a.indexOf("await sendWelcomeEmail(") + 400).includes("catch"));
}

console.log("\n--- La confirmation d'abonnement ------------------------------------\n");
{
  const w = lire("src/app/api/stripe/webhook/route.ts");
  check("elle est attendue elle aussi", w.includes("await (async () =>"));
  check("elle n'est pas lancee en arriere-plan", !w.includes("void (async () =>"));
  check("un echec n'est jamais renvoye a Stripe",
    w.slice(w.indexOf("await (async () =>")).includes("catch"));
}

console.log("\n--- Aucun bouton ne declenche un paiement par surprise --------------\n");
{
  const p = lire("src/app/dispatch/settings/billing/page.tsx");
  // Le nom subsiste dans le commentaire qui explique le retrait : on verifie
  // qu'il n'est plus IMPORTE ni branche sur un formulaire.
  check("les onglets-formulaires de periodicite ont disparu",
    !p.includes("action={updateBillingInterval") && !/import \{[^}]*updateBillingInterval/.test(p));

  const a = lire("src/lib/actions.ts");
  check("l'action qui payait au clic n'existe plus",
    !/export async function updateBillingInterval/.test(a));

  const f = lire("src/components/billing/FleetSizeChooser.tsx");
  check("la periodicite est un simple etat d'affichage",
    f.includes("useState<\"monthly\" | \"annual\">"));
  check("un seul declencheur de paiement dans l'ecran",
    (f.match(/<CheckoutButton/g) || []).length === 1,
    String((f.match(/<CheckoutButton/g) || []).length));
  check("il transmet le nombre de vehicules choisi", f.includes("vehicles={vehicles}"));
  check("et la periodicite choisie", f.includes("interval={interval}"));
  check("le bouton annonce ce qu'il fait", f.includes("Vous serez redirigé vers le paiement"));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
