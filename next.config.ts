// next.config.ts

/**
 * En-tetes de securite.
 *
 * Les quatre premiers sont sans risque et sont appliques immediatement.
 * La CSP est volontairement en Report-Only : l'application utilise des styles inline
 * (Tailwind, Recharts, FullCalendar) et une CSP stricte appliquee d'emblee casserait
 * l'affichage. On observe d'abord les violations dans la console, on resserre ensuite,
 * puis on renomme l'en-tete en "Content-Security-Policy".
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.pwnedpasswords.com https://api.stripe.com",
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  // Sans point de collecte, les violations n'allaient que dans la console de chaque
  // visiteur : la phase d'observation ne pouvait jamais aboutir et la CSP serait
  // restee Report-Only indefiniment. Elles sont desormais regroupees et comptees.
  "report-uri /api/csp-report",
].join("; ");

const SECURITY_HEADERS = [
  // Empeche l'application d'etre chargee dans une iframe tierce (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Empeche le navigateur de deviner un type MIME different de celui annonce.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Ne fuite pas l'URL complete (qui contient des identifiants d'organisation) vers l'exterieur.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera : scan des colis par le chauffeur, sur notre propre site uniquement. Elle est
  // ouverte partout, car le navigateur retient la regle de la PREMIERE page chargee
  // (la connexion) et non celle de l'ecran de scan. Le reste n'est pas utilise.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
];

const nextConfig = {
  // Les erreurs de types bloquent desormais la compilation. Elles etaient ignorees,
  // ce qui laissait passer en production des divergences de calcul qu'un simple
  // controle de types aurait arretees. Les sept erreurs historiques ont ete traitees :
  // deux reelles (actions de formulaire renvoyant une valeur la ou React exige void),
  // trois dans des brouillons a la racine, desormais hors du perimetre de compilation,
  // et deux qui n'existaient qu'en local (client Prisma perime, dependance non installee).
  typescript: {
    ignoreBuildErrors: false,
  },
  // Les sources maps de production exposaient le code serveur original.
  productionBrowserSourceMaps: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
      {
        // Outil de tournee commune : affiche dans un cadre de PGM, jamais ailleurs, et
        // interroge le service public d'adresses de l'Etat. A cle egale, la derniere regle gagne.
        source: "/dispatch/optimisation/outil.html",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Content-Security-Policy-Report-Only",
            value: CSP_REPORT_ONLY.replace("frame-ancestors 'none'", "frame-ancestors 'self'").replace("connect-src 'self'", "connect-src 'self' https://data.geopf.fr"),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
