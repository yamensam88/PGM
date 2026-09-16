import type { Metadata } from "next";
import { EDITEUR, CONTACT_DONNEES, SOUS_TRAITANTS, HEBERGEUR_DONNEES } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Politique de confidentialite | PGM",
  description: "Comment PGM traite les donnees personnelles de ses clients et de leurs salaries.",
};

export default function ConfidentialitePage() {
  return (
    <>
      <h1>Politique de confidentialite</h1>
      <p className="lede">
        Information delivree en application des articles 13 et 14 du Reglement (UE) 2016/679
        (RGPD). Ce document decrit ce que PGM fait des donnees qui lui sont confiees.
      </p>

      <h2>1. Deux roles distincts</h2>
      <p>
        PGM est <strong>responsable de traitement</strong> pour les donnees de ses propres
        clients : identite du dirigeant, coordonnees, donnees de facturation, journaux de
        connexion.
      </p>
      <p>
        PGM est <strong>sous-traitant</strong> au sens de l&apos;article 28 du RGPD pour toutes
        les donnees qu&apos;une entreprise cliente saisit dans son espace, en particulier les
        donnees de ses salaries. L&apos;entreprise cliente en reste responsable de traitement :
        c&apos;est elle qui definit les finalites, informe ses salaries et repond a leurs
        demandes. Les conditions de cette sous-traitance figurent dans le{" "}
        <a href="/sous-traitance">contrat de sous-traitance</a>.
      </p>

      <h2>2. Donnees traitees</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Categorie</th>
              <th>Donnees</th>
              <th>Base legale</th>
              <th>Conservation</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Compte client</td>
              <td>Nom, prenom, identifiant, e-mail, entreprise, mot de passe (chiffre)</td>
              <td>Execution du contrat</td>
              <td>Duree du contrat + 3 ans</td>
            </tr>
            <tr>
              <td>Facturation</td>
              <td>Raison sociale, SIRET, adresse, historique d&apos;abonnement</td>
              <td>Obligation legale (art. L123-22 c. com.)</td>
              <td>10 ans</td>
            </tr>
            <tr>
              <td>Journaux de connexion</td>
              <td>Date et heure de connexion, tentatives echouees</td>
              <td>Interet legitime — securite du service</td>
              <td>12 mois</td>
            </tr>
            <tr>
              <td>Donnees d&apos;exploitation</td>
              <td>Tournees, colis, kilometres, couts, grilles tarifaires</td>
              <td>Execution du contrat (pour le compte du client)</td>
              <td>Duree du contrat</td>
            </tr>
            <tr>
              <td>Donnees de salaries</td>
              <td>Identite, contrat, presences, absences, conges, elements de remuneration</td>
              <td>Definie par l&apos;entreprise cliente, responsable de traitement</td>
              <td>Duree du contrat, puis suppression ou restitution</td>
            </tr>
            <tr>
              <td>Donnees de sante</td>
              <td>
                Jours d&apos;arret maladie declares, <strong>sans aucune donnee medicale</strong> :
                ni diagnostic, ni pathologie, ni document medical
              </td>
              <td>
                Art. 9.2.b RGPD — obligations de l&apos;employeur en droit du travail et de la
                securite sociale
              </td>
              <td>Duree du contrat, puis suppression ou restitution</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        PGM ne collecte aucune donnee de geolocalisation individuelle des salaries, n&apos;exerce
        aucune surveillance en temps reel des personnes, et ne procede a aucune prise de decision
        entierement automatisee produisant des effets juridiques a l&apos;egard d&apos;une
        personne. Les indicateurs par chauffeur sont des indicateurs d&apos;activite destines au
        pilotage economique ; toute decision individuelle releve de l&apos;employeur.
      </p>

      <h2>3. Ou sont hebergees les donnees</h2>
      <p>
        La base de donnees est hebergee chez {HEBERGEUR_DONNEES.nom}, en {HEBERGEUR_DONNEES.region}.
        Les donnees d&apos;exploitation et de ressources humaines ne quittent pas l&apos;Union
        europeenne.
      </p>

      <h2>4. Sous-traitants</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Sous-traitant</th>
              <th>Role</th>
              <th>Donnees concernees</th>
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

      <h3>Fonctionnalites d&apos;analyse assistee par IA</h3>
      <p>
        Les rapports d&apos;analyse sont rediges a l&apos;aide d&apos;un modele de langage tiers.
        Avant tout envoi, les identites — noms, prenoms, adresses e-mail, numeros de telephone,
        identifiants techniques — sont remplacees par des jetons anonymes (&laquo; Chauffeur 1
        &raquo;, &laquo; Client 2 &raquo;), puis retablies a reception dans l&apos;interface.{" "}
        <strong>Aucune donnee personnelle n&apos;est transmise au fournisseur du modele</strong> ;
        seuls des indicateurs chiffres le sont. Les donnees transmises ne sont pas utilisees pour
        entrainer le modele.
      </p>

      <h2>5. Securite</h2>
      <ul>
        <li>Chiffrement des echanges (HTTPS) et des donnees au repos.</li>
        <li>Mots de passe stockes sous forme de hachage (bcrypt), jamais en clair.</li>
        <li>
          Longueur minimale de douze caracteres et refus des mots de passe figurant dans une fuite
          connue.
        </li>
        <li>Blocage temporaire du compte apres cinq tentatives de connexion infructueuses.</li>
        <li>Expiration automatique de la session apres douze heures.</li>
        <li>Cloisonnement strict des espaces clients : chaque entreprise ne voit que ses donnees.</li>
        <li>Journalisation des connexions et des tentatives echouees.</li>
      </ul>

      <h2>6. Cookies et mesure d&apos;audience</h2>
      <p>
        PGM depose uniquement les cookies strictement necessaires au fonctionnement du service :
        un cookie de session d&apos;authentification et un cookie de protection contre la
        falsification de requetes. Ces cookies sont exempts de consentement (art. 82 de la loi
        Informatique et Libertes). PGM n&apos;utilise aucun cookie publicitaire ni aucun traceur
        tiers.
      </p>

      <h2>7. Vos droits</h2>
      <p>
        Vous disposez des droits d&apos;acces, de rectification, d&apos;effacement, de limitation,
        d&apos;opposition et de portabilite. Adressez votre demande a {CONTACT_DONNEES} ; une
        reponse vous sera apportee dans un delai d&apos;un mois.
      </p>
      <p>
        <strong>Salaries d&apos;une entreprise cliente :</strong> adressez votre demande a votre
        employeur, qui est responsable du traitement. Si vous nous ecrivez directement, nous
        transmettrons votre demande a votre employeur et vous en informerons.
      </p>
      <p>
        Vous pouvez introduire une reclamation aupres de la Commission nationale de
        l&apos;informatique et des libertes (CNIL), 3 place de Fontenoy, TSA 80715, 75334 Paris
        Cedex 07 — www.cnil.fr.
      </p>

      <h2>8. Violation de donnees</h2>
      <p>
        En cas de violation de donnees a caractere personnel, PGM notifie l&apos;entreprise
        cliente concernee sans delai injustifie et au plus tard dans les 48 heures suivant la
        prise de connaissance de l&apos;incident, avec les elements necessaires a la notification
        prevue aux articles 33 et 34 du RGPD.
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
