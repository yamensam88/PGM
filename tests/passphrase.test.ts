/**
 * La phrase de passe proposee a l'inscription.
 *
 * Elle existe parce que cinq inscriptions de suite ont echoue le 24/12/2026 :
 * deux fois sur << trop previsible >>, deux fois sur << apparait dans une fuite
 * de donnees connue >>. Les regles etaient justes ; ce qui manquait, c'etait
 * une issue.
 *
 * Ces tests verrouillent les proprietes dont depend cette issue. Si l'une
 * tombe, la page proposerait un mot de passe refuse par son propre serveur —
 * ou pire, un mot de passe previsible.
 */
import {
  MOTS,
  NB_MOTS,
  genererPhraseDePasse,
  entropieBits,
  solidite,
} from "../src/lib/passphrase";
import { checkPasswordRules, PASSWORD_MIN_LENGTH } from "../src/lib/password-rules";

let passed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(`${name}${detail ? " -> " + detail : ""}`); console.log(`  KO  ${name}${detail ? " -> " + detail : ""}`); }
}

const ECHANTILLON = 3000;
const tirage = Array.from({ length: ECHANTILLON }, () => genererPhraseDePasse());

console.log("\n--- Le dictionnaire ------------------------------------------------\n");
{
  check("128 mots", MOTS.length === 128, String(MOTS.length));
  check("aucun doublon", new Set(MOTS).size === MOTS.length);
  check("aucun accent, aucune majuscule, aucun espace",
    MOTS.every((m) => /^[a-z]+$/.test(m)),
    MOTS.filter((m) => !/^[a-z]+$/.test(m)).join(", "));
  check("des mots courts, retapables", MOTS.every((m) => m.length >= 3 && m.length <= 9));
  check("l'entropie annoncee depasse 40 bits", entropieBits() > 40, String(entropieBits()));
}

console.log("\n--- Toute phrase proposee passe les regles du serveur ---------------\n");
{
  // C'est LA propriete qui compte : proposer une phrase que le serveur refuse
  // serait pire que ne rien proposer.
  const refusees = tirage.filter((p) => !checkPasswordRules(p).ok);
  check(`${ECHANTILLON} phrases acceptees par checkPasswordRules`, refusees.length === 0,
    refusees.slice(0, 3).join(" | "));

  check("toutes depassent la longueur minimale",
    tirage.every((p) => p.length >= PASSWORD_MIN_LENGTH),
    String(Math.min(...tirage.map((p) => p.length))));

  check("aucune ne commence ni ne finit par un espace",
    tirage.every((p) => p.trim() === p));
}

console.log("\n--- Elles restent saisissables au clavier ---------------------------\n");
{
  check("uniquement lettres, chiffres et tirets",
    tirage.every((p) => /^[a-z0-9-]+$/.test(p)),
    tirage.find((p) => !/^[a-z0-9-]+$/.test(p)) || "");
  check(`${NB_MOTS} mots puis un nombre`,
    tirage.every((p) => p.split("-").length === NB_MOTS + 1));
  check("le nombre final a deux chiffres",
    tirage.every((p) => /-\d{2}$/.test(p)));
}

console.log("\n--- Le tirage est reellement aleatoire ------------------------------\n");
{
  const uniques = new Set(tirage).size;
  check(`${ECHANTILLON} tirages, aucune collision`, uniques === ECHANTILLON, `${uniques} uniques`);

  // Tous les mots du dictionnaire doivent apparaitre : un tirage biaise sur une
  // moitie du dictionnaire diviserait l'entropie par deux sans que rien ne le
  // signale. 3 000 phrases x 5 mots = 15 000 tirages pour 128 mots.
  const vus = new Set<string>();
  for (const p of tirage) for (const m of p.split("-").slice(0, NB_MOTS)) vus.add(m);
  check("les 128 mots sont tous sortis au moins une fois", vus.size === MOTS.length, `${vus.size}/${MOTS.length}`);

  // Repartition : aucun mot ne doit etre deux fois plus frequent que la moyenne.
  const compte = new Map<string, number>();
  for (const p of tirage) for (const m of p.split("-").slice(0, NB_MOTS)) compte.set(m, (compte.get(m) ?? 0) + 1);
  const moyenne = (ECHANTILLON * NB_MOTS) / MOTS.length;
  const extremes = [...compte.values()];
  const maxi = Math.max(...extremes);
  const mini = Math.min(...extremes);
  check("aucun mot deux fois plus frequent que la moyenne", maxi < moyenne * 2, `max ${maxi} pour une moyenne de ${moyenne.toFixed(1)}`);
  check("aucun mot deux fois plus rare que la moyenne", mini > moyenne / 2, `min ${mini} pour une moyenne de ${moyenne.toFixed(1)}`);
}

console.log("\n--- La jauge de solidite --------------------------------------------\n");
{
  check("une phrase proposee est au maximum", tirage.every((p) => solidite(p).niveau === 4));
  check("vide : niveau 0", solidite("").niveau === 0);
  check("« azerty123 » est au plus bas", solidite("azerty123").niveau === 0, JSON.stringify(solidite("azerty123")));
  check("une repetition annule la longueur", solidite("aaaaaaaaaaaaaaaaaaaa").niveau <= 1, String(solidite("aaaaaaaaaaaaaaaaaaaa").niveau));
  check("« 1234 » quelque part plafonne la note", solidite("Tr4nsp0rt1234!!xyzabc").niveau <= 1, String(solidite("Tr4nsp0rt1234!!xyzabc").niveau));
  check("un mot de passe court et varie reste modeste", solidite("Ab1!").niveau <= 1, String(solidite("Ab1!").niveau));
  check("la jauge ne depasse jamais 4", [...tirage.slice(0, 50), "a", "Ab1!", ""].every((p) => solidite(p).niveau <= 4));
  check("un libelle est toujours fourni", solidite("").label.length > 0 && solidite(tirage[0]).label.length > 0);
}

console.log("\n--- La jauge ne ment pas sur ce qu'elle sait ------------------------\n");
{
  // Elle ne consulte aucune base de fuites : un mot de passe courant et long
  // peut donc paraitre bon ici et etre refuse par le serveur. C'est assume et
  // ecrit sous le champ ; ce test est la pour que personne ne l'oublie.
  const courant = "motdepassemotdepasse";
  check("un mot de passe long mais courant n'est pas detecte par la jauge",
    solidite(courant).niveau >= 1);
  check("mais les regles, elles, le refusent", !checkPasswordRules(courant).ok);
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
