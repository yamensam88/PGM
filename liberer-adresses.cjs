/**
 * Libere des adresses e-mail nommees, pour pouvoir les reutiliser a l'inscription.
 *
 * ── Le besoin ───────────────────────────────────────────────────────────────
 *
 * Chaque tentative d'inscription consomme une adresse : PGM refuse ensuite
 * << Cet email est deja utilise >>. Apres quelques essais, il n'y a plus
 * d'adresse disponible pour tester.
 *
 * ── Ce que fait ce script, et ce qu'il ne fait PAS ──────────────────────────
 *
 * Il NE SUPPRIME RIEN. Il renomme l'adresse en y inserant un suffixe :
 *
 *     essai@exemple.fr  ->  essai+libere-20261224@exemple.fr
 *
 * L'adresse d'origine redevient libre a l'inscription, et le compte existe
 * toujours — lisible, retrouvable, et annulable d'une commande. Le compte est
 * marque comme supprime (deleted_at), ce qui interdit la connexion sans effacer
 * une seule ligne.
 *
 * Un fichier d'annulation est ecrit AVANT toute modification. Sans lui,
 * l'operation serait irreversible.
 *
 * ── LE GARDE-FOU QUI COMPTE ─────────────────────────────────────────────────
 *
 * Le script REFUSE de liberer une adresse qui est le dernier acces Direction
 * d'une organisation portant des tournees terminees. Autrement dit : il ne peut
 * pas vous enfermer dehors de votre propre exploitation. Dans ce cas il affiche
 * ce a quoi l'adresse est rattachee et ne touche a rien.
 *
 * ── Usage ───────────────────────────────────────────────────────────────────
 *
 *   node liberer-adresses.cjs                          apercu des deux adresses
 *   node liberer-adresses.cjs --appliquer              libere
 *   node liberer-adresses.cjs --annuler                remet tout en place
 *   node liberer-adresses.cjs autre@adresse.fr         vise une autre adresse
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

const DRAPEAUX = new Set(["--appliquer", "--annuler"]);
const APPLIQUER = process.argv.includes("--appliquer");
const ANNULER = process.argv.includes("--annuler");

/** Adresses visees. Celles demandees le 24/12/2026, sauf indication contraire. */
const DEMANDEES = process.argv.slice(2).filter((a) => !DRAPEAUX.has(a));
const ADRESSES = DEMANDEES.length
  ? DEMANDEES
  : ["radhouani_sami@live.fr", "sami.radhouani.88@gmail.com"];

const FICHIER_ANNULATION = "liberation-adresses-annulation.json";
const L = [];
const dire = (s) => { L.push(s); console.log(s); };
const jour = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "—");

(async () => {
  dire("");
  dire("=================================================================");
  dire(ANNULER ? "  RETOUR EN ARRIERE" : APPLIQUER ? "  LIBERATION DES ADRESSES" : "  APERCU — AUCUNE ECRITURE");
  dire("=================================================================");
  dire("");

  // --------------------------------------------------------------- ANNULER
  if (ANNULER) {
    if (!fs.existsSync(FICHIER_ANNULATION)) {
      dire(`  Fichier ${FICHIER_ANNULATION} introuvable : rien a annuler.`);
      dire("");
      await p.$disconnect();
      return;
    }
    const sauvegarde = JSON.parse(fs.readFileSync(FICHIER_ANNULATION, "utf8"));
    for (const u of sauvegarde.utilisateurs) {
      await p.user.update({
        where: { id: u.id },
        data: { email: u.email_origine, deleted_at: u.deleted_at_origine },
      });
      dire(`  ${u.email_libere}  ->  ${u.email_origine}`);
    }
    for (const o of sauvegarde.organisations || []) {
      await p.organization.update({ where: { id: o.id }, data: { deleted_at: o.deleted_at_origine } });
    }
    dire("");
    dire(`  ${sauvegarde.utilisateurs.length} adresse(s) remise(s) en place.`);
    dire("");
    fs.writeFileSync("liberation-adresses.txt", L.join("\n"), "utf8");
    await p.$disconnect();
    return;
  }

  // ------------------------------------------------------------- INVENTAIRE
  dire(`  Adresses visees : ${ADRESSES.length}`);
  ADRESSES.forEach((a) => dire(`    ${a}`));
  dire("");
  dire("-----------------------------------------------------------------");
  dire("");

  const plan = [];
  const orgsTouchees = new Map();

  for (const adresse of ADRESSES) {
    const u = await p.user.findUnique({
      where: { email: adresse },
      select: {
        id: true, email: true, role: true, first_name: true, last_name: true,
        deleted_at: true, created_at: true, organization_id: true,
        organization: { select: { id: true, name: true, created_at: true, deleted_at: true, subscription_status: true } },
      },
    });

    if (!u) {
      dire(`  ${adresse}`);
      dire(`      Aucun compte ne porte cette adresse : elle est DEJA LIBRE.`);
      dire("");
      continue;
    }

    const org = u.organization;
    const nbTerminees = org
      ? await p.dailyRun.count({ where: { organization_id: org.id, status: "completed" } })
      : 0;
    const autresAcces = org
      ? await p.user.count({
          where: {
            organization_id: org.id,
            id: { not: u.id },
            deleted_at: null,
            role: { in: ["owner", "admin"] },
          },
        })
      : 0;

    dire(`  ${adresse}`);
    dire(`      Compte  : ${[u.first_name, u.last_name].filter(Boolean).join(" ") || "(sans nom)"}  [${u.role}]  cree le ${jour(u.created_at)}`);
    dire(`      Societe : ${org?.name || "(aucune)"}  ·  creee le ${jour(org?.created_at)}  ·  statut ${org?.subscription_status || "—"}`);
    dire(`      Tournees terminees de cette societe : ${nbTerminees}`);
    dire(`      Autres acces Direction dans la societe : ${autresAcces}`);

    // LE garde-fou : ne jamais fermer la derniere porte d'une exploitation reelle.
    const dernierAcces = ["owner", "admin"].includes(u.role) && autresAcces === 0;
    if (nbTerminees > 0 && dernierAcces) {
      dire("");
      dire("      REFUS — cette adresse est le dernier acces Direction d'une");
      dire(`      societe qui porte ${nbTerminees} tournee(s) terminee(s).`);
      dire("      La liberer vous enfermerait dehors de votre exploitation.");
      dire("      Rien ne sera fait sur cette adresse.");
      dire("");
      continue;
    }

    const [avant, apres] = u.email.split("@");
    const suffixe = `libere-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`;
    const nouvelle = `${avant}+${suffixe}@${apres}`;
    dire(`      -> deviendra ${nouvelle}`);
    dire("");

    plan.push({
      id: u.id,
      email_origine: u.email,
      email_libere: nouvelle,
      deleted_at_origine: u.deleted_at,
    });
    // On ne marque l'organisation supprimee que si elle n'a produit aucune
    // tournee : une societe qui a travaille garde son dossier intact.
    if (org && nbTerminees === 0 && !orgsTouchees.has(org.id)) {
      orgsTouchees.set(org.id, { id: org.id, nom: org.name, deleted_at_origine: org.deleted_at });
    }
  }

  dire("-----------------------------------------------------------------");
  dire("");

  if (plan.length === 0) {
    dire("  Aucune adresse a liberer.");
    dire("");
    dire("=================================================================");
    dire("");
    fs.writeFileSync("liberation-adresses.txt", L.join("\n"), "utf8");
    await p.$disconnect();
    return;
  }

  if (!APPLIQUER) {
    dire(`  ${plan.length} adresse(s) seraient liberee(s).`);
    dire(`  ${orgsTouchees.size} societe(s) seraient marquee(s) supprimee(s).`);
    dire("");
    dire("  APERCU UNIQUEMENT — rien n'a ete modifie.");
    dire("  Pour appliquer : node liberer-adresses.cjs --appliquer");
    dire("");
    dire("=================================================================");
    dire("");
    fs.writeFileSync("liberation-adresses.txt", L.join("\n"), "utf8");
    await p.$disconnect();
    return;
  }

  // ------------------------------------------------------------- APPLIQUER
  fs.writeFileSync(FICHIER_ANNULATION, JSON.stringify({
    date: new Date().toISOString(),
    utilisateurs: plan,
    organisations: [...orgsTouchees.values()],
  }, null, 2), "utf8");
  dire(`  Fichier d'annulation ecrit : ${FICHIER_ANNULATION}`);
  dire("");

  const maintenant = new Date();
  for (const u of plan) {
    await p.user.update({ where: { id: u.id }, data: { email: u.email_libere, deleted_at: maintenant } });
    dire(`  ${u.email_origine}  ->  ${u.email_libere}`);
  }
  for (const o of orgsTouchees.values()) {
    await p.organization.update({ where: { id: o.id }, data: { deleted_at: maintenant } });
  }

  // Controle : les adresses d'origine sont-elles reellement libres ?
  let encorePrises = 0;
  for (const u of plan) {
    const existe = await p.user.findUnique({ where: { email: u.email_origine }, select: { id: true } });
    if (existe) { encorePrises++; dire(`  ATTENTION : ${u.email_origine} est encore prise.`); }
  }

  dire("");
  dire(`  ${plan.length} adresse(s) liberee(s), ${orgsTouchees.size} societe(s) marquee(s) supprimee(s).`);
  dire(`  Controle : ${encorePrises} adresse(s) encore prise(s) — attendu : 0.`);
  dire("");
  dire("  Aucune ligne n'a ete effacee. Pour tout remettre en place :");
  dire("      node liberer-adresses.cjs --annuler");
  dire("");
  dire("=================================================================");
  dire("");
  fs.writeFileSync("liberation-adresses.txt", L.join("\n"), "utf8");
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
