import type { Metadata } from "next";
import { EDITEUR, HEBERGEUR, HEBERGEUR_DONNEES } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Mentions legales | PGM",
  description: "Informations legales relatives a l'editeur du service PGM.",
};

export default function MentionsLegalesPage() {
  return (
    <>
      <h1>Mentions legales</h1>
      <p className="lede">
        Informations publiees en application de l&apos;article 6-III de la loi n° 2004-575 du
        21 juin 2004 pour la confiance dans l&apos;economie numerique.
      </p>

      <h2>Editeur du service</h2>
      <dl>
        <dt>Denomination sociale</dt>
        <dd>{EDITEUR.denomination}</dd>
        <dt>Forme juridique</dt>
        <dd>{EDITEUR.formeJuridique}</dd>
        <dt>Capital social</dt>
        <dd>{EDITEUR.capitalSocial}</dd>
        <dt>Siege social</dt>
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

      <h2>Hebergement de l&apos;application</h2>
      <dl>
        <dt>Hebergeur</dt>
        <dd>
          {HEBERGEUR.nom} — {HEBERGEUR.adresse} ({HEBERGEUR.site})
        </dd>
        <dt>Region d&apos;execution</dt>
        <dd>{HEBERGEUR.region}</dd>
        <dt>Hebergement de la base de donnees</dt>
        <dd>
          {HEBERGEUR_DONNEES.nom} — {HEBERGEUR_DONNEES.region}
        </dd>
      </dl>

      <h2>Propriete intellectuelle</h2>
      <p>
        L&apos;ensemble des elements composant le service PGM — code, interfaces, methodes de
        calcul, textes, graphismes et marques — est la propriete exclusive de l&apos;editeur ou
        fait l&apos;objet d&apos;une licence a son profit. Toute reproduction, representation,
        adaptation ou extraction, totale ou partielle, sans autorisation ecrite prealable est
        interdite.
      </p>
      <p>
        Les donnees saisies par un client dans son espace demeurent la propriete pleine et
        entiere de ce client. L&apos;editeur ne s&apos;en reserve aucun droit d&apos;exploitation
        commerciale et ne les revend a aucun tiers.
      </p>

      <h2>Responsabilite</h2>
      <p>
        PGM est un outil d&apos;aide a la decision. Les couts de revient, marges, seuils de
        rentabilite et recommandations qu&apos;il produit sont calcules a partir des donnees
        saisies par le client et des parametres qu&apos;il configure. Ils ne constituent ni un
        document comptable, ni un conseil comptable, juridique, social ou fiscal, et ne se
        substituent pas a l&apos;avis d&apos;un expert-comptable, d&apos;un avocat ou d&apos;un
        conseil en droit social.
      </p>

      <h2>Signalement d&apos;un contenu ou d&apos;une faille</h2>
      <p>
        Tout signalement, y compris la declaration responsable d&apos;une vulnerabilite de
        securite, peut etre adresse a {EDITEUR.email}. L&apos;editeur s&apos;engage a en accuser
        reception et a ne pas engager de poursuites a l&apos;encontre d&apos;un signalement de
        bonne foi n&apos;ayant entraine ni exfiltration ni alteration de donnees.
      </p>
    </>
  );
}
