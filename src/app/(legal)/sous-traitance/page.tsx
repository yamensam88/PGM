import type { Metadata } from "next";
import { EDITEUR, CONTACT_DONNEES, SOUS_TRAITANTS } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Contrat de sous-traitance (RGPD) | PGM",
  description: "Accord de traitement des donnees entre PGM et ses entreprises clientes, au sens de l'article 28 du RGPD.",
};

export default function SousTraitancePage() {
  return (
    <>
      <h1>Contrat de sous-traitance</h1>
      <p className="lede">
        Accord de traitement des donnees a caractere personnel conclu en application de
        l&apos;article 28 du Reglement (UE) 2016/679, entre {EDITEUR.denomination}{" "}
        (&laquo; le Sous-traitant &raquo;) et l&apos;entreprise cliente (&laquo; le Responsable de
        traitement &raquo;). Il fait partie integrante des conditions generales.
      </p>

      <h2>1. Objet et repartition des roles</h2>
      <p>
        Le Responsable de traitement determine les finalites et les moyens du traitement des
        donnees de ses salaries et de son activite. Le Sous-traitant les traite exclusivement pour
        le compte du Responsable de traitement, aux fins de fourniture du service PGM, et
        uniquement sur instruction documentee de celui-ci — la souscription et l&apos;usage du
        service valant instruction.
      </p>

      <h2>2. Traitements confies</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Element</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Finalites</td>
              <td>
                Calcul du cout de revient et de la marge, simulation de rentabilite de contrat,
                suivi d&apos;exploitation, gestion administrative du personnel (presences,
                absences, conges, elements de remuneration)
              </td>
            </tr>
            <tr>
              <td>Personnes concernees</td>
              <td>Salaries et sous-traitants du Responsable de traitement, ses contacts clients</td>
            </tr>
            <tr>
              <td>Categories de donnees</td>
              <td>
                Identite, coordonnees professionnelles, donnees contractuelles et de
                remuneration, temps de presence et d&apos;absence, activite de livraison
              </td>
            </tr>
            <tr>
              <td>Categories particulieres</td>
              <td>
                Jours d&apos;arret maladie declares, a l&apos;exclusion de toute donnee medicale
                (art. 9.2.b RGPD — obligations de l&apos;employeur en droit du travail)
              </td>
            </tr>
            <tr>
              <td>Duree</td>
              <td>Duree de l&apos;abonnement, puis restitution ou suppression (article 8)</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>3. Engagements du Sous-traitant</h2>
      <ul>
        <li>Ne traiter les donnees que sur instruction documentee du Responsable de traitement.</li>
        <li>
          N&apos;utiliser les donnees du Responsable de traitement a aucune fin propre, ne les
          revendre a aucun tiers et ne pas les mutualiser entre clients.
        </li>
        <li>
          Garantir la confidentialite : seules les personnes habilitees, tenues a une obligation
          de confidentialite, accedent aux donnees.
        </li>
        <li>Mettre en oeuvre les mesures de securite decrites a l&apos;article 5.</li>
        <li>
          Assister le Responsable de traitement dans le respect de ses propres obligations :
          reponse aux demandes d&apos;exercice de droits, analyse d&apos;impact, notification de
          violation.
        </li>
        <li>
          Tenir un registre des categories de traitements effectues pour le compte du Responsable
          de traitement et le mettre a sa disposition sur demande.
        </li>
      </ul>

      <h2>4. Sous-traitants ulterieurs</h2>
      <p>
        Le Responsable de traitement autorise de maniere generale le recours aux sous-traitants
        ulterieurs listes ci-dessous. Toute adjonction ou remplacement est notifie au moins trente
        (30) jours a l&apos;avance ; le Responsable de traitement peut s&apos;y opposer pour un
        motif legitime et, en cas de desaccord persistant, resilier sans frais.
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
        Les donnees d&apos;exploitation et de ressources humaines sont stockees exclusivement au
        sein de l&apos;Union europeenne. Aucune donnee personnelle n&apos;est transmise au
        fournisseur du modele de langage : les identites sont pseudonymisees avant tout envoi et
        retablies a reception.
      </p>

      <h2>5. Mesures de securite</h2>
      <ul>
        <li>Chiffrement des communications (TLS) et des donnees au repos.</li>
        <li>Cloisonnement logique strict des espaces clients.</li>
        <li>Hachage des mots de passe (bcrypt), longueur minimale de douze caracteres et refus des mots de passe compromis.</li>
        <li>Limitation des tentatives de connexion et expiration automatique des sessions.</li>
        <li>Gestion des habilitations par role (Direction, Exploitation, Ressources humaines, Chauffeur).</li>
        <li>Journalisation des connexions et des tentatives infructueuses.</li>
        <li>Sauvegardes regulieres de la base de donnees.</li>
      </ul>

      <h2>6. Violation de donnees</h2>
      <p>
        Le Sous-traitant notifie au Responsable de traitement toute violation de donnees a
        caractere personnel sans delai injustifie et au plus tard dans les 48 heures suivant sa
        prise de connaissance, en lui communiquant la nature de la violation, les categories et le
        nombre approximatif de personnes concernees, les consequences probables et les mesures
        prises.
      </p>

      <h2>7. Droits des personnes</h2>
      <p>
        Les demandes d&apos;exercice de droits emanant de salaries sont adressees au Responsable
        de traitement. Si une telle demande parvient directement au Sous-traitant, celui-ci la
        transmet sans delai et en informe la personne concernee. Le Sous-traitant fournit au
        Responsable de traitement les moyens techniques necessaires (acces, export, rectification,
        suppression) pour y repondre.
      </p>

      <h2>8. Sort des donnees en fin de contrat</h2>
      <p>
        A la fin de la prestation, le Responsable de traitement dispose de trente (30) jours pour
        exporter ses donnees dans un format structure et lisible par machine. A l&apos;expiration
        de ce delai, le Sous-traitant supprime les donnees ainsi que les copies existantes, sauf
        obligation legale de conservation, et en atteste sur demande.
      </p>

      <h2>9. Audit</h2>
      <p>
        Le Sous-traitant met a disposition du Responsable de traitement les informations
        necessaires pour demontrer le respect des obligations de l&apos;article 28 et permet la
        realisation d&apos;audits, une fois par an, moyennant un preavis raisonnable et dans des
        conditions preservant la securite des autres clients.
      </p>

      <h2>10. Contact</h2>
      <p>
        {EDITEUR.denomination} — {CONTACT_DONNEES}
      </p>
    </>
  );
}
