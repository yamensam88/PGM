# Mise en production — ce qu'il reste à faire

Dernière mise à jour : **22 décembre 2026**.

Ce document liste ce qui ne peut pas être fait depuis le code : vos données, vos clés,
vos décisions. Ce qui est marqué **fait** l'a été et vérifié ; le reste vous attend.
Le détail technique de l'application est dans `README.md`.

---

## 1. Identité légale — **faite**

`src/lib/legal.ts` ne contient plus aucun `TODO`. Les valeurs renseignées
(NGBA, 6 chemin de la Godelle, 88390 Uxegney, SIRET 912471752,
TVA FR93912471752, contact `ngba.advice@gmail.com`) alimentent
`/mentions-legales`, `/cgv`, `/confidentialite` et `/sous-traitance`.

L'adresse `contact@pgm.fr`, codée en dur à deux endroits et pointant sur un domaine
qui n'est pas le vôtre, a été retirée : les demandes de devis arrivent désormais chez vous.

> **Reste à faire, hors code : faites relire les CGV par un avocat.** Le texte livré
> couvre les points usuels d'un SaaS B2B (plafond de responsabilité, réversibilité,
> résiliation, sous-traitance RGPD), mais il n'a pas été rédigé par un juriste
> et n'engage que vous.

---

## 2. Encaissement Stripe — **ce qui est fait, ce qui reste**

Toute la plomberie existe (`src/lib/stripe.ts`, `/api/stripe/webhook`, bouton Checkout,
portail client). Le barème est au véhicule actif, en **paliers progressifs (graduated)**,
en **hors taxes**, dans les deux modes.

### Déjà créé — mode TEST

| Élément | Identifiant |
|---|---|
| Produit | `prod_VrBGEAPgxvKoSc` |
| Tarif mensuel | `price_1UpSuJIEdDtilhbOhzfBXfpd` |
| Tarif annuel | `price_1UpSwwIEdDtilhbO8g1aVp9C` |
| Webhook | `we_1UpT0sIEdDtilhbOFTaCSWaP` → `https://www.pgm.supply/api/stripe/webhook` |

Le webhook de test a été prouvé de bout en bout : `stripe trigger` → **HTTP 200**,
réponse `{"received": true}`. La signature est donc bien validée par l'application.

### Déjà créé — mode RÉEL (live)

| Élément | Identifiant |
|---|---|
| Produit | `prod_VrC4RfMMhFl5GH` |
| Tarif mensuel | `price_1UpTgDIEdDtilhbOAlMuNvMq` |
| Tarif annuel | `price_1UpTibIEdDtilhbOQqQD1ihR` |
| Webhook | `we_1TdcuAIEdDtilhbOVb5SkbWP` → `https://www.pgm.supply/api/stripe/webhook` |

Le webhook réel existait déjà mais pointait encore sur `pgm-ruddy.vercel.app` ;
son URL a été corrigée le 22/12/2026. Ses 5 événements sont les bons :
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`,
`invoice.payment_failed`.

### Le barème, identique dans les deux modes

| De | À | Mensuel | Annuel |
|---:|---:|---:|---:|
| 1 | 5 | 29,00 € HT | 290,00 € HT |
| 6 | 15 | 22,00 € HT | 220,00 € HT |
| 16 | ∞ | 16,00 € HT | 160,00 € HT |

⚠️ Ces montants doivent correspondre **exactement** à `src/lib/pricing.ts`.
Si le barème change d'un côté sans l'autre, le prix affiché au client ne sera pas
celui qui lui est prélevé.

⚠️ « Progressive » et non « Au volume » : au volume, **toute** la flotte serait
facturée au tarif du dernier palier atteint — 18 véhicules à 16 €, soit 288 € au lieu de 413 €.

### L'écart annuel, trouvé et corrigé le 22/12

En vérifiant l'accord entre le code et Stripe, un écart réel est apparu sur l'annuel :

- `src/lib/pricing.ts` appliquait **−20 %** sur douze mois, soit 9,6 mensualités ;
- Stripe, les CGV (article 3) et la page d'accueil disent **dix mois, deux mois offerts**.

Pour une flotte de 18 véhicules, l'application annonçait **3 965 €** et Stripe aurait
prélevé **4 130 €**. L'écart se serait découvert à l'écran de paiement, sur le premier
client annuel.

Le code suit désormais les CGV et Stripe : `ANNUAL_MONTHS_BILLED = 10`. Les mentions
« −20 % » de la page d'accueil, de l'écran Abonnement et des CGV sont devenues
« deux mois offerts (−17 %) », qui est la remise exacte.

`tests/pricing.test.ts` recalcule maintenant à la main ce que Stripe prélèvera, pour
1, 5, 6, 10, 15, 16, 18, 20 et 50 véhicules, en mensuel et en annuel, et exige l'égalité.
Si un jour le barème bouge d'un côté sans l'autre, le test tombe. **53 vérifications, toutes vertes.**

Les quatre tarifs ont été relus directement dans l'API Stripe (et non dans le formulaire) :
`tiers_mode: graduated`, `tax_behavior: exclusive`, paliers 2900/2200/1600 et
29000/22000/16000 centimes, en test comme en réel.

### Ce qui reste à faire — par vous

1. **Le test de quantité, en mode TEST, avant toute bascule.**
   Ouvrir `https://www.pgm.supply/dispatch/settings/billing`, lancer un Checkout
   et vérifier le montant annoncé : pour 18 véhicules actifs, **413,00 € HT** par mois
   (5×29 + 10×22 + 3×16) ou **4 130,00 € HT** par an.

   Les deux moitiés du calcul sont désormais vérifiées séparément : le barème, relu dans
   l'API Stripe, et la quantité, qui dans `createCheckoutSession` vaut le nombre de
   véhicules au statut `active` de l'organisation, sans autre filtre. Ce qui reste à
   voir de vos yeux, c'est le produit des deux sur l'écran de paiement — je ne peux pas
   le faire à votre place : il faut saisir une carte sur un site de production.
2. **Basculer en réel**, une fois le point 1 vérifié. Trois variables sur Vercel :

```
STRIPE_SECRET_KEY=sk_live_...                       (depuis Stripe, mode réel)
STRIPE_WEBHOOK_SECRET=whsec_...                     (celui de we_1TdcuAIEdDtilhbOVb5SkbWP)
STRIPE_PRICE_FLEET_MONTHLY=price_1UpTgDIEdDtilhbOAlMuNvMq
STRIPE_PRICE_FLEET_ANNUAL=price_1UpTibIEdDtilhbOQqQD1ihR
```

   Les deux clés secrètes ne doivent transiter par personne d'autre que vous :
   on les copie depuis Stripe et on les colle dans Vercel, sans les écrire ailleurs.
   Puis **redéployer** — une variable d'environnement n'est lue qu'au build.

3. Les anciennes variables `STRIPE_PRICE_STARTER_*` et `STRIPE_PRICE_PRO_*`
   ne sont plus lues par le code : vous pouvez les supprimer de Vercel.

> Tant que `STRIPE_SECRET_KEY` commence par `sk_test_`, aucun euro réel n'est encaissé,
> quels que soient les tarifs live créés. C'est cette clé, et elle seule, qui décide du mode.

---

## 2 bis. E-mails — **en service depuis le 22/12/2026**

Le domaine d'envoi `notifications.pgm.supply` est **vérifié chez Resend**
(région Irlande, `eu-west-1`). Les quatre enregistrements DNS ont été posés à la main
dans Vercel DNS, chacun avec un commentaire « ne pas supprimer » :

| Type | Nom | Rôle |
|---|---|---|
| TXT | `resend._domainkey.notifications` | clé DKIM (signature) |
| CNAME | `send.notifications` | chemin de retour (Return-Path) |
| CNAME | `rsend.notifications` | suivi Resend |
| TXT | `_dmarc` | `v=DMARC1; p=none;` |

Sur Vercel : `RESEND_FROM = PGM <contact@notifications.pgm.supply>`.

**Preuve de bout en bout** : un message de réinitialisation est parti le 22/12/2026,
journal Resend « Delivered », arrivé dans la **boîte de réception** Gmail
(pas en indésirables), expéditeur `PGM <contact@notifications.pgm.supply>`.

### La panne muette des tâches planifiées — trouvée et réparée le 22/12

`CRON_SECRET` n'existait pas dans les variables Vercel. Or `/api/cron/daily`
refuse tout appel dont l'en-tête n'est pas `Bearer <CRON_SECRET>`, et Vercel
n'envoie cet en-tête que si la variable est définie. **La tâche de minuit était
donc rejetée en 401 toutes les nuits** : ni les alertes de fin d'essai, ni les
alertes de renouvellement ne sont jamais parties. Un prospect dont l'essai
expirait n'était pas prévenu.

La variable est posée (type *Secret*, environnement *Production*). À vérifier
dans les journaux Vercel après le prochain passage à minuit UTC : la tâche doit
renvoyer **200** au lieu de 401.

### Le point hebdomadaire

Depuis le 22/12, un message part le lundi à chaque Direction : marge de la
semaine rapportée au chiffre d'affaires et à la semaine précédente, tournées
dans le rouge, véhicules qui dépasseront leur forfait kilométrique avec la
consigne en kilomètres par jour pour l'éviter, anomalies de saisie en attente.

Il est déclenché par la tâche quotidienne, pas par une entrée à lui dans
`vercel.json` : **l'offre Hobby n'autorise que deux tâches planifiées**, et les
deux sont prises. Une troisième aurait été refusée au déploiement, et le
message ne serait jamais parti sans que rien ne le signale.

Il ne part pas dans le vide : un espace sans tournée sur la semaine ne reçoit
rien. `/api/cron/weekly` reste comme déclencheur manuel protégé, pour relire un
message avant qu'il n'aille à des clients.

### Ce qui reste à prouver

Le modèle de **bienvenue** n'est jamais parti : il n'est déclenché que par une
inscription. Créer un compte d'essai sur `https://www.pgm.supply/register` avec une
vraie adresse reste le seul moyen de le vérifier.

### La limite qui demeure

Sur votre base, **17 comptes sur 31** ont pour identifiant un nom d'utilisateur
(`sami88`, `fuentes.pgm`) et non une adresse. Pour ceux-là, aucun e-mail n'est
possible, **y compris pour le compte propriétaire `sami88`** : l'écran « Mot de passe
oublié » les renvoie vers Paramètres → Utilisateurs, où la Direction attribue un mot
de passe provisoire. Ajouter une adresse au compte propriétaire est la première
chose à faire : sans elle, il n'existe aucun moyen de récupérer cet accès.

---

## 3. Données de démonstration — **corrigées le 21/12/2026**

Appliqué par `appliquer-base.bat` (statuts et TVA seulement, aucune suppression) :

- TVA `FR123456789` (fictive) → **`FR93912471752`**.
- Deux fiches « CDI » + « Indépendant » remises en sous-traitance, une remise en CDI.
- Index anti-force-brute sur `session_logs` créé (voir section 4).
- Contrôle après exécution : **0 anomalie restante**.

Appliqué par `appliquer-tournees.bat` : **226 tournées sur 2 558** corrigées —
128 coûts chauffeur recalculés (**+12 103,35 €** de coût réel, autant de marge en moins)
et 98 arrondis de marge. Fichier d'annulation conservé
(`annulation-tournees-2026-12-21-20-08-07.json`). Contrôle après exécution :
**0 marge incohérente**.

Appliqué par `correction-vehicule.cjs` le 22/12 : **107 tournées sur 18 véhicules**
portaient un coût véhicule de 0,00 € alors que leur fiche porte un loyer. Le loyer
avait été saisi après leur clôture, et le calcul ne revient jamais en arrière tout
seul : leur marge contenait un camion gratuit. **4 086,20 € de loyer imputé**, autant
de marge en moins. Le contexte exact a été reconstitué (part fixe une seule fois par
jour, jamais un dimanche ou un férié, pénalité de forfait selon les kilomètres déjà
faits dans le mois). Contrôle après exécution : **0 marge incohérente**.

Deux familles de contrôle ont été ajoutées dans l'écran *Contrôle des données* pour
que ces deux trous se voient désormais tout seuls : **coût véhicule nul sur un camion
loué**, et **kilométrage de tournée aberrant** (c'est `km_total` qui entre dans le
calcul, pas les compteurs de début et de fin — 15 129 km saisis le 14/09 ont fait
porter 3 288,87 € à une tournée de 200 km). S'y ajoute le contrôle des **fiches
salarié** : fiches en double, et fiches sans aucun tarif qui portent des tournées.

### Ce qui reste, volontairement non corrigé

| Point | Pourquoi |
|---|---|
| 4 kilométrages de tournée aberrants | Ce sont les `km_total`, ceux qui entrent dans le calcul : HJ-361-WC du 14/09 (**15 129 km → 3 288,87 €**), GZ-336-GD du 23/05 (987 km → 211,22 €), HB-966-CY du 13/05 (2 166 km → 93,50 €), Hk-214-cr du 08/12 (622 km → 39,76 €). La médiane du même véhicule sur le mois donne l'ordre de grandeur (208, 280, 250 et 196 km), elle ne remplace pas le carnet de bord. Les compteurs de début et de fin mal recopiés, eux, sont sans effet sur les coûts. |
| 38 incohérences de colis | Même raison : aucune valeur de remplacement sûre. |
| Estimation gasoil 0,23 €/km | Mesure réelle sur 843 pleins : **0,138 €/km** (2,259 €/L, 6,09 L/100 km). L'écart de +67 % ne touche **que le simulateur d'appels d'offres**, jamais les marges. Vous avez choisi de la rectifier vous-même. |
| 18 salaires bruts | Le champ existe en RH. Tant qu'il manque, aucune retenue pour absence n'est proposée — mieux vaut rien qu'un chiffre injustifiable sur un bulletin. |
| 5 espaces de test vides | Les supprimer supprime aussi 5 comptes propriétaires. Décision à prendre. |

---

## 4. Index de base de données — **posé le 21/12/2026**

Le compteur de tentatives de connexion interroge `session_logs`. L'index a été créé
par `appliquer-base.bat` ; la commande est conservée ici pour mémoire :

```sql
CREATE INDEX IF NOT EXISTS idx_session_logs_user_action_date
  ON session_logs (user_id, action, created_at DESC);
```

---

## 5. Mots de passe existants — à faire une fois

La nouvelle politique (12 caractères minimum, refus des mots de passe compromis) s'applique aux
créations et aux changements. **Les mots de passe déjà en base ne sont pas revalidés** : le
compte `sami` conserve son mot de passe de 2 caractères tant qu'il n'est pas changé.

Le formulaire **Paramètres → Sécurité** est désormais fonctionnel — il ne l'était pas : deux
champs et un bouton reliés à aucune action. Il vérifie le mot de passe actuel, applique la
politique et affiche les règles au fur et à mesure de la saisie.

Changez le vôtre dès maintenant, puis demandez à chaque utilisateur existant d'en faire autant.

---

## 6. Paramétrer vos règles sociales — **à faire une fois**

Les trois chantiers de conformité sociale sont livrés, mais ils sont **volontairement neutres
tant que vous ne les avez pas paramétrés** : ces règles dépendent de votre convention collective
et de vos accords, et les coder en dur imposerait un calcul faux.

Rendez-vous dans **Paramètres → RH & Social** :

| Réglage | Défaut | À vérifier |
|---|---|---|
| Heures mensuelles de référence | 151,67 h | Votre horaire contractuel réel |
| Méthode de retenue | Prorata des heures | La plus protectrice ; les trentièmes sont admis |
| Convention collective | vide | Transports routiers = IDCC 0016 |
| Période de congés | 1<sup>er</sup> juin – 31 mai | Votre période de référence |
| Acquisition | 2,08 j/mois (ouvrés) | 2,5 j/mois si vous comptez en jours ouvrables |
| Plafond annuel / report | 25 j / 25 j | Vos accords |
| Prime d'assiduité | **désactivée** | Voir ci-dessous |

### Avant d'activer la prime d'assiduité

Le formulaire **refuse** de l'activer sans le contrat ou l'accord qui la prévoit. Ce n'est pas une
contrainte gratuite : une prime supprimée pour absence sans fondement écrit est une **sanction
pécuniaire, interdite** (art. L1331-2 du Code du travail — nullité, remboursement, 3 750 € d'amende).

L'ancienne règle retirait la prime **dès le premier jour d'arrêt maladie**. Viser spécifiquement la
maladie sans traiter les autres absences de la même manière est une **discrimination fondée sur
l'état de santé** (art. L1132-1), sanctionnée par la nullité. L'option existe toujours, mais elle
est désactivée par défaut et affiche un avertissement quand vous la cochez.

### Renseigner les salaires mensuels

Les retenues pour absence se calculent désormais sur `monthly_net_salary`, pas sur le coût
employeur journalier. **Tant que ce champ est vide sur une fiche, aucune retenue n'est proposée** —
l'écran affiche pourquoi, plutôt qu'un montant invérifiable. Complétez-le dans chaque fiche salarié.

### Appliquer la migration de données

```bash
npx prisma migrate deploy
```

Elle corrige les fiches portant « CDI » + « Indépendant », neutralise les soldes de congés des
indépendants et pose l'index du compteur de tentatives de connexion. **Lisez d'abord la requête de
contrôle en tête du fichier** `prisma/migrations/20260916120000_coherence_statut_travailleur/migration.sql` :
si l'une des fiches concernées est en réalité un salarié, corrigez son statut plutôt que son contrat.

---

## 6 bis. Ce qui reste hors du code

**Suivi des livraisons.** La fonctionnalité demande au client de lancer `npm start` sur son poste et
récupère les données des portails Colis Privé et GoFo avec ses identifiants. Invendable en l'état,
fragile techniquement, et probablement contraire aux conditions d'utilisation de ces portails. À
packager (exécutable signé) et à faire autoriser explicitement par le client — ou, mieux, à remplacer
par un accès API négocié avec le donneur d'ordre.

---

## 7. Avant de démarcher

### La chaîne domaine + e-mail est terminée

- [x] Nom de domaine **pgm.supply**, acheté le 22/12/2026 via Vercel
      (donc DNS géré par Vercel ; expire le 22/12/2027).
- [x] `pgm.supply` redirige en 308 vers `www.pgm.supply`, qui est le domaine de production.
- [x] Domaine d'envoi `notifications.pgm.supply` vérifié chez Resend, DMARC posé.
- [x] Variables Vercel : `NEXT_PUBLIC_APP_URL` et `NEXTAUTH_URL` = `https://www.pgm.supply`,
      `RESEND_FROM` = `PGM <contact@notifications.pgm.supply>`.
- [x] Envoi réel prouvé : message reçu en boîte de réception, pas en indésirables.

> Le changement de `NEXTAUTH_URL` a invalidé les sessions ouvertes sur l'ancienne
> adresse. C'est normal et sans gravité : il suffit de se reconnecter sur
> `https://www.pgm.supply`.

### Ce qui reste avant le premier client payant

- [ ] **Test de quantité Stripe en mode test** : 18 véhicules actifs doivent donner
      **413,00 € HT**. Voir la section 2.
- [ ] **Compte d'essai réel** sur `https://www.pgm.supply/register` pour prouver
      le message de bienvenue (le seul modèle jamais envoyé).
- [ ] **Adresse e-mail sur le compte propriétaire `sami88`** — sans elle, cet accès
      n'est pas récupérable.
- [ ] Bascule Stripe en réel : trois variables à remplacer, section 2.

- [x] Mesure d'audience : **Web Analytics activé le 22/12** (offre gratuite, 50 000 événements
      par mois, ingestion plafonnée — pas de dépassement facturé). **Speed Insights** était
      déjà actif : score actuel **68 / 100**, « à améliorer ». Les deux scripts étaient
      déjà dans `layout.tsx` ; il ne manquait que l'interrupteur côté Vercel.
- [ ] Sentry (ou équivalent) pour les erreurs serveur
- [ ] Quatre événements suivis : inscription, coûts paramétrés, première tournée, première simulation
- [ ] Un formulaire de contact ou un lien de prise de rendez-vous pour l'offre Business
- [ ] Un prix public au véhicule pour Business — « sur devis » fait fuir un dirigeant de PME
- [ ] Test d'isolation entre deux espaces clients (compte A ne doit jamais lire l'organisation B)
- [ ] Passer la CSP de `Content-Security-Policy-Report-Only` à `Content-Security-Policy`
      dans `next.config.ts`, après avoir vérifié la console
- [ ] Repasser `typescript.ignoreBuildErrors` à `false` (7 erreurs préexistantes à traiter)
