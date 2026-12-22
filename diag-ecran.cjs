/**
 * LECTURE SEULE. Quel ecran a saisi chaque tournee portant des relais ?
 *
 * ── L'empreinte ─────────────────────────────────────────────────────────────
 *
 * Les trois ecrans n'ecrivent pas les memes colonnes :
 *
 *   finishRun / updateRun  ecrivent packages_advised, packages_advised_direct
 *                          et packages_advised_relay.
 *   createRun              ne les ecrit JAMAIS : elles restent NULL.
 *
 * Une tournee terminee, portant des relais, dont packages_advised_direct est
 * NULL n'a donc pu etre ecrite que par le formulaire de creation. C'est une
 * empreinte structurelle, pas une statistique.
 *
 * ── Ce qu'on en tire ────────────────────────────────────────────────────────
 *
 * Sur ces tournees-la, et sur elles seules, l'identite tranche la convention de
 * la case << Livres >> :
 *
 *   A. << Livres >> = colis DIRECTS. L'ancien code en retirait les relais, donc
 *      directs stockes = directs - relais, et il manque exactement RELAIS colis
 *      pour boucler : charges - (directs + retours) = relais.
 *      -> l'ancien code SOUS-FACTURAIT. Ma correction est juste.
 *
 *   B. << Livres >> = TOTAL livre, relais compris. L'ancien code retombait alors
 *      sur les directs, et l'identite boucle : charges - (directs + retours) = 0.
 *      -> l'ancien code etait JUSTE. Ma correction surfacturerait.
 *
 * Attention : dans ce formulaire, la case intitulee << Avises >> est enregistree
 * dans packages_returned (renommage du 89014a9, le champ n'a pas suivi). Les
 * deux sont donc additionnes ci-dessous.
 *
 * Aucune ecriture. Aucune modification.
 */
const fs = require("fs");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
const L = [];
const say = (s) => { L.push(s); console.log(s); };
const eur = (x) => Number(x).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " EUR";

(async () => {
  const org = await p.organization.findFirst({ where: { name: { contains: "PGM" } } });
  if (!org) { say("Organisation PGM introuvable."); await p.$disconnect(); return; }

  const rows = await p.$queryRawUnsafe(`
    SELECT r.id,
           r.date,
           COALESCE(r.packages_loaded,0)    AS charges,
           COALESCE(r.packages_delivered,0) AS directs,
           COALESCE(r.packages_advised,0)   AS avises,
           COALESCE(r.packages_returned,0)  AS retours,
           COALESCE(r.packages_relay,0)     AS relais,
           COALESCE(r.revenue_calculated,0) AS ca,
           COALESCE(rc.unit_price_package,0) AS px_colis,
           (r.packages_advised_direct IS NULL AND r.packages_advised_relay IS NULL) AS jamais_cloturee
      FROM daily_runs r
      LEFT JOIN rate_cards rc
        ON rc.id = COALESCE(
             r.rate_card_id,
             (SELECT rc2.id FROM rate_cards rc2
               WHERE rc2.client_id = r.client_id
                 AND rc2.organization_id = r.organization_id
               ORDER BY rc2.created_at ASC LIMIT 1)
           )
     WHERE r.organization_id = $1::uuid
       AND r.status = 'completed'
       AND COALESCE(r.packages_relay,0) > 0
       AND COALESCE(r.packages_loaded,0) > 0
     ORDER BY r.date ASC
  `, org.id);

  const creation = rows.filter((r) => r.jamais_cloturee === true);
  const cloture = rows.filter((r) => r.jamais_cloturee !== true);

  const classe = (r) => {
    const charges = Number(r.charges);
    const sortis = Number(r.directs) + Number(r.avises) + Number(r.retours);
    const relais = Number(r.relais);
    const ecart = charges - sortis;
    if (ecart === 0) return { verdict: "B", ecart };
    if (ecart === relais) return { verdict: "A", ecart };
    return { verdict: "?", ecart };
  };

  const a = creation.filter((r) => classe(r).verdict === "A");
  const b = creation.filter((r) => classe(r).verdict === "B");
  const q = creation.filter((r) => classe(r).verdict === "?");

  say("");
  say("=================================================================");
  say("  QUELLE CONVENTION POUR LA CASE << LIVRES >> ?");
  say("=================================================================");
  say("");
  say(`  Tournees terminees avec relais et chargement : ${rows.length}`);
  say("");
  say(`  Passees par une cloture (dispatch / app)     : ${cloture.length}`);
  say(`  Ecrites par le FORMULAIRE DE CREATION seul   : ${creation.length}`);
  say("");

  if (creation.length === 0) {
    say("  -----------------------------------------------------------");
    say("");
    say("  AUCUNE tournee avec relais n'est passee par le formulaire de");
    say("  creation. Il n'a jamais servi a facturer un relais.");
    say("");
    say("  Consequence : l'ecart etait DORMANT, aucune facture passee");
    say("  n'est en cause, et les donnees ne peuvent pas dire quelle");
    say("  convention aurait ete la bonne. Seule la personne qui remplit");
    say("  ce formulaire peut trancher.");
    say("");
  } else {
    say("  Parmi ces tournees de creation :");
    say("");
    say(`    convention A (<< Livres >> = directs)  : ${a.length}`);
    say(`    convention B (<< Livres >> = total)    : ${b.length}`);
    say(`    ni l'une ni l'autre                    : ${q.length}`);
    say("");

    const montre = (titre, liste) => {
      if (liste.length === 0) return;
      say(`  --- ${titre} ---`);
      say("");
      for (const r of liste.slice(0, 8)) {
        const c = classe(r);
        say(`    ${new Date(r.date).toISOString().slice(0, 10)}  charges ${r.charges} · directs ${r.directs} · avises ${r.avises} · retours ${r.retours} · relais ${r.relais}  (ecart ${c.ecart})`);
      }
      if (liste.length > 8) say(`    ... et ${liste.length - 8} autre(s)`);
      say("");
    };

    montre("Convention A : il manque exactement les relais", a);
    montre("Convention B : l'identite boucle deja", b);
    montre("Ni l'une ni l'autre", q);

    if (a.length > b.length) {
      const manque = a.reduce((s, r) => s + Number(classe(r).ecart) * Number(r.px_colis), 0);
      say("  >>> CONVENTION A. L'ancien code sous-facturait.");
      say(`  >>> Sous-facturation cumulee : ${eur(manque)} sur ${a.length} tournee(s).`);
    } else if (b.length > a.length) {
      say("  >>> CONVENTION B. L'ancien code etait JUSTE.");
      say("  >>> La correction du jour doit etre ANNULEE.");
    } else {
      say("  >>> Indecis. Ne rien changer au calcul.");
    }
    say("");
  }

  say("=================================================================");
  say("");
  say("  LECTURE SEULE — rien n'a ete modifie.");
  say("");

  fs.writeFileSync("diag-ecran.txt", L.join("\n"), "utf8");
  say("  Rapport ecrit dans : diag-ecran.txt");
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
