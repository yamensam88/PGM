/**
 * La regle des colis relais, verrouillee sur les donnees reelles.
 *
 * LES RELAIS S'AJOUTENT AU CHARGEMENT. Sur 1 159 tournees en portant,
 * 1 158 verifient directs + avises + retours = charges, les relais venant en
 * plus. Ce n'est pas une lecture possible parmi d'autres : c'est la seule qui
 * reproduit les CA enregistres.
 *
 * Le cas de reference, pris tel quel dans la base le 21/12/2026 :
 *   81 charges, 76 directs, 5 avises, 0 retour, 16 relais
 *   CA enregistre : 118,80 EUR = 76 x 1,50 + 16 x 0,30
 *
 * J'avais d'abord conclu l'inverse, en me fiant au libelle << Colis relais >>
 * de la grille. Applique, cela aurait retire les 16 relais des 76 directs :
 * 94,80 EUR au lieu de 118,80, soit 24 EUR de sous-facturation par tournee.
 * Ces tests existent pour que personne ne refasse ce raisonnement.
 */
import { deriveDeliveredPackages, computeRunRevenue } from "../src/lib/finance";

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

const GRILLE = { base_daily_flat: 0, unit_price_stop: 0.3, unit_price_package: 1.5, bonus_relay_point: 0.3 };
const ca = (direct: number, relay: number, collectes = 0) =>
  computeRunRevenue({
    rate_card: GRILLE,
    packages_delivered: direct,
    packages_relay: relay,
    packages_advised_relay: 0,
    stops_completed: collectes,
  });

/* --- Le cas de reference, tire de la base -------------------------------- */
{
  const d = deriveDeliveredPackages({ loaded: 81, relayPlanned: 16, advisedDirect: 5, returned: 0 });
  check("les relais ne sont PAS preleves sur le chargement", d.directDelivered === 76, String(d.directDelivered));
  check("les relais livres valent les relais confies", d.relayDelivered === 16);
  const montant = ca(d.directDelivered, d.relayDelivered);
  check("le CA reproduit exactement celui enregistre : 118,80 EUR", Math.abs(montant - 118.8) < 0.01, String(montant));
  check("et non 94,80 EUR, qui serait une sous-facturation", Math.abs(montant - 94.8) > 1);
}

/* --- Les quatre autres cas reels du 21 et 19/12 -------------------------- */
{
  const reels: Array<[number, number, number, number, number]> = [
    // charges, directs attendus, relais, avises, CA attendu
    [92, 92, 1, 0, 138.3],
    [76, 71, 10, 5, 109.5],
    [86, 79, 3, 7, 119.4],
    [89, 80, 6, 9, 121.8],
    [127, 120, 7, 7, 182.1],
    [96, 77, 11, 19, 118.8],
    [108, 91, 3, 17, 137.4],
    [127, 115, 5, 12, 174.0],
  ];
  for (const [charges, directsAttendus, relais, avises, caAttendu] of reels) {
    const d = deriveDeliveredPackages({ loaded: charges, relayPlanned: relais, advisedDirect: avises, returned: 0 });
    const montant = ca(d.directDelivered, d.relayDelivered);
    check(
      `cas reel ${charges}/${relais}/${avises} : ${caAttendu} EUR`,
      d.directDelivered === directsAttendus && Math.abs(montant - caAttendu) < 0.01,
      `directs ${d.directDelivered} (attendu ${directsAttendus}), CA ${montant}`
    );
  }
}

{
  // Le 21/12, 30 charges / 2 relais / 1 avise porte un CA de 45,00 EUR, quand
  // les colis seuls en font 44,10. Les 0,90 EUR manquants sont trois collectes
  // a 0,30 EUR : la ligne verifie donc les colis, pas le total.
  const d = deriveDeliveredPackages({ loaded: 30, relayPlanned: 2, advisedDirect: 1, returned: 0 });
  check("cas reel 30/2/1 : 29 directs et 2 relais", d.directDelivered === 29 && d.relayDelivered === 2);
  check("soit 44,10 EUR de colis, plus les collectes", Math.abs(ca(29, 2) - 44.1) < 0.01, String(ca(29, 2)));
  check("et 45,00 EUR avec trois collectes", Math.abs(ca(29, 2, 3) - 45.0) < 0.01, String(ca(29, 2, 3)));
}

/* --- Les deux flux sont independants ------------------------------------- */
{
  const d = deriveDeliveredPackages({ loaded: 100, relayPlanned: 20, advisedDirect: 4, advisedRelay: 3, returned: 6 });
  check("les avises directs et les retours sortent des directs", d.directDelivered === 90, String(d.directDelivered));
  check("les avises relais sortent des relais", d.relayDelivered === 17, String(d.relayDelivered));
  check("rien ne circule d'un flux a l'autre", d.directDelivered + d.relayDelivered === 107);
}

{
  const d = deriveDeliveredPackages({ loaded: 0, relayPlanned: 30, returned: 0 });
  check("une tournee uniquement relais est facturee", d.relayDelivered === 30 && d.directDelivered === 0);
  check("et rapporte 9,00 EUR", Math.abs(ca(0, 30) - 9) < 0.01);
}

{
  const d = deriveDeliveredPackages({ loaded: 50, relayPlanned: 0, returned: 10 });
  check("sans relais, les retours sortent des directs", d.directDelivered === 40 && d.relayDelivered === 0);
}

/* --- Aucune facturation negative, quoi qu'on saisisse -------------------- */
{
  const cas: Array<[number, number, number, number, number]> = [
    [10, 5, 50, 0, 0],
    [10, 5, 0, 50, 0],
    [10, 5, 0, 0, 50],
    [-5, -2, -1, -1, -1],
  ];
  for (const [l, r, ad, ar, ret] of cas) {
    const d = deriveDeliveredPackages({
      loaded: l,
      relayPlanned: r,
      advisedDirect: ad,
      advisedRelay: ar,
      returned: ret,
    });
    check(
      `jamais de facturation negative (${l}/${r}/${ad}/${ar}/${ret})`,
      d.directDelivered >= 0 && d.relayDelivered >= 0,
      `${d.directDelivered}/${d.relayDelivered}`
    );
  }
}

/* --- Les prix eux-memes --------------------------------------------------- */
{
  check("un colis direct rapporte 1,50 EUR", Math.abs(ca(1, 0) - 1.5) < 0.001);
  check("un colis relais rapporte 0,30 EUR", Math.abs(ca(0, 1) - 0.3) < 0.001);
  check("les collectes s'ajoutent au CA", Math.abs(ca(10, 0, 5) - 16.5) < 0.01, String(ca(10, 0, 5)));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
