/**
 * Envoie le message de bienvenue, tel qu'il part en production.
 *
 * POURQUOI CE SCRIPT. Je ne peux pas creer de compte sur www.pgm.supply : cela
 * suppose de choisir un mot de passe a votre place, ce que je ne fais pas. Ce
 * script contourne le probleme autrement : il reprend le modele exact de
 * lib/emails.ts et l'envoie depuis votre domaine verifie, avec votre propre
 * cle. Vous voyez le message reel, dans votre boite.
 *
 * CE QU'IL PROUVE : le modele, l'expediteur, la delivrabilite.
 * CE QU'IL NE PROUVE PAS : que l'inscription declenche bien l'envoi. Ca, seule
 * une vraie inscription sur le site le montrera — mais le correctif est
 * desormais en production et verrouille par un test.
 *
 * LA CLE N'EST NI AFFICHEE NI ECRITE NULLE PART. Elle est lue depuis votre
 * .env.local, utilisee, et oubliee.
 *
 * Usage :
 *   node essai-mail-bienvenue.cjs
 *   node essai-mail-bienvenue.cjs une.autre@adresse.fr
 */
const fs = require("fs");
const path = require("path");

const TRIAL_DURATION_DAYS = 5;
const APP_URL = "https://www.pgm.supply";
const FROM = "PGM <bienvenue@notifications.pgm.supply>";
const DESTINATAIRE = process.argv[2] || "ngba.advice@gmail.com";

/** Lit une variable dans .env.local puis .env, sans jamais l'afficher. */
function lireVariable(nom) {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(process.cwd(), f);
    if (!fs.existsSync(p)) continue;
    for (const ligne of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = ligne.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && m[1] === nom) {
        return m[2].replace(/^["']|["']$/g, "").trim();
      }
    }
  }
  return null;
}

const corps = (prenom, societe) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
     <h2 style="color: #0A2540;">Bienvenue sur PGM (Pilotage Gestion Maîtrise)</h2>
     <p>Bonjour ${prenom},</p>
     <p>Nous sommes ravis d'accueillir <strong>${societe}</strong> sur notre plateforme.</p>
     <p>Votre période d'essai de ${TRIAL_DURATION_DAYS} jours vient de commencer. Vous avez maintenant accès à l'ensemble de nos fonctionnalités d'exploitation, de suivi RH et de pilotage financier.</p>
     <div style="margin: 30px 0;">
       <a href="${APP_URL}/login" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Accéder à mon espace</a>
     </div>
     <p>Si vous avez la moindre question, n'hésitez pas à répondre directement à cet e-mail.</p>
     <p>À très vite sur PGM !</p>
  </div>
`;

(async () => {
  console.log("");
  console.log("=================================================================");
  console.log("  ESSAI DU MESSAGE DE BIENVENUE");
  console.log("=================================================================");
  console.log("");

  const cle = lireVariable("RESEND_API_KEY");
  if (!cle) {
    console.log("  RESEND_API_KEY introuvable dans .env.local ni dans .env.");
    console.log("  Rien n'a ete envoye.");
    console.log("");
    process.exitCode = 1;
    return;
  }
  console.log(`  Cle Resend : trouvee (${cle.length} caracteres, non affichee).`);
  console.log(`  Expediteur : ${FROM}`);
  console.log(`  Destinataire : ${DESTINATAIRE}`);
  console.log("");
  console.log("  Envoi en cours...");

  const reponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cle}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM,
      to: DESTINATAIRE,
      subject: "Bienvenue sur PGM, Sami !",
      html: corps("Sami", "NGBA"),
    }),
  });

  const texte = await reponse.text();
  console.log("");
  if (reponse.ok) {
    let id = "";
    try { id = JSON.parse(texte).id || ""; } catch { /* reponse non JSON */ }
    console.log("  ENVOYE.");
    if (id) console.log(`  Identifiant Resend : ${id}`);
    console.log("");
    console.log("  Verifiez votre boite, et le journal sur resend.com/emails.");
    console.log("  Regardez aussi les indesirables : un domaine verifie depuis");
    console.log("  deux jours n'a pas encore de reputation d'envoi.");
  } else {
    console.log(`  REFUSE PAR RESEND (HTTP ${reponse.status}).`);
    console.log(`  Reponse : ${texte.slice(0, 400)}`);
    console.log("");
    console.log("  Si le message parle du domaine, c'est que l'expediteur");
    console.log("  ci-dessus ne correspond pas a un domaine verifie.");
    process.exitCode = 1;
  }
  console.log("");
  console.log("=================================================================");
  console.log("");
})().catch((e) => {
  console.error("Echec :", e && e.message ? e.message : e);
  process.exit(1);
});
