import type { Metadata } from "next";
import { EDITEUR } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Conditions generales | PGM",
  description: "Conditions generales d'abonnement au service PGM.",
};

export default function CgvPage() {
  return (
    <>
      <h1>Conditions generales d&apos;abonnement</h1>
      <p className="lede">
        Applicables entre {EDITEUR.denomination} (&laquo; PGM &raquo;) et toute entreprise
        souscrivant un abonnement (&laquo; le Client &raquo;). Le service est reserve aux
        professionnels ; il n&apos;est pas propose aux consommateurs.
      </p>

      <h2>1. Objet</h2>
      <p>
        PGM met a disposition du Client, en mode logiciel en tant que service, une application de
        pilotage economique de l&apos;activite de transport et de livraison : calcul du cout de
        revient et de la marge, simulation de rentabilite de contrat, suivi d&apos;exploitation et
        gestion administrative du personnel.
      </p>

      <h2>2. Souscription et periode d&apos;essai</h2>
      <p>
        La creation d&apos;un espace ouvre une periode d&apos;essai gratuite de sept (7) jours,
        sans saisie de moyen de paiement. A son terme, l&apos;acces est suspendu a defaut de
        souscription d&apos;un abonnement payant. Les donnees saisies pendant l&apos;essai sont
        conservees trente (30) jours, puis supprimees.
      </p>

      <h2>3. Offres et prix</h2>
      <p>
        Les offres et leurs prix sont ceux affiches sur le site au jour de la souscription. Les
        prix sont exprimes en euros hors taxes ; la TVA au taux en vigueur s&apos;y ajoute.
      </p>
      <p>
        L&apos;offre applicable depend du nombre de vehicules actifs declares par le Client.{" "}
        <strong>
          Le franchissement d&apos;un palier n&apos;entraine aucun changement automatique
          d&apos;offre ni d&apos;augmentation automatique du prix.
        </strong>{" "}
        PGM en informe le Client, qui choisit de passer a l&apos;offre superieure ou de resilier.
        Toute modification tarifaire est notifiee au moins trente (30) jours a l&apos;avance ; le
        Client peut alors resilier sans frais avant sa prise d&apos;effet.
      </p>

      <h2>4. Paiement</h2>
      <p>
        L&apos;abonnement est payable d&apos;avance, mensuellement ou annuellement selon la
        periodicite choisie, par prelevement via le prestataire de paiement Stripe. PGM ne
        collecte ni ne conserve aucune donnee de carte bancaire.
      </p>
      <p>
        En cas d&apos;echec de paiement, PGM en informe le Client, qui dispose de quinze (15)
        jours pour regulariser. A defaut, l&apos;acces est suspendu. Conformement aux articles
        L441-10 et D441-5 du code de commerce, tout retard de paiement entre professionnels donne
        lieu a des penalites au taux de refinancement de la Banque centrale europeenne majore de
        dix points, ainsi qu&apos;a une indemnite forfaitaire de recouvrement de 40 euros.
      </p>

      <h2>5. Duree et resiliation</h2>
      <p>
        L&apos;abonnement est souscrit pour la periodicite choisie et se renouvelle tacitement.
        Le Client peut y mettre fin a tout moment depuis son espace ; la resiliation prend effet
        au terme de la periode en cours, sans remboursement au prorata. Aucune duree
        d&apos;engagement minimale n&apos;est imposee.
      </p>
      <p>
        PGM peut suspendre ou resilier l&apos;acces en cas de manquement grave du Client, apres
        mise en demeure restee sans effet pendant quinze (15) jours, sauf atteinte a la securite
        du service justifiant une suspension immediate.
      </p>

      <h2>6. Obligations du Client</h2>
      <ul>
        <li>
          Fournir des donnees exactes. La pertinence des calculs depend directement de la qualite
          et de l&apos;exhaustivite des donnees saisies et des parametres de cout configures.
        </li>
        <li>Preserver la confidentialite des identifiants et signaler tout acces non autorise.</li>
        <li>
          Informer ses salaries du traitement de leurs donnees et recueillir, le cas echeant, les
          autorisations requises, le Client etant responsable de traitement.
        </li>
        <li>
          N&apos;utiliser les fonctions de recuperation de donnees depuis les portails de donneurs
          d&apos;ordre que pour ses propres comptes et dans le respect des conditions
          d&apos;utilisation de ces portails.
        </li>
      </ul>

      <h2>7. Nature du service et limites</h2>
      <p>
        PGM est un outil d&apos;aide a la decision. Les couts de revient, marges, seuils de
        rentabilite, prix au point mort et recommandations produits sont des estimations calculees
        a partir des donnees et parametres fournis par le Client.
      </p>
      <p>
        <strong>
          Ils ne constituent ni un document comptable, ni un bulletin de paie, ni un conseil
          comptable, fiscal, juridique ou social.
        </strong>{" "}
        Ils ne dispensent pas le Client de faire etablir et verifier ses comptes et ses
        obligations sociales par les professionnels competents. Le Client demeure seul decideur
        des suites donnees aux indications du service, notamment en matiere de tarification, de
        signature de contrat et de gestion de son personnel.
      </p>

      <h2>8. Disponibilite</h2>
      <p>
        PGM met en oeuvre les moyens raisonnables pour assurer la disponibilite du service, hors
        operations de maintenance planifiee annoncees a l&apos;avance et hors indisponibilites
        imputables a un tiers, au reseau internet ou a un cas de force majeure. Aucun engagement
        de niveau de service chiffre n&apos;est souscrit sur les offres Starter et Pro ; un tel
        engagement peut etre convenu par contrat distinct sur l&apos;offre Business.
      </p>

      <h2>9. Responsabilite</h2>
      <p>
        La responsabilite de PGM ne peut etre engagee qu&apos;en cas de faute prouvee et pour les
        seuls dommages directs. Sont exclus les dommages indirects, notamment la perte de chiffre
        d&apos;affaires, la perte de marge, la perte d&apos;un appel d&apos;offres, l&apos;atteinte
        a l&apos;image et les consequences d&apos;une decision de gestion prise par le Client.
      </p>
      <p>
        En tout etat de cause, la responsabilite totale de PGM, toutes causes confondues, est
        plafonnee au montant hors taxes des sommes effectivement versees par le Client au cours
        des douze (12) mois precedant le fait generateur.
      </p>
      <p>
        Ces limitations ne s&apos;appliquent ni en cas de dol, ni en cas de faute lourde, ni dans
        les cas ou la loi les ecarte.
      </p>

      <h2>10. Donnees du Client et reversibilite</h2>
      <p>
        Les donnees saisies par le Client demeurent sa propriete. PGM ne les exploite a aucune fin
        commerciale et ne les cede a aucun tiers.
      </p>
      <p>
        Le Client peut exporter ses donnees a tout moment depuis son espace, dans un format
        structure et lisible par machine. A la resiliation, les donnees restent exportables
        pendant trente (30) jours, puis sont supprimees de facon definitive, sauf obligation
        legale de conservation.
      </p>
      <p>
        Le traitement des donnees a caractere personnel est regi par le{" "}
        <a href="/sous-traitance">contrat de sous-traitance</a>, qui fait partie integrante des
        presentes.
      </p>

      <h2>11. Propriete intellectuelle</h2>
      <p>
        PGM concede au Client un droit d&apos;usage personnel, non exclusif et non cessible du
        service, pour la duree de l&apos;abonnement. Aucun droit de propriete intellectuelle
        n&apos;est transfere. Le Client s&apos;interdit de decompiler le service, d&apos;en
        extraire les methodes de calcul ou d&apos;en developper un equivalent a partir de son
        acces.
      </p>

      <h2>12. Confidentialite</h2>
      <p>
        Chaque partie s&apos;engage a ne pas divulguer les informations confidentielles de
        l&apos;autre, pendant la duree du contrat et trois (3) ans apres son terme. Les grilles
        tarifaires, couts de revient et marges du Client sont expressement couverts par cet
        engagement.
      </p>

      <h2>13. Modification des presentes</h2>
      <p>
        PGM peut modifier les presentes conditions. Toute modification substantielle est notifiee
        trente (30) jours avant sa prise d&apos;effet ; le Client peut resilier sans frais dans ce
        delai.
      </p>

      <h2>14. Droit applicable et juridiction</h2>
      <p>
        Les presentes sont soumises au droit francais. A defaut de resolution amiable, tout litige
        releve de la competence exclusive du tribunal de commerce du ressort du siege social de
        PGM.
      </p>

      <h2>15. Contact</h2>
      <p>
        {EDITEUR.denomination} — {EDITEUR.adresse}
        <br />
        {EDITEUR.email}
      </p>
    </>
  );
}
