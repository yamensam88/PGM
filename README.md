# PGM — pilotage de marge pour la livraison du dernier kilomètre

Application de gestion pour une entreprise de transport : tournées, chauffeurs,
flotte, marges, RH et facturation. Multi-locataire — chaque entreprise cliente a
son espace, cloisonné par `organization_id`.

> Ce fichier s'adresse à un développeur qui reprend le projet. Il dit ce qu'un
> nouveau venu ne peut pas deviner en lisant le code, et notamment les deux ou
> trois choses qui l'enverraient dans le mur.

## Démarrer

```bash
npm install
npx prisma generate      # indispensable : le client Prisma n'est pas versionné
npm run dev              # http://localhost:3000
npm test                 # ~250 tests, sans framework, en Node pur
```

Il faut un fichier `.env.local` contenant au minimum `DATABASE_URL`,
`DIRECT_URL`, `NEXTAUTH_SECRET` et `NEXTAUTH_URL`. **Ces fichiers ne sont pas
dans le dépôt** : demandez-les au propriétaire du projet.

## Pile technique

Next.js 16 (App Router, Turbopack) · React 19 · Prisma 6 + PostgreSQL (Supabase,
AWS eu-west-1) · NextAuth v4 (identifiants, JWT) · Tailwind v4 · base-ui (et non
Radix) pour les composants · Recharts · Stripe · Resend.

Hébergement Vercel, déploiement par `git push` sur `main`.

## À savoir avant de toucher au schéma

**Cette base n'a pas de table de migrations.** Le schéma a toujours été poussé
avec `prisma db push`, jamais avec `prisma migrate`. Deux conséquences :

1. `db push` compare le schéma au réel et peut **supprimer** une colonne
   présente en base mais absente du schéma. Ne le lancez jamais sur la
   production sans avoir lu ce qu'il s'apprête à faire.
2. Une colonne se crée **en base d'abord**, et se déploie ensuite. L'ordre
   inverse met toute l'application à terre : Vercel régénère le client Prisma à
   chaque build, et chaque requête réclame alors une colonne inexistante.
   C'est arrivé le 20/12/2026. Voir `ajout-colonne-brut.cjs` pour le bon geste.

## Les scripts `a-*.bat`

Des outils d'exploitation, à double-cliquer depuis l'explorateur Windows. Ceux
qui commencent par `a-` restent en haut de la liste.

| Script | Rôle |
|---|---|
| `a-deployer.bat` | commit + push → déploiement Vercel |
| `a-controle.bat` | état de la base, **lecture seule** |
| `a-sauvegarde.bat` | exporte toutes les tables en JSON, **lecture seule** |
| `a-apercu-tournees.bat` | anomalies des tournées, **lecture seule** |
| `appliquer-tournees.bat` | corrige les tournées, dépose un fichier d'annulation |
| `apercu-base.bat` / `appliquer-base.bat` | cohérence des statuts, TVA |

Règle de maison : tout script qui écrit a un jumeau en lecture seule, et dépose
de quoi revenir en arrière.

## Où se calcule la marge

`src/lib/finance.ts` est la source unique. `computeRunRevenue`,
`driverCostFor`, `computeVehicleCost`, `computeRunFinancials`. Toute
vérification, tout script de correction, tout audit **appelle ces fonctions**
plutôt que de réimplémenter la formule : une correction calculée autrement
recrée l'incohérence qu'elle prétend réparer.

Deux notions à ne pas confondre :

- la **marge d'une tournée** est une marge sur coût variable (CA − chauffeur −
  véhicule − carburant). Elle n'inclut aucune charge fixe ;
- le **résultat du tableau de bord** soustrait en plus les charges fixes
  d'exploitation, les véhicules à l'arrêt et les chauffeurs inoccupés.

Le forfait journalier d'un chauffeur n'est compté **qu'une fois par jour**, sur
sa première tournée. Un salarié au forfait ne coûte rien un dimanche (son
salaire est lissé sur les jours ouvrés) ; un indépendant, si.

## Deux écrans qui surveillent les données

- **Mise en route** (`src/lib/readiness.ts`) : ce qui manque pour que les
  marges soient justes, et ce que chaque trou fausse.
- **Contrôle des données** (`src/lib/data-audit.ts`) : relit les tournées déjà
  enregistrées et chiffre ce qui cloche. Il ne corrige rien : une écriture
  automatique sur des données comptables se ferait sans témoin.

## Tests

`npm test` enchaîne une vingtaine de fichiers dans `tests/`, sans framework.
Chaque test porte en commentaire **le bug qu'il empêche de revenir**. Les plus
utiles ne vérifient pas une fonction mais une cohérence que les types ne voient
pas : navigation (liens morts ou menant au mauvais onglet), isolation entre
organisations, accord entre ce que l'inscription promet et ce que le serveur
exige.

## Ce qui n'est pas fini

Voir `MISE_EN_PRODUCTION.md`. En résumé : les tarifs Stripe ne sont pas créés,
l'envoi d'e-mails n'est pas configuré (ni bienvenue ni réinitialisation), et
la CSP est en `Report-Only`.
