import type { Metadata } from "next";
import { EDITEUR } from "@/lib/legal";
import { TRIAL_DURATION_DAYS, joursEnLettres } from "@/lib/plans";

export const metadata: Metadata = {
  title: "Conditions générales | PGM",
  description: "Conditions générales d'abonnement au service PGM.",
};

export default function CgvPage() {
  return (
    <>
      <h1>Conditions générales d&apos;abonnement</h1>
      <p className="lede">
        Applicables entre {EDITEUR.denomination} (&laquo; PGM &raquo;) et toute entreprise
        souscrivant un abonnement (&laquo; le Client &raquo;). Le service est réservé aux
        professionnels ; il n&apos;est pas proposé aux consommateurs.
      </p>

      <h2>1. Objet</h2>
      <p>
        PGM met à disposition du Client, en mode logiciel en tant que service, une application de
        pilotage économique de l&apos;activité de transport et de livraison : calcul du coût de
        revient et de la marge, simulation de rentabilité de contrat, suivi d&apos;exploitation et
        gestion administrative du personnel.
      </p>

      <h2>2. Souscription et période d&apos;essai</h2>
      <p>
        La création d&apos;un espace ouvre une période d&apos;essai gratuite de{" "}
        {joursEnLettres()} ({TRIAL_DURATION_DAYS}) jours, sans saisie de moyen de paiement. À son terme, l&apos;accès est suspendu à défaut de
        souscription d&apos;un abonnement payant. Les données saisies pendant l&apos;essai sont
        conservées trente (30) jours, puis supprimées.
      </p>

      <h2>3. Offre et prix</h2>
      <p>
        PGM est proposé sous la forme d&apos;une offre unique, incluant l&apos;ensemble des
        fonctions du service. Les prix sont exprimés en euros hors taxes ; la TVA au taux en
        vigueur s&apos;y ajoute. Ils sont ceux affichés sur le site au jour de la souscription.
      </p>
      <p>
        L&apos;abonnement est facturé <strong>par véhicule actif</strong>, selon un barème
        dégressif par tranche :
      </p>
      <ul>
        <li>du 1<sup>er</sup> au 5<sup>e</sup> véhicule : 29 € par véhicule et par mois ;</li>
        <li>du 6<sup>e</sup> au 15<sup>e</sup> véhicule : 22 € par véhicule et par mois ;</li>
        <li>à partir du 16<sup>e</sup> véhicule : 16 € par véhicule et par mois.</li>
      </ul>
      <p>
        <strong>
          Le barème s&apos;applique par tranche : l&apos;ajout d&apos;un véhicule ne modifie
          jamais le prix des véhicules déjà facturés.
        </strong>{" "}
        Le nombre de véhicules facturés est celui des véhicules déclarés actifs dans l&apos;espace
        du Client. Toute variation de ce nombre est répercutée sur la facturation, au prorata de
        la période en cours. Un véhicule au minimum est facturé.
      </p>
      <p>
        En cas de souscription annuelle, le montant correspond à dix mois de l&apos;abonnement
        mensuel, soit deux mois offerts (environ 17 % de remise).
      </p>
      <p>
        Toute modification du barème est notifiée au moins trente (30) jours à l&apos;avance ; le
        Client peut alors résilier sans frais avant sa prise d&apos;effet. La variation du nombre
        de véhicules du Client ne constitue pas une modification tarifaire.
      </p>

      <h2>4. Paiement</h2>
      <p>
        L&apos;abonnement est payable d&apos;avance, mensuellement ou annuellement selon la
        périodicité choisie, par prélèvement via le prestataire de paiement Stripe. PGM ne
        collecte ni ne conserve aucune donnée de carte bancaire.
      </p>
      <p>
        En cas d&apos;échec de paiement, PGM en informe le Client, qui dispose de quinze (15)
        jours pour régulariser. À défaut, l&apos;accès est suspendu. Conformément aux articles
        L441-10 et D441-5 du code de commerce, tout retard de paiement entre professionnels donne
        lieu à des pénalités au taux de refinancement de la Banque centrale européenne majoré de
        dix points, ainsi qu&apos;à une indemnité forfaitaire de recouvrement de 40 euros.
      </p>

      <h2>5. Durée et résiliation</h2>
      <p>
        L&apos;abonnement est souscrit pour la périodicité choisie et se renouvelle tacitement.
        Le Client peut y mettre fin à tout moment depuis son espace ; la résiliation prend effet
        au terme de la période en cours, sans remboursement au prorata. Aucune durée
        d&apos;engagement minimale n&apos;est imposée.
      </p>
      <p>
        PGM peut suspendre ou résilier l&apos;accès en cas de manquement grave du Client, après
        mise en demeure restée sans effet pendant quinze (15) jours, sauf atteinte à la sécurité
        du service justifiant une suspension immédiate.
      </p>

      <h2>6. Obligations du Client</h2>
      <ul>
        <li>
          Fournir des données exactes. La pertinence des calculs dépend directement de la qualité
          et de l&apos;exhaustivité des données saisies et des paramètres de coût configurés.
        </li>
        <li>Préserver la confidentialité des identifiants et signaler tout accès non autorisé.</li>
        <li>
          Informer ses salariés du traitement de leurs données et recueillir, le cas échéant, les
          autorisations requises, le Client étant responsable de traitement.
        </li>
        <li>
          N&apos;utiliser les fonctions de récupération de données depuis les portails de donneurs
          d&apos;ordre que pour ses propres comptes et dans le respect des conditions
          d&apos;utilisation de ces portails.
        </li>
      </ul>

      <h2>7. Nature du service et limites</h2>
      <p>
        PGM est un outil d&apos;aide à la décision. Les coûts de revient, marges, seuils de
        rentabilité, prix au point mort et recommandations produits sont des estimations calculées
        à partir des données et paramètres fournis par le Client.
      </p>
      <p>
        <strong>
          Ils ne constituent ni un document comptable, ni un bulletin de paie, ni un conseil
          comptable, fiscal, juridique ou social.
        </strong>{" "}
        Ils ne dispensent pas le Client de faire établir et vérifier ses comptes et ses
        obligations sociales par les professionnels compétents. Le Client demeure seul décideur
        des suites données aux indications du service, notamment en matière de tarification, de
        signature de contrat et de gestion de son personnel.
      </p>

      <h2>8. Disponibilité</h2>
      <p>
        PGM met en œuvre les moyens raisonnables pour assurer la disponibilité du service, hors
        opérations de maintenance planifiée annoncées à l&apos;avance et hors indisponibilités
        imputables à un tiers, au réseau internet ou à un cas de force majeure. Aucun engagement
        de niveau de service chiffré n&apos;est souscrit au titre de l&apos;abonnement ; un tel
        engagement peut être convenu par contrat distinct.
      </p>

      <h2>9. Responsabilité</h2>
      <p>
        La responsabilité de PGM ne peut être engagée qu&apos;en cas de faute prouvée et pour les
        seuls dommages directs. Sont exclus les dommages indirects, notamment la perte de chiffre
        d&apos;affaires, la perte de marge, la perte d&apos;un appel d&apos;offres, l&apos;atteinte
        à l&apos;image et les conséquences d&apos;une décision de gestion prise par le Client.
      </p>
      <p>
        En tout état de cause, la responsabilité totale de PGM, toutes causes confondues, est
        plafonnée au montant hors taxes des sommes effectivement versées par le Client au cours
        des douze (12) mois précédant le fait générateur.
      </p>
      <p>
        Ces limitations ne s&apos;appliquent ni en cas de dol, ni en cas de faute lourde, ni dans
        les cas où la loi les écarte.
      </p>

      <h2>10. Données du Client et réversibilité</h2>
      <p>
        Les données saisies par le Client demeurent sa propriété. PGM ne les exploite à aucune fin
        commerciale et ne les cède à aucun tiers.
      </p>
      <p>
        Le Client peut exporter ses données à tout moment depuis son espace, dans un format
        structuré et lisible par machine. À la résiliation, les données restent exportables
        pendant trente (30) jours, puis sont supprimées de façon définitive, sauf obligation
        légale de conservation.
      </p>
      <p>
        Le traitement des données à caractère personnel est régi par le{" "}
        <a href="/sous-traitance">contrat de sous-traitance</a>, qui fait partie intégrante des
        présentes.
      </p>

      <h2>11. Propriété intellectuelle</h2>
      <p>
        PGM concède au Client un droit d&apos;usage personnel, non exclusif et non cessible du
        service, pour la durée de l&apos;abonnement. Aucun droit de propriété intellectuelle
        n&apos;est transféré. Le Client s&apos;interdit de décompiler le service, d&apos;en
        extraire les méthodes de calcul ou d&apos;en développer un équivalent à partir de son
        accès.
      </p>

      <h2>12. Confidentialité</h2>
      <p>
        Chaque partie s&apos;engage à ne pas divulguer les informations confidentielles de
        l&apos;autre, pendant la durée du contrat et trois (3) ans après son terme. Les grilles
        tarifaires, coûts de revient et marges du Client sont expressément couverts par cet
        engagement.
      </p>

      <h2>13. Modification des présentes</h2>
      <p>
        PGM peut modifier les présentes conditions. Toute modification substantielle est notifiée
        trente (30) jours avant sa prise d&apos;effet ; le Client peut résilier sans frais dans ce
        délai.
      </p>

      <h2>14. Droit applicable et juridiction</h2>
      <p>
        Les présentes sont soumises au droit français. À défaut de résolution amiable, tout litige
        relève de la compétence exclusive du tribunal de commerce du ressort du siège social de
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
