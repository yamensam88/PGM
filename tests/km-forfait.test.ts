/**
 * Tests du forfait kilometrique.
 *
 * Ce qui compte ici n'est pas que le calcul tombe juste — une division le
 * ferait — mais qu'il se TAISE quand il n'a rien a dire. Un avertissement qui
 * se declenche sur deux jours de donnees, ou sur un vehicule sans forfait,
 * detruit la confiance dans tous les autres.
 */
import {
  projectKmForfait,
  kmForfaitMessage,
  MIN_WORKING_DAYS_FOR_TREND,
} from "../src/lib/km-forfait";

let passed = 0;
const failures: string[] = [];
function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log("✅ " + label);
  } else {
    failures.push(label + (detail ? ` (${detail})` : ""));
    console.log("❌ " + label + (detail ? ` (${detail})` : ""));
  }
}

// Decembre 2026 : le 1er est un mardi. Dimanches le 6, 13, 20, 27.
// Jour ferie : le 25 (Noel). Jours ouvres du mois : 31 - 4 dimanches - 1 ferie = 26.
const LE_15 = new Date(Date.UTC(2026, 11, 15));
const LE_2 = new Date(Date.UTC(2026, 11, 2));

{
  const p = projectKmForfait({ limit: 0, kmSoFar: 3000, ownershipType: "rented", today: LE_15 });
  check("sans forfait, aucun avis", p.status === "sans-objet");
  check("et aucun message", kmForfaitMessage(p) === null);
}

{
  const p = projectKmForfait({ limit: 4000, kmSoFar: 3000, ownershipType: "owned", today: LE_15 });
  check("un vehicule en propriete n'a pas de forfait a tenir", p.status === "sans-objet");
}

{
  // Le 2 decembre : 2 jours ouvres ecoules, en deca du seuil de projection.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 900, extraKmCost: 0.18, ownershipType: "rented", today: LE_2 });
  check("trop tot dans le mois, on ne projette pas", p.status === "premature");
  check("et on ne dit rien", kmForfaitMessage(p) === null);
  check("mais le budget par jour restant est quand meme calcule", (p.kmPerDayToStayWithin ?? 0) > 0);
  check("le seuil de projection est de 3 jours ouvres", MIN_WORKING_DAYS_FOR_TREND === 3);
}

{
  // Le 15 : 13 jours ouvres ecoules sur 26. 2 600 km, soit 200 km/jour.
  // Projection : 200 x 26 = 5 200 km pour un forfait de 4 000.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 2600, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("13 jours ouvres ecoules au 15 decembre", p.daysElapsed === 13, String(p.daysElapsed));
  check("13 jours ouvres restants", p.daysLeft === 13, String(p.daysLeft));
  check("le rythme est de 200 km par jour ouvre", Math.abs(p.pace - 200) < 0.01, String(p.pace));
  check("la projection annonce 5 200 km", Math.abs(p.projected - 5200) < 0.01, String(p.projected));
  check("le depassement projete est de 1 200 km", Math.abs(p.overrun - 1200) < 0.01, String(p.overrun));
  check("la penalite projetee est de 216 EUR", Math.abs(p.penalty - 216) < 0.01, String(p.penalty));
  check("le statut est au risque", p.status === "risque");
  // Pour tenir : (4 000 - 2 600) / 13 = 107,7 km par jour.
  check(
    "la consigne est de 107,7 km par jour au maximum",
    Math.abs((p.kmPerDayToStayWithin ?? 0) - 1400 / 13) < 0.01,
    String(p.kmPerDayToStayWithin)
  );
  // toLocaleString("fr-FR") separe les milliers par une espace insecable etroite,
  // pas par une espace ordinaire : on compare sur un texte normalise.
  const m = (kmForfaitMessage(p) ?? "").replace(/\s/g, " ");
  check("le message chiffre le depassement", m.includes("1 200 km"));
  check("le message chiffre la penalite", m.includes("216,00"));
  check("le message donne la consigne journaliere", m.includes("108 km"));
  check("le message rappelle les jours restants", m.includes("13 jours"));
}

{
  // Meme date, rythme tranquille : 100 km/jour, projection 2 600 km.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 1300, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("un rythme tenable ne declenche aucune alerte", p.status === "ok");
  check("aucun depassement projete", p.overrun === 0);
  check("aucune penalite projetee", p.penalty === 0);
  const m = kmForfaitMessage(p) ?? "";
  check("le message rassure en donnant la marge", m.includes("Dans le forfait"));
}

{
  // Forfait deja consomme : il n'y a plus rien a projeter.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 4300, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("un forfait deja depasse est annonce comme tel", p.status === "depasse");
  check("le depassement acquis est de 300 km", Math.abs(p.overrun - 300) < 0.01);
  check("la penalite acquise est de 54 EUR", Math.abs(p.penalty - 54) < 0.01);
  check("aucune consigne journaliere : il est trop tard", p.kmPerDayToStayWithin === null);
  const m = kmForfaitMessage(p) ?? "";
  check("le message dit que la somme est deja due", m.includes("déjà dus"));
}

{
  // Pile sur la limite : c'est un depassement de 0, pas un risque.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 4000, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("pile sur la limite compte comme depassement", p.status === "depasse");
  check("avec une penalite nulle", p.penalty === 0);
}

{
  // Dernier jour ouvre du mois : plus aucun jour restant, aucune consigne.
  const le31 = new Date(Date.UTC(2026, 11, 31));
  const p = projectKmForfait({ limit: 4000, kmSoFar: 3900, extraKmCost: 0.18, ownershipType: "rented", today: le31 });
  check("au dernier jour, il ne reste aucun jour ouvre", p.daysLeft === 0, String(p.daysLeft));
  check("et aucune consigne journaliere n'est donnee", p.kmPerDayToStayWithin === null);
}

{
  // Un kilometrage negatif ou absurde ne doit pas produire de penalite negative.
  const p = projectKmForfait({ limit: 4000, kmSoFar: -500, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("un kilometrage negatif est ramene a zero", p.kmSoFar === 0);
  check("et ne produit aucun depassement", p.overrun === 0);
}

{
  // extra_km_cost absent : on ne doit pas inventer un tarif, la penalite vaut 0
  // en euros mais le depassement en kilometres reste annonce.
  const p = projectKmForfait({ limit: 4000, kmSoFar: 2600, ownershipType: "rented", today: LE_15 });
  check("sans tarif au km, le depassement reste annonce", p.overrun > 0);
  check("mais la penalite en euros vaut zero", p.penalty === 0);
}

{
  // Le cas reel d'une flotte a 5 000 km : HK-212-CR.
  const p = projectKmForfait({ limit: 5000, kmSoFar: 3100, extraKmCost: 0.18, ownershipType: "rented", today: LE_15 });
  check("5 000 km de forfait, 3 100 au 15 : le rythme depasse", p.status === "risque");
  check("depassement projete d'environ 1 200 km", Math.abs(p.overrun - 1200) < 1, String(p.overrun));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
