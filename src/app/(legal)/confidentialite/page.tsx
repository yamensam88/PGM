import type { Metadata } from "next";
import { EDITEUR, CONTACT_DONNEES, SOUS_TRAITANTS, HEBERGEUR_DONNEES } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Politique de confidentialité | PGM",
  description: "Comment PGM traite les données personnelles de ses clients et de leurs salariés.",
};

export default function ConfidentialitePage() {
  return (
    <>
      <h1>Politique de confidentialité</h1>
      <p className="lede">
        Information délivrée en application des articles 13 et 14 du Règlement (UE) 2016/679
        (RGPD). Ce document décrit ce que PGM fait des données qui lui sont confiées.
      </p>

      <h2>1. Deux rôles distincts</h2>
      <p>
        PGM est <strong>responsable de traitement</strong> pour les données de ses propres
        clients : identité du dirigeant, coordonnées, données de facturation, journaux de
        connexion.
      </p>
      <p>
        PGM est <strong>sous-traitant</strong> au sens de l&apos;article 28 du RGPD pour toutes
        les données qu&apos;une entreprise cliente saisit dans son espace, en particulier les
        données de ses salariés. L&apos;entreprise cliente en reste responsable de traitement :
        c&apos;est elle qui definit les finalités, informe ses salariés et repond a leurs
        demandes. Les conditions de cette sous-traitance figurent dans le{" "}
        <a href="/sous-traitance">contrat de sous-traitance</a>.
      </p>

      <h2>2. Données traitées</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Catégorie</th>
              <th>Données</th>
              <th>Base légale</th>
              <th>Conservation</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Compte client</td>
              <td>Nom, prénom, identifiant, e-mail, entreprise, mot de passe (chiffre)</td>
              <td>Exécution du contrat</td>
              <td>Durée du contrat + 3 ans</td>
            </tr>
            <tr>
              <td>Facturation</td>
              <td>Raison sociale, SIRET, adresse, historique d&apos;abonnement</td>
              <td>Obligation légale (art. L123-22 c. com.)</td>
              <td>10 ans</td>
            </tr>
            <tr>
              <td>Journaux de connexion</td>
              <td>Date et heure de connexion, tentatives échouées</td>
              <td>Intérêt légitime — sécurité du service</td>
              <td>12 mois</td>
            </tr>
            <tr>
              <td>Données d&apos;exploitation</td>
              <td>Tournées, colis, kilomètres, coûts, grilles tarifaires</td>
              <td>Exécution du contrat (pour le compte du client)</td>
              <td>Durée du contrat</td>
            </tr>
            <tr>
              <td>Données de salariés</td>
              <td>Identité, contrat, présences, absences, congés, éléments de rémunération</td>
              <td>Définie par l&apos;entreprise cliente, responsable de traitement</td>
              <td>Durée du contrat, puis suppression ou restitution</td>
            </tr>
            <tr>
              <td>Données de santé</td>
              <td>
                Jours d&apos;arrêt maladie déclarés, <strong>sans aucune donnée médicale</strong> :
                ni diagnostic, ni pathologie, ni document médical
              </td>
              <td>
                Art. 9.2.b RGPD — obligations de l&apos;employeur en droit du travail et de la
                sécurité sociale
              </td>
              <td>Durée du contrat, puis suppression ou restitution</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        PGM ne collecte aucune donnée de géolocalisation individuelle des salariés, n&apos;exerce
        aucune surveillance en temps réel des personnes, et ne procède à aucune prise de décision
        entièrement automatisée produisant des effets juridiques à l&apos;égard d&apos;une
        personne. Les indicateurs par chauffeur sont des indicateurs d&apos;activité destinés au
        pilotage économique ; toute décision individuelle relevé de l&apos;employeur.
      </p>

      <h2>3. Où sont hébergées les données</h2>
      <p>
        La base de données est hebergee chez {HEBERGEUR_DONNEES.nom}, en {HEBERGEUR_DONNEES.region}.
        Les données d&apos;exploitation et de ressources humaines ne quittent pas l&apos;Union
        européenne.
      </p>

      <h2>4. Sous-traitants</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Sous-traitant</th>
              <th>Rôle</th>
              <th>Données concernées</th>
              <th>Localisation et garanties</th>
            </tr>
          </thead>
          <tbody>
            {SOUS_TRAITANTS.map((s) => (
              <tr key={s.nom}>
                <td>{s.nom}</td>
                <td>{s.role}</td>
                <td>{s.donnees}</td>
                <td>
                  {s.localisation}
                  <br />
                  <span style={{ color: "#94a3b8" }}>{s.garantie}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Fonctionnalités d&apos;analyse assistée par IA</h3>
      <p>
        Les rapports d&apos;analyse sont rediges a l&apos;aide d&apos;un modele de langage tiers.
        Avant tout envoi, les identites — noms, prenoms, adresses e-mail, numeros de téléphone,
        identifiants techniques — sont remplacees par des jetons anonymes (&laquo; Chauffeur 1
        &raquo;, &laquo; Client 2 &raquo;), puis retablies a reception dans l&apos;interface.{" "}
        <strong>Aucune donnée personnelle n&apos;est transmise au fournisseur du modèle</strong> ;
        seuls des indicateurs chiffres le sont. Les données transmises ne sont pas utilisées pour
        entraîner le modèle.
      </p>

      <h2>5. Sécurité</h2>
      <ul>
        <li>Chiffrement des échanges (HTTPS) et des données au repos.</li>
        <li>Mots de passe stockés sous forme de hachage (bcrypt), jamais en clair.</li>
        <li>
          Longueur minimale de douze caractères et refus des mots de passe figurant dans une fuite
          connue.
        </li>
        <li>Blocage temporaire du compte après cinq tentatives de connexion infructueuses.</li>
        <li>Expiration automatique de la session après douze heures.</li>
        <li>Cloisonnement strict des espaces clients : chaque entreprise ne voit que ses données.</li>
        <li>Journalisation des connexions et des tentatives échouées.</li>
      </ul>

      <h2>6. Cookies et mesure d&apos;audience</h2>
      <p>
        PGM déposé uniquement les cookies strictement nécessaires au fonctionnement du service :
        un cookie de session d&apos;authentification et un cookie de protection contre la
        falsification de requêtes. Ces cookies sont exempts de consentement (art. 82 de la loi
        Informatique et Libertés). PGM n&apos;utilisé aucun cookie publicitaire ni aucun traceur
        tiers.
      </p>

      <h2>7. Vos droits</h2>
      <p>
        Vous disposez des droits d&apos;accès, de rectification, d&apos;effacement, de limitation,
        d&apos;opposition et de portabilité. Adressez votre demande a {CONTACT_DONNEES} ; une
        reponse vous sera apportee dans un délai d&apos;un mois.
      </p>
      <p>
        <strong>Salariés d&apos;une entreprise cliente :</strong> adressez votre demande à votre
        employeur, qui est responsable du traitement. Si vous nous écrivez directement, nous
        transmettrons votre demande à votre employeur et vous en informerons.
      </p>
      <p>
        Vous pouvez introduire une réclamation auprès de la Commission nationale de
        l&apos;informatique et des libertés (CNIL), 3 place de Fontenoy, TSA 80715, 75334 Paris
        Cedex 07 — www.cnil.fr.
      </p>

      <h2>8. Violation de données</h2>
      <p>
        En cas de violation de données à caractère personnel, PGM notifie l&apos;entreprise
        cliente concernée sans délai injustifié et au plus tard dans les 48 heures suivant la
        prise de connaissance de l&apos;incident, avec les éléments nécessaires à la notification
        prévue aux articles 33 et 34 du RGPD.
      </p>

      <h2>9. Contact</h2>
      <p>
        {EDITEUR.denomination} — {EDITEUR.adresse}
        <br />
        {CONTACT_DONNEES}
      </p>
    </>
  );
}
