import type { Metadata } from "next";
import { EDITEUR, CONTACT_DONNEES, SOUS_TRAITANTS } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Contrat de sous-traitance (RGPD) | PGM",
  description: "Accord de traitement des données entre PGM et ses entreprises clientes, au sens de l'article 28 du RGPD.",
};

export default function SousTraitancePage() {
  return (
    <>
      <h1>Contrat de sous-traitance</h1>
      <p className="lede">
        Accord de traitement des données a caractère personnel conclu en application de
        l&apos;article 28 du Règlement (UE) 2016/679, entre {EDITEUR.denomination}{" "}
        (&laquo; le Sous-traitant &raquo;) et l&apos;entreprise cliente (&laquo; le Responsable de
        traitement &raquo;). Il fait partie integrante des conditions générales.
      </p>

      <h2>1. Objet et répartition des rôles</h2>
      <p>
        Le Responsable de traitement déterminé les finalités et les moyens du traitement des
        données de ses salariés et de son activité. Le Sous-traitant les traite exclusivement pour
        le compte du Responsable de traitement, aux fins de fourniture du service PGM, et
        uniquement sur instruction documentée de celui-ci — la souscription et l&apos;usage du
        service valant instruction.
      </p>

      <h2>2. Traitements confiés</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Élément</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Finalités</td>
              <td>
                Calcul du coût de revient et de la marge, simulation de rentabilité de contrat,
                suivi d&apos;exploitation, gestion administrative du personnel (présences,
                absences, congés, éléments de rémunération)
              </td>
            </tr>
            <tr>
              <td>Personnes concernées</td>
              <td>Salariés et sous-traitants du Responsable de traitement, ses contacts clients</td>
            </tr>
            <tr>
              <td>Catégories de données</td>
              <td>
                Identité, coordonnées professionnelles, données contractuelles et de
                rémunération, temps de présence et d&apos;absence, activité de livraison
              </td>
            </tr>
            <tr>
              <td>Catégories particulières</td>
              <td>
                Jours d&apos;arrêt maladie déclarés, à l&apos;exclusion de toute donnée médicale
                (art. 9.2.b RGPD — obligations de l&apos;employeur en droit du travail)
              </td>
            </tr>
            <tr>
              <td>Durée</td>
              <td>Durée de l&apos;abonnement, puis restitution ou suppression (article 8)</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>3. Engagements du Sous-traitant</h2>
      <ul>
        <li>Ne traiter les données que sur instruction documentée du Responsable de traitement.</li>
        <li>
          N&apos;utiliser les données du Responsable de traitement à aucune fin propre, ne les
          revendre à aucun tiers et ne pas les mutualiser entre clients.
        </li>
        <li>
          Garantir la confidentialité : seules les personnes habilitées, tenues à une obligation
          de confidentialité, accèdent aux données.
        </li>
        <li>Mettre en œuvre les mesures de sécurité décrites à l&apos;article 5.</li>
        <li>
          Assister le Responsable de traitement dans le respect de ses propres obligations :
          réponse aux demandes d&apos;exercice de droits, analyse d&apos;impact, notification de
          violation.
        </li>
        <li>
          Tenir un registre des catégories de traitements effectués pour le compte du Responsable
          de traitement et le mettre à sa disposition sur demande.
        </li>
      </ul>

      <h2>4. Sous-traitants ultérieurs</h2>
      <p>
        Le Responsable de traitement autorisé de manière générale le recours aux sous-traitants
        ultérieurs listes ci-dessous. Toute adjonction ou remplacement est notifié au moins trente
        (30) jours à l&apos;avance ; le Responsable de traitement peut s&apos;y opposer pour un
        motif légitime et, en cas de désaccord persistant, résilier sans frais.
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Sous-traitant</th>
              <th>Prestation</th>
              <th>Localisation</th>
              <th>Garanties</th>
            </tr>
          </thead>
          <tbody>
            {SOUS_TRAITANTS.map((s) => (
              <tr key={s.nom}>
                <td>{s.nom}</td>
                <td>{s.role}</td>
                <td>{s.localisation}</td>
                <td>{s.garantie}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Les données d&apos;exploitation et de ressources humaines sont stockées exclusivement au
        sein de l&apos;Union européenne. Aucune donnée personnelle n&apos;est transmise au
        fournisseur du modèle de langage : les identités sont pseudonymisées avant tout envoi et
        rétablies à réception.
      </p>

      <h2>5. Mesures de sécurité</h2>
      <ul>
        <li>Chiffrement des communications (TLS) et des données au repos.</li>
        <li>Cloisonnement logique strict des espaces clients.</li>
        <li>Hachage des mots de passe (bcrypt), longueur minimale de douze caractères et refus des mots de passe compromis.</li>
        <li>Limitation des tentatives de connexion et expiration automatique des sessions.</li>
        <li>Gestion des habilitations par rôle (Direction, Exploitation, Ressources humaines, Chauffeur).</li>
        <li>Journalisation des connexions et des tentatives infructueuses.</li>
        <li>Sauvegardes régulières de la base de données.</li>
      </ul>

      <h2>6. Violation de données</h2>
      <p>
        Le Sous-traitant notifie au Responsable de traitement toute violation de données à
        caractère personnel sans délai injustifié et au plus tard dans les 48 heures suivant sa
        prise de connaissance, en lui communiquant la nature de la violation, les catégories et le
        nombre approximatif de personnes concernées, les conséquences probables et les mesures
        prises.
      </p>

      <h2>7. Droits des personnes</h2>
      <p>
        Les demandes d&apos;exercice de droits émanant de salariés sont adressées au Responsable
        de traitement. Si une telle demande parvient directement au Sous-traitant, celui-ci la
        transmet sans délai et en informe la personne concernée. Le Sous-traitant fournit au
        Responsable de traitement les moyens techniques nécessaires (accès, export, rectification,
        suppression) pour y répondre.
      </p>

      <h2>8. Sort des données en fin de contrat</h2>
      <p>
        A la fin de la prestation, le Responsable de traitement dispose de trente (30) jours pour
        exporter ses données dans un format structure et lisible par machine. A l&apos;expiration
        de ce délai, le Sous-traitant supprime les données ainsi que les copies existantes, sauf
        obligation légale de conservation, et en atteste sur demande.
      </p>

      <h2>9. Audit</h2>
      <p>
        Le Sous-traitant met à disposition du Responsable de traitement les informations
        nécessaires pour démontrer le respect des obligations de l&apos;article 28 et permet la
        réalisation d&apos;audits, une fois par an, moyennant un préavis raisonnable et dans des
        conditions préservant la sécurité des autres clients.
      </p>

      <h2>10. Contact</h2>
      <p>
        {EDITEUR.denomination} — {CONTACT_DONNEES}
      </p>
    </>
  );
}
