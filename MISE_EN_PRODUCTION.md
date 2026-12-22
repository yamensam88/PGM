# Mise en production — ce qu'il reste à faire

Les correctifs de code sont livrés sur la branche `fix/audit-bloc1-securite-fiabilite`.
Ce document liste ce qui ne peut pas être fait depuis le code : vos données, vos clés, vos décisions.

---

## 1. Compléter votre identité légale — **bloquant**

Ouvrez `src/lib/legal.ts` et remplacez chaque valeur marquée `TODO`.
Elles alimentent `/mentions-legales`, `/cgv`, `/confidentialite` et `/sous-traitance`.

| Champ | Où le trouver |
|---|---|
| `denomination`, `formeJuridique`, `capitalSocial` | Extrait Kbis |
| `siren`, `rcs` | Extrait Kbis |
| `tvaIntracom` | Votre espace professionnel impots.gouv.fr |
| `adresse` | Siège social au Kbis |
| `directeurPublication` | Représentant légal |
| `email`, `CONTACT_DONNEES` | Une adresse sur un domaine que **vous** contrôlez |

> `contact@pgm.fr` était utilisé en dur à deux endroits. Si ce domaine n'est pas le vôtre,
> les demandes de devis de vos plus gros prospects partaient chez quelqu'un d'autre.

**Faites relire les CGV par un avocat avant mise en ligne.** Le texte livré couvre les points
usuels d'un SaaS B2B (plafond de responsabilité, réversibilité, résiliation, sous-traitance
RGPD), mais il n'a pas été rédigé par un juriste et n'engage que vous.

---

## 2. Activer l'encaissement Stripe — **bloquant**

Toute la plomberie existe (`src/lib/stripe.ts`, `/api/stripe/webhook`, bouton Checkout,
portail client). Il ne manque que les clés. Dans Stripe :

**Depuis le passage à la tarification au véhicule, il n'y a plus que 2 tarifs à créer,
et ils doivent être en mode « paliers » (graduated), pas en prix fixe.**

1. Créez **un produit** : « PGM — abonnement ».
2. Créez-lui **2 tarifs récurrents**, tous deux en *Tarification par paliers →
   Progressive (graduated)*, unité = véhicule, devise EUR, HT :

   **Tarif mensuel** (`STRIPE_PRICE_FLEET_MONTHLY`), période : mensuelle

   | De | À | Prix par unité |
   |---:|---:|---:|
   | 1 | 5 | 29,00 € |
   | 6 | 15 | 22,00 € |
   | 16 | ∞ | 16,00 € |

   **Tarif annuel** (`STRIPE_PRICE_FLEET_ANNUAL`), période : annuelle,
   mêmes paliers × 10 (deux mois offerts) :

   | De | À | Prix par unité |
   |---:|---:|---:|
   | 1 | 5 | 290,00 € |
   | 6 | 15 | 220,00 € |
   | 16 | ∞ | 160,00 € |

   ⚠️ Ces montants doivent correspondre **exactement** à `src/lib/pricing.ts`.
   Si vous changez le barème dans Stripe sans le changer dans le code (ou l'inverse),
   le prix affiché au client ne sera pas celui qui lui est prélevé.

3. Créez un endpoint webhook vers `https://VOTRE-DOMAINE/api/stripe/webhook`, abonné à :
   `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.payment_failed`.

Puis renseignez ces variables d'environnement sur Vercel :

```
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_FLEET_MONTHLY=price_...
STRIPE_PRICE_FLEET_ANNUAL=price_...
NEXT_PUBLIC_APP_URL=https://votre-domaine.fr
```

Les anciennes variables `STRIPE_PRICE_STARTER_*` et `STRIPE_PRICE_PRO_*` ne sont plus lues :
vous pouvez les supprimer de Vercel.

Testez d'abord en mode test avec la carte `4242 4242 4242 4242`, et vérifiez qu'après paiement
le statut de l'organisation passe bien à `active` dans le Super Admin.

---

## 2 bis. E-mails — **aucun message ne part aujourd'hui**

Le service d'envoi utilise l'adresse de bac à sable de Resend
(`onboarding@resend.dev`), qui ne distribue qu'au titulaire du compte Resend.
Autrement dit : **aucun de vos clients ne reçoit son lien de réinitialisation**,
même ceux dont l'identifiant est une vraie adresse.

Pour que les e-mails partent :

1. Vérifiez un domaine dans Resend (celui que vous utiliserez pour PGM).
2. Ajoutez sur Vercel :

```
RESEND_FROM=PGM <ne-pas-repondre@votre-domaine.fr>
```

Tant que cette variable est absente, l'application le dit honnêtement à
l'utilisateur au lieu d'afficher « e-mail envoyé ».

**Et surtout** : sur votre base, **17 comptes sur 31** ont pour identifiant un nom
d'utilisateur (`sami`, `fuentes.pgm`) et non une adresse. Pour ceux-là, aucun
e-mail n'est possible : l'écran « Mot de passe oublié » les renvoie désormais vers
Paramètres → Utilisateurs, où la Direction peut leur attribuer un mot de passe
provisoire. À terme, il faudra séparer l'identifiant de connexion de l'adresse de
contact.

---

## 3. Corriger vos données de démonstration — **avant toute démo**

- Votre organisation porte `tax_id = FR123456789`, un numéro de TVA **fictif**, affiché sur
  l'écran Abonnement. Corrigez-le dans Paramètres → Profil Organisation.
- Des salariés portent des adresses `@chauffeur.transportos.com` : reliquat d'un autre projet.
- Un chauffeur apparaît au classement de rentabilité sans exister dans l'effectif
  (enregistrement orphelin à purger).
- Cinq fiches RH portent simultanément « CDI » et « Indépendant » — voir point 6.

---

## 4. Index de base de données — recommandé

Le compteur de tentatives de connexion interroge `session_logs`. À votre volume actuel c'est
indolore, mais posez l'index avant de dépasser quelques milliers de lignes :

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

- [x] Nom de domaine : **pgm.supply**, acheté le 22/12/2026.

### Chaîne à terminer pour que les e-mails partent

Dans cet ordre — chaque étape dépend de la précédente :

1. **Vercel → Settings → Domains** : ajouter `pgm.supply` (et `www.pgm.supply`).
   Vercel affiche les enregistrements DNS à poser chez le registrar.
2. **Resend → Domains → Add Domain** : utiliser un **sous-domaine**,
   par exemple `notifications.pgm.supply`. Resend le recommande pour isoler
   la réputation d'envoi du domaine principal. Poser les enregistrements
   générés (DKIM et SPF, en TXT / MX / CNAME) **exactement** tels qu'affichés ;
   ne pas activer de proxy sur un CNAME. Vérification souvent faite en moins
   de 15 minutes, jusqu'à 72 h dans le pire cas.
3. **Resend** : une fois vérifié, ajouter l'enregistrement **DMARC**.
4. **Vercel → Environment Variables** :
   - `NEXT_PUBLIC_APP_URL` = `https://pgm.supply`
   - `NEXTAUTH_URL` = `https://pgm.supply`
   - `RESEND_FROM` = `PGM <contact@notifications.pgm.supply>`
   puis redéployer.
5. **Tester pour de vrai** : créer un compte d'essai avec une adresse
   personnelle et vérifier que le message de bienvenue arrive. Aucun test
   automatisé ne peut remplacer celui-là.

> Attention : changer `NEXTAUTH_URL` lie l'authentification au nouveau domaine.
> Les connexions via l'ancienne adresse `pgm-ruddy.vercel.app` peuvent alors
> échouer. Prévoir la bascule quand personne n'est connecté.
- [ ] Mesure d'audience sans cookie (Plausible ou Vercel Analytics) et Sentry pour les erreurs
- [ ] Quatre événements suivis : inscription, coûts paramétrés, première tournée, première simulation
- [ ] Un formulaire de contact ou un lien de prise de rendez-vous pour l'offre Business
- [ ] Un prix public au véhicule pour Business — « sur devis » fait fuir un dirigeant de PME
- [ ] Test d'isolation entre deux espaces clients (compte A ne doit jamais lire l'organisation B)
- [ ] Passer la CSP de `Content-Security-Policy-Report-Only` à `Content-Security-Policy`
      dans `next.config.ts`, après avoir vérifié la console
- [ ] Repasser `typescript.ignoreBuildErrors` à `false` (7 erreurs préexistantes à traiter)
