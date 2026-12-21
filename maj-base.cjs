/**
 * maj-base.cjs — Mise a jour de la base, en DEUX TEMPS.
 *
 *   node maj-base.cjs              -> LECTURE SEULE : montre exactement ce qui changerait.
 *   node maj-base.cjs --appliquer  -> execute les modifications.
 *
 * Trois chantiers :
 *   A. Coherence du statut des travailleurs (CDI + Independant sur la meme fiche).
 *   B. Nettoyage des espaces de demonstration + numero de TVA reel.
 *   C. Index du compteur de tentatives de connexion.
 *
 * La migration Prisma n'est pas utilisable ici : la table _prisma_migrations
 * n'existe pas (le schema a ete pousse avec `db push`, jamais avec `migrate`).
 * Le SQL de prisma/migrations/20260916120000_coherence_statut_travailleur est
 * donc rejoue directement, a l'identique.
 */
const fs = require("fs");

const APPLY = process.argv.includes("--appliquer");
/**
 * La suppression definitive d'espaces exige son propre drapeau. Sans lui,
 * --appliquer corrige les statuts et la TVA, et ne supprime rien. Une
 * suppression sans corbeille ne doit pas pouvoir partir en meme temps qu'une
 * correction de routine.
 */
const DROP_ORGS = process.argv.includes("--supprimer-espaces");
const out = [];
const say = (s = "") => { out.push(s); console.log(s); };

// Espaces de demonstration a supprimer. Identifies par leur prefixe d'id, pas par
// leur nom : un nom peut changer, un identifiant non.
const DEMO_ORG_PREFIXES = ["99cad4f7", "8a5fe2a2", "9a897c27", "57597c3a", "d8ffb144"];

// Identite reelle de l'editeur (cf. src/lib/legal.ts, verifiee au registre).
const REAL_TAX_ID = "FR93912471752";

(async () => {
  let prisma;
  try {
    const { PrismaClient } = require("@prisma/client");
    prisma = new PrismaClient();
  } catch (e) { say("Prisma indisponible : " + e.message); return; }

  const q = (sql, ...p) => prisma.$queryRawUnsafe(sql, ...p);
  const x = (sql, ...p) => prisma.$executeRawUnsafe(sql, ...p);
  const n = (v) => Number(v ?? 0);

  say(APPLY ? "MODE APPLICATION — la base va etre modifiee" : "MODE LECTURE — rien ne sera modifie");
  say("=".repeat(64));

  // ---------------------------------------------------------------- A. statuts
  say("\nA. COHERENCE DU STATUT DES TRAVAILLEURS");
  try {
    const a1 = await q(`SELECT id, first_name, last_name, worker_type, employment_type,
                               COALESCE(paid_leave_balance,0)::float AS conges
                        FROM drivers
                        WHERE worker_type = 'independant'
                          AND (employment_type IS NULL
                               OR employment_type NOT IN ('Sous-traitance','Prestation ponctuelle'))`);
    say(`   A1. Independants portant un contrat de travail : ${a1.length}`);
    a1.forEach((d) => say(`       ${d.first_name} ${d.last_name} : « ${d.employment_type} » -> « Sous-traitance »`));

    const a2 = await q(`SELECT COUNT(*)::int AS c FROM drivers
                        WHERE (worker_type IS NULL OR worker_type = 'salarie')
                          AND (employment_type IS NULL
                               OR employment_type NOT IN ('CDI','CDD','Interim','Apprentissage'))`);
    say(`   A2. Salaries portant un contrat de prestation : ${n(a2[0].c)} -> « CDI »`);

    const a3 = await q(`SELECT COUNT(*)::int AS c FROM drivers WHERE worker_type IS NULL OR worker_type = ''`);
    say(`   A3. Fiches sans statut : ${n(a3[0].c)} -> « salarie »`);

    const a4 = await q(`SELECT first_name, last_name, COALESCE(paid_leave_balance,0)::float AS conges
                        FROM drivers
                        WHERE worker_type = 'independant' AND COALESCE(paid_leave_balance,0) <> 0`);
    say(`   A4. Soldes de conges d'independants a remettre a zero : ${a4.length}`);
    a4.forEach((d) => say(`       ${d.first_name} ${d.last_name} : ${d.conges} j -> 0`));

    if (APPLY) {
      await prisma.$transaction([
        prisma.$executeRawUnsafe(`UPDATE drivers SET employment_type = 'Sous-traitance', updated_at = NOW()
          WHERE worker_type = 'independant'
            AND (employment_type IS NULL OR employment_type NOT IN ('Sous-traitance','Prestation ponctuelle'))`),
        prisma.$executeRawUnsafe(`UPDATE drivers SET employment_type = 'CDI', updated_at = NOW()
          WHERE (worker_type IS NULL OR worker_type = 'salarie')
            AND (employment_type IS NULL OR employment_type NOT IN ('CDI','CDD','Interim','Apprentissage'))`),
        prisma.$executeRawUnsafe(`UPDATE drivers SET worker_type = 'salarie', updated_at = NOW()
          WHERE worker_type IS NULL OR worker_type = ''`),
        prisma.$executeRawUnsafe(`UPDATE drivers SET paid_leave_balance = 0, updated_at = NOW()
          WHERE worker_type = 'independant' AND COALESCE(paid_leave_balance,0) <> 0`),
      ]);
      say("   -> applique.");
      const ctrl = await q(`SELECT COUNT(*)::int AS c FROM drivers
        WHERE (worker_type = 'independant' AND employment_type IN ('CDI','CDD','Interim','Apprentissage'))
           OR (worker_type = 'salarie' AND employment_type IN ('Sous-traitance','Prestation ponctuelle'))`);
      say(`   -> controle apres execution (doit valoir 0) : ${n(ctrl[0].c)}`);
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  // ------------------------------------------------------- B. donnees de demo
  say("\nB. ESPACES DE DEMONSTRATION ET NUMERO DE TVA");
  try {
    const cond = DEMO_ORG_PREFIXES.map((p) => `o.id::text LIKE '${p}%'`).join(" OR ");
    const orgs = await q(`SELECT o.id, o.name,
        (SELECT COUNT(*)::int FROM users u WHERE u.organization_id = o.id) AS comptes,
        (SELECT COUNT(*)::int FROM drivers d WHERE d.organization_id = o.id) AS chauffeurs,
        (SELECT COUNT(*)::int FROM vehicles v WHERE v.organization_id = o.id) AS vehicules,
        (SELECT COUNT(*)::int FROM daily_runs r WHERE r.organization_id = o.id) AS tournees
      FROM organizations o WHERE ${cond} ORDER BY o.name`);

    say(`   Espaces visés : ${orgs.length}`);
    let danger = 0;
    for (const o of orgs) {
      const vide = n(o.chauffeurs) === 0 && n(o.vehicules) === 0 && n(o.tournees) === 0;
      if (!vide) danger++;
      say(`     - « ${o.name} » : ${n(o.comptes)} compte(s), ${n(o.chauffeurs)} chauffeur(s), ` +
          `${n(o.vehicules)} vehicule(s), ${n(o.tournees)} tournee(s)` + (vide ? "  [VIDE]" : "  [CONTIENT DES DONNEES]"));
      const us = await q(`SELECT email, role FROM users WHERE organization_id = $1::uuid`, o.id);
      us.forEach((u) => say(`         compte supprime : ${u.email} (${u.role})`));
    }

    if (danger > 0) {
      say(`   !! ${danger} espace(s) contiennent des donnees : suppression REFUSEE pour ceux-la.`);
    }
    say("   La suppression est DEFINITIVE et sans corbeille — elle n'aura PAS lieu\n   sans le drapeau --supprimer-espaces.");

    const tva = await q(`SELECT id, name, tax_id FROM organizations WHERE tax_id IS NOT NULL AND tax_id <> ''`);
    tva.forEach((o) => {
      if (o.tax_id !== REAL_TAX_ID) say(`   TVA de « ${o.name} » : « ${o.tax_id} » -> « ${REAL_TAX_ID} »`);
    });

    if (APPLY && !DROP_ORGS) {
      say("   -> AUCUNE suppression (il faut le drapeau --supprimer-espaces).");
      const upd = await x(`UPDATE organizations SET tax_id = $1 WHERE tax_id IS NOT NULL AND tax_id <> '' AND tax_id <> $1`, REAL_TAX_ID);
      say(`   -> ${upd} numero(s) de TVA corrige(s).`);
    } else if (APPLY) {
      let supprimes = 0;
      for (const o of orgs) {
        const vide = n(o.chauffeurs) === 0 && n(o.vehicules) === 0 && n(o.tournees) === 0;
        if (!vide) { say(`   -> « ${o.name} » conserve (contient des donnees).`); continue; }
        await x(`DELETE FROM organizations WHERE id = $1::uuid`, o.id);
        supprimes++;
      }
      say(`   -> ${supprimes} espace(s) supprime(s).`);
      const upd = await x(`UPDATE organizations SET tax_id = $1 WHERE tax_id IS NOT NULL AND tax_id <> '' AND tax_id <> $1`, REAL_TAX_ID);
      say(`   -> ${upd} numero(s) de TVA corrige(s).`);
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  // ---------------------------------------------------------------- C. index
  say("\nC. INDEX DU COMPTEUR DE TENTATIVES DE CONNEXION");
  try {
    const idx = await q(`SELECT 1 FROM pg_indexes WHERE indexname = 'idx_session_logs_user_action_date'`);
    say(idx.length ? "   Deja present." : "   Absent -> sera cree.");
    if (APPLY && idx.length === 0) {
      await x(`CREATE INDEX IF NOT EXISTS idx_session_logs_user_action_date ON session_logs (user_id, action, created_at DESC)`);
      say("   -> cree.");
    }
  } catch (e) { say("   ERREUR : " + e.message); }

  say("\n" + "=".repeat(64));
  if (!APPLY) say("Rien n'a ete modifie. Pour appliquer : appliquer-base.bat");
  await prisma.$disconnect();
  fs.writeFileSync(APPLY ? "maj-base-applique.txt" : "maj-base-apercu.txt", out.join("\n"), "utf8");
})();
