import type { Metadata } from "next";
import { EDITEUR, HEBERGEUR, HEBERGEUR_DONNEES } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Mentions légales | PGM",
  description: "Informations légales relatives a l'éditeur du service PGM.",
};

export default function MentionsLegalesPage() {
  return (
    <>
      <h1>Mentions légales</h1>
      <p className="lede">
        Informations publiées en application de l&apos;article 6-III de la loi n° 2004-575 du
        21 juin 2004 pour la confiance dans l&apos;économie numérique.
      </p>

      <h2>Éditeur du service</h2>
      <dl>
        <dt>Dénomination sociale</dt>
        <dd>{EDITEUR.denomination}</dd>
        <dt>Forme juridique</dt>
        <dd>{EDITEUR.formeJuridique}</dd>
        <dt>Capital social</dt>
        <dd>{EDITEUR.capitalSocial}</dd>
        <dt>Siège social</dt>
        <dd>{EDITEUR.adresse}</dd>
        <dt>Immatriculation</dt>
        <dd>{EDITEUR.rcs} — SIREN {EDITEUR.siren}</dd>
        <dt>TVA intracommunautaire</dt>
        <dd>{EDITEUR.tvaIntracom}</dd>
        <dt>Directeur de la publication</dt>
        <dd>{EDITEUR.directeurPublication}</dd>
        <dt>Contact</dt>
        <dd>
          {EDITEUR.email}
          {EDITEUR.telephone ? ` — ${EDITEUR.telephone}` : ""}
        </dd>
      </dl>

      <h2>Hébergement de l&apos;application</h2>
      <dl>
        <dt>Hébergeur</dt>
        <dd>
          {HEBERGEUR.nom} — {HEBERGEUR.adresse} ({HEBERGEUR.site})
        </dd>
        <dt>Région d&apos;exécution</dt>
        <dd>{HEBERGEUR.region}</dd>
        <dt>Hébergement de la base de données</dt>
        <dd>
          {HEBERGEUR_DONNEES.nom} — {HEBERGEUR_DONNEES.region}
        </dd>
      </dl>

      <h2>Propriété intellectuelle</h2>
      <p>
        L&apos;ensemble des éléments composant le service PGM — code, interfaces, méthodes de
        calcul, textes, graphismes et marques — est la propriété exclusive de l&apos;éditeur ou
        fait l&apos;objet d&apos;une licence à son profit. Toute reproduction, représentation,
        adaptation ou extraction, totale ou partielle, sans autorisation écrite préalable est
        interdite.
      </p>
      <p>
        Les données saisies par un client dans son espace demeurent la propriété pleine et
        entière de ce client. L&apos;éditeur ne s&apos;en réservé aucun droit d&apos;exploitation
        commerciale et ne les revend à aucun tiers.
      </p>

      <h2>Responsabilité</h2>
      <p>
        PGM est un outil d&apos;aide à la décision. Les coûts de revient, marges, seuils de
        rentabilité et recommandations qu&apos;il produit sont calculés à partir des données
        saisies par le client et des paramètres qu&apos;il configure. Ils ne constituent ni un
        document comptable, ni un conseil comptable, juridique, social ou fiscal, et ne se
        substituent pas à l&apos;avis d&apos;un expert-comptable, d&apos;un avocat ou d&apos;un
        conseil en droit social.
      </p>

      <h2>Signalement d&apos;un contenu ou d&apos;une faille</h2>
      <p>
        Tout signalement, y compris la declaration responsable d&apos;une vulnerabilite de
        sécurité, peut etre adresse a {EDITEUR.email}. L&apos;éditeur s&apos;engage a en accuser
        reception et a ne pas engager de poursuites a l&apos;encontre d&apos;un signalement de
        bonne foi n&apos;ayant entraine ni exfiltration ni alteration de données.
      </p>
    </>
  );
}
