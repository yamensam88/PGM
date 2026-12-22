/**
 * La regle des colis relais, verrouillee.
 *
 * Deux ecrans cloturaient une tournee et ne facturaient pas pareil. Sur
 * 100 charges / 5 retours / 20 relais, a 1,50 EUR le colis et 0,30 EUR le
 * relais : 118,50 EUR par l'app chauffeur, 148,50 EUR par la cloture dispatch.
 * 30 EUR d'ecart sur la meme journee, selon l'ecran utilise.
 *
 * La grille tarifaire tranche : son champ s'intitule << Colis relais (EUR) >>.
 * C'est un PRIX, pas un supplement. Un colis depose en relais rapporte donc
 * 0,30 EUR AU LIEU de 1,50 EUR, et ne peut pas compter dans les deux cases.
 *
 * Ces tests fixent cette regle. Si quelqu'un la rouvre d'un cote sans l'autre,
 * ils tombent.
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

{
  const d = deriveDeliveredPackages({ loaded: 100, relayPlanned: 20, returned: 5 });
  check("les relais sortent du chargement", d.directDelivered === 75, String(d.directDelivered));
  check("les relais livres sont comptes a part", d.relayDelivered === 20);
  const montant = ca(d.directDelivered, d.relayDelivered);
  check("le CA vaut 118,50 EUR et non 148,50", Math.abs(montant - 118.5) < 0.01, String(montant));
}

{
  // Equivalence stricte avec l'arithmetique de l'app chauffeur, qui etait juste.
  const cas: Array<[number, number, number]> = [
    [100, 5, 20],
    [80, 0, 0],
    [50, 10, 50],
    [30, 5, 40],
    [0, 0, 10],
    [200, 20, 7],
  ];
  for (const [loaded, returned, relay] of cas) {
    const livres = Math.max(0, loaded - returned);
    const relaisApp = Math.min(livres, relay);
    const directApp = Math.max(0, livres - relaisApp);
    const d = deriveDeliveredPackages({ loaded, relayPlanned: relay, returned });
    check(
      `identique a l'app chauffeur sur ${loaded}/${returned}/${relay}`,
      d.directDelivered === directApp && d.relayDelivered === relaisApp,
      `derive ${d.directDelivered}+${d.relayDelivered} vs app ${directApp}+${relaisApp}`
    );
  }
}

{
  // Un colis ne peut jamais etre facture deux fois : directs + relais <= charges.
  const cas: Array<[number, number, number, number, number]> = [
    [100, 20, 3, 2, 5],
    [60, 60, 0, 0, 0],
    [10, 99, 0, 0, 0],
    [40, 10, 40, 0, 0],
  ];
  for (const [loaded, relay, ad, ar, ret] of cas) {
    const d = deriveDeliveredPackages({
      loaded,
      relayPlanned: relay,
      advisedDirect: ad,
      advisedRelay: ar,
      returned: ret,
    });
    check(
      `jamais plus de colis factures que charges (${loaded}/${relay}/${ad}/${ar}/${ret})`,
      d.directDelivered + d.relayDelivered <= loaded,
      `${d.directDelivered}+${d.relayDelivered} > ${loaded}`
    );
  }
}

{
  const d = deriveDeliveredPackages({ loaded: 10, relayPlanned: 99, returned: 0 });
  check("un relais annonce au-dela du chargement est plafonne", d.relayDelivered === 10 && d.directDelivered === 0);
}

{
  const d = deriveDeliveredPackages({ loaded: 100, relayPlanned: 20, advisedDirect: 4, advisedRelay: 3, returned: 6 });
  check("les avises relais sortent des relais livres", d.relayDelivered === 17, String(d.relayDelivered));
  check("les avises directs et les retours sortent des directs", d.directDelivered === 70, String(d.directDelivered));
}

{
  const d = deriveDeliveredPackages({ loaded: -5, relayPlanned: -2, returned: -1 });
  check("des valeurs negatives ne produisent jamais de facturation", d.directDelivered === 0 && d.relayDelivered === 0);
}

{
  // Un relais rapporte moins qu'un direct : c'est tout l'enjeu de la regle.
  check("un colis relais rapporte 0,30 EUR", Math.abs(ca(0, 1) - 0.3) < 0.001);
  check("un colis direct rapporte 1,50 EUR", Math.abs(ca(1, 0) - 1.5) < 0.001);
}

{
  // Le cas reel de vos grilles : la collecte est facturee 0,30 EUR.
  check("les collectes s'ajoutent au CA", Math.abs(ca(10, 0, 5) - 16.5) < 0.01, String(ca(10, 0, 5)));
}

console.log("");
if (failures.length) {
  console.log(`❌ ${failures.length} ECHEC(S) :`);
  failures.forEach((f) => console.log("   - " + f));
  process.exit(1);
}
console.log(`✅ TOUS LES TESTS PASSENT (${passed})`);
