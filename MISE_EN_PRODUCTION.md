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

1. Créez 4 tarifs récurrents : Starter mensuel 99 €, Starter annuel 948 €,
   Pro mensuel 249 €, Pro annuel 2 388 € (HT).
2. Créez un endpoint webhook vers `https://VOTRE-DOMAINE/api/stripe/webhook`, abonné à :
   `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.payment_failed`.

Puis renseignez ces variables d'environnement sur Vercel :

```
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_STARTER_MONTHLY=price_...
STRIPE_PRICE_STARTER_ANNUAL=price_...
STRIPE_PRICE_PRO_MONTHLY=price_...
STRIPE_PRICE_PRO_ANNUAL=price_...
NEXT_PUBLIC_APP_URL=https://votre-domaine.fr
```

Testez d'abord en mode test avec la carte `4242 4242 4242 4242`, et vérifiez qu'après paiement
le statut de l'organisation passe bien à `active` dans le Super Admin.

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

Changez-le dès maintenant, puis demandez à chaque utilisateur existant d'en faire autant.

---

## 6. Ce que le code ne peut pas décider à votre place

**Salarié ou indépendant.** Le modèle de données permet aujourd'hui les deux mentions sur une
même personne. Juridiquement, c'est impossible — et l'application archive ainsi, horodaté, le
faisceau d'indices qu'examine l'URSSAF en cas de requalification. Il faut deux entités
distinctes : `Salarié` (contrat, paie, congés) et `Sous-traitant` (contrat de prestation,
factures, charge externe), séparées dans le calcul de marge. C'est un chantier de modèle de
données, pas un correctif — et c'est aussi une fonctionnalité vendable.

**Retenues pour absence.** L'écran RH affiche un montant déduit sans montrer sa base de calcul.
Une retenue n'est licite que si elle est strictement proportionnelle à la durée d'absence réelle ;
au-delà, c'est une sanction pécuniaire, interdite (art. L1331-2 du Code du travail : nullité,
remboursement, 3 750 € d'amende). Il faut afficher `salaire mensuel ÷ heures de référence ×
heures d'absence`, paramétrer l'horaire de référence et la convention collective, et retirer
toute suppression automatique de prime — ou l'exposer comme un réglage que le client active
sous sa responsabilité.

**Congés payés.** Les soldes montent au-delà de 50 jours, sans période de référence, sans
plafond ni règle de report. Un client qui s'appuie sur ces chiffres provisionne faux.

**Suivi des livraisons.** La fonctionnalité demande au client de lancer `npm start` sur son
poste, et récupère les données des portails Colis Privé et GoFo avec ses identifiants. Invendable
en l'état, fragile techniquement, et probablement contraire aux conditions d'utilisation de ces
portails. À packager (exécutable signé) et à faire autoriser explicitement par le client — ou,
mieux, à remplacer par un accès API négocié avec le donneur d'ordre.

---

## 7. Avant de démarcher

- [ ] Nom de domaine propre (`pgm-ruddy.vercel.app` dit « projet personnel »)
- [ ] Mesure d'audience sans cookie (Plausible ou Vercel Analytics) et Sentry pour les erreurs
- [ ] Quatre événements suivis : inscription, coûts paramétrés, première tournée, première simulation
- [ ] Un formulaire de contact ou un lien de prise de rendez-vous pour l'offre Business
- [ ] Un prix public au véhicule pour Business — « sur devis » fait fuir un dirigeant de PME
- [ ] Test d'isolation entre deux espaces clients (compte A ne doit jamais lire l'organisation B)
- [ ] Passer la CSP de `Content-Security-Policy-Report-Only` à `Content-Security-Policy`
      dans `next.config.ts`, après avoir vérifié la console
- [ ] Repasser `typescript.ignoreBuildErrors` à `false` (7 erreurs préexistantes à traiter)
