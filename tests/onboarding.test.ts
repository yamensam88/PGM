/**
 * L'entree d'un nouveau client.
 *
 * Pourquoi ce test existe : la page d'inscription annoncait 8 caracteres
 * minimum alors que le serveur en exige 12. Le premier ecran du produit
 * promettait donc quelque chose que le second refusait, et le client
 * decouvrait la regle en echouant. Rien, dans la compilation ni dans les
 * types, ne reliait ces deux nombres.
 *
 * Lancer : npx tsx tests/onboarding.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { PASSWORD_MIN_LENGTH, checkPasswordRules } from "../src/lib/password-rules";

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`✅ ${label}`); }
  else { failures.push(label + (detail ? " — " + detail : "")); console.log(`❌ ${label}${detail ? " — " + detail : ""}`); }
}

const register = read("src/app/register/page.tsx");
const login = read("src/app/login/page.tsx");
const actions = read("src/lib/actions.ts");

// --- La regle annoncee est la regle appliquee ------------------------------
check("la page d'inscription ne code plus une longueur en dur",
  !/minLength=\{\s*\d+\s*\}/.test(register), "une valeur numerique subsiste");
check("elle utilise la constante partagee",
  register.includes("minLength={PASSWORD_MIN_LENGTH}"));
check("elle verifie les regles pendant la saisie",
  register.includes("checkPasswordRules"));
check("elle previent que les mots de passe compromis sont refuses",
  /fuite de donn/.test(register));
check("la constante vaut bien 12", PASSWORD_MIN_LENGTH === 12, String(PASSWORD_MIN_LENGTH));

// Les regles elles-memes, sur le cas d'un nouvel inscrit.
{
  const ctx = { email: "jean@transports-dupont.fr", firstName: "Jean", lastName: "Dupont", companyName: "Transports Dupont" };
  check("un mot de passe de 8 caracteres est refuse", checkPasswordRules("Abcd123!", ctx).ok === false);
  check("un mot de passe contenant le nom de la societe est refuse",
    checkPasswordRules("TransportsDupont2026", ctx).ok === false);
  check("un mot de passe contenant le prenom est refuse",
    checkPasswordRules("JeanJeanJean1234", ctx).ok === false);
  const bon = checkPasswordRules("fougere-tramway-91-silo", ctx);
  check("une phrase de passe longue et sans rapport est acceptee", bon.ok === true, bon.ok ? "" : bon.error);
}

// --- Acceptation des CGV ---------------------------------------------------
check("la case d'acceptation existe", /name="acceptCgv"/.test(register));
check("elle est obligatoire", /required name="acceptCgv"/.test(register));
check("les CGV sont consultables avant de cocher", register.includes('href="/cgv"'));
check("la politique de confidentialite aussi", register.includes('href="/confidentialite"'));
check("le serveur refuse une inscription sans acceptation",
  actions.includes('formData.get("acceptCgv") !== "on"'));
check("l'acceptation est horodatee", actions.includes("cgv_accepted_at"));
check("et versionnee", actions.includes("cgv_version"));

// --- Ce que le client voit juste apres -------------------------------------
check("l'inscription renvoie vers la connexion avec un accuse de reception",
  actions.includes("registerOrganization") && register.includes('/login?registered=true'));
check("la page de connexion affiche cet accuse",
  login.includes('searchParams.get("registered")'));

// --- La duree d'essai est annoncee -----------------------------------------
check("la duree d'essai vient de la constante, pas d'un texte fige",
  register.includes("TRIAL_DURATION_DAYS} jours"));

// --- L'echec du message de bienvenue laisse une trace ----------------------
{
  const bloc = actions.slice(actions.indexOf("sendWelcomeEmail("), actions.indexOf("sendWelcomeEmail(") + 600);
  check("un echec d'envoi est journalise, pas avale", bloc.includes("logAppError"));
  check("et il ne part plus dans la console seule", !/console\.error\("Could not send welcome/.test(actions));
}

// --- Ce que la page promet doit etre vrai ---------------------------------
// Les donnees sont cloisonnees par organisation dans une base commune, pas dans
// une infrastructure dediee ; et depuis le passage a l'offre au vehicule, un
// depart de salarie ne change plus la facture. Promettre le contraire a un
// prospect, c'est contredire les CGV qu'on lui fait accepter deux champs plus bas.
{
  check("la page ne promet pas d'infrastructure dediee",
    !/cluster étanche|isolement militaire/i.test(register));
  check("elle ne facture plus au salarie",
    !/salari\u00e9 d\u00e9missionne/i.test(register));
  check("elle annonce le bareme reellement applique",
    register.includes("29 €") && register.includes("22 €") && register.includes("16 €"));
}

// --- L'envoi des e-mails ---------------------------------------------------
// Constate le 22/12/2026 : RESEND_API_KEY etait bien pose, mais emails.ts
// codait son expediteur en dur sur onboarding@resend.dev, l'adresse de bac a
// sable de Resend, qui n'accepte d'ecrire qu'au proprietaire du compte. Tous
// les messages aux clients partaient donc dans le vide, et l'echec finissait
// dans un console.error que personne ne lit.
{
  const emails = read("src/lib/emails.ts");
  check("l'expediteur vient de la configuration", emails.includes("process.env.RESEND_FROM"));
  check("aucun expediteur n'est code en dur",
    !/const fromEmail = "[^"]*@/.test(emails), "une adresse figee subsiste");
  check("le repli dit explicitement que c'est un bac a sable",
    /bac a sable|bac \u00e0 sable/i.test(emails));
  check("un echec nomme ce qui n'est pas parti", emails.includes("signaler("));
  check("et rappelle RESEND_FROM quand il manque", emails.includes("EMAIL_SANDBOX"));
  check("un identifiant qui n'est pas une adresse n'est pas tente",
    emails.includes("estUneAdresse"));
  check("la duree d'essai n'est plus figee dans le texte",
    !/essai de 7 jours/.test(emails) && emails.includes("TRIAL_DURATION_DAYS"));
  check("plus aucune trace de l'ancien nom de projet",
    !/TransportOS/.test(emails));
}

// --- Le domaine officiel ---------------------------------------------------
// pgm.supply achete le 22/12/2026. Le repli code en dur pointait encore sur
// pgm-ruddy.vercel.app : un plan de site, une balise og: ou une redirection
// Stripe qui annoncent une adresse qui n'est plus la votre.
{
  for (const f of ["src/app/layout.tsx", "src/app/robots.ts", "src/app/sitemap.ts", "src/lib/stripe.ts"]) {
    const src = read(f);
    check(`${f} n'annonce plus l'ancienne adresse Vercel`, !src.includes("pgm-ruddy"));
    check(`${f} se replie sur le domaine officiel`, src.includes("https://pgm.supply"));
  }
  // La variable reste prioritaire : un domaine se change sans redeploiement.
  const sm = read("src/app/sitemap.ts");
  check("la variable d'environnement passe avant le repli",
    sm.indexOf("NEXT_PUBLIC_APP_URL") < sm.indexOf("https://pgm.supply"));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
