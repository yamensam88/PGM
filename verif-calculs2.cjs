/** Qui peut recuperer son mot de passe ? Lecture seule. */
const { PrismaClient } = require("@prisma/client");
const fs = require("fs");
const prisma = new PrismaClient();
const L = []; const say = (s) => { L.push(s); console.log(s); };
(async () => {
  const users = await prisma.$queryRawUnsafe(
    `SELECT u.email, u.first_name, u.last_name, u.role, o.name AS org
       FROM users u JOIN organizations o ON o.id = u.organization_id
      ORDER BY o.name, u.email`);
  const estAdresse = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || "").trim());
  const ok = users.filter((u) => estAdresse(u.email));
  const ko = users.filter((u) => !estAdresse(u.email));
  say("QUI PEUT RECUPERER SON MOT DE PASSE ?");
  say("================================================================");
  say(`\nComptes au total : ${users.length}`);
  say(`  Avec une vraie adresse e-mail : ${ok.length}`);
  say(`  SANS adresse exploitable      : ${ko.length}  <-- ne peuvent rien recuperer`);
  say("\n--- Les comptes sans adresse ---");
  ko.forEach((u) => say(`   ${String(u.email).padEnd(26)} ${String(u.role).padEnd(12)} ${u.org}`));
  say("\n--- Les comptes avec adresse ---");
  ok.forEach((u) => say(`   ${String(u.email).padEnd(34)} ${String(u.role).padEnd(12)} ${u.org}`));
})().catch((e) => say("ERREUR : " + e.message))
  .finally(async () => { await prisma.$disconnect(); fs.writeFileSync("verif-calculs2.txt", L.join("\r\n"), "utf8"); });
