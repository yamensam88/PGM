/**
 * run-validation.ts — Garde-fous de saisie sur une tournee.
 *
 * Pourquoi : la verification du 21/12/2026 sur 2 555 tournees reelles a montre
 * que la FORMULE de marge est juste (ecart cumule : 1,28 EUR d'arrondis), mais
 * que les DONNEES d'entree ne sont controlees nulle part. Trois exemples tires
 * de la base :
 *
 *  - un vehicule credite de 15 129 km en une seule journee. Le plafond
 *    kilometrique du contrat de location s'est declenche, et la penalite au km
 *    supplementaire a transforme cette faute de frappe en 3 288,87 EUR de cout
 *    fantome sur une seule tournee ;
 *  - 33 tournees dont le compteur d'arrivee est INFERIEUR au compteur de depart ;
 *  - 38 tournees ou livres + avises + retours depasse le nombre de colis charges.
 *
 * Aucune de ces saisies n'est possible dans la realite. Les laisser passer
 * revient a laisser une faute de frappe detruire la marge d'un mois.
 *
 * Fonctions pures, sans acces base : entrees simples, sortie testable.
 */

export type AnomalySeverity =
  /** Impossible : la saisie doit etre refusee. */
  | "bloquant"
  /** Douteux : la saisie passe, mais l'utilisateur est prevenu. */
  | "avertissement";

export interface RunAnomaly {
  field: string;
  severity: AnomalySeverity;
  message: string;
}

/**
 * Kilometrage journalier au-dela duquel le controle des donnees et la norme de
 * carburant tiennent une tournee pour aberrante. Ne bloque plus la saisie.
 * Un vehicule de livraison du dernier kilometre depasse rarement 300 km par jour ;
 * Seuil fixe par l'exploitation le 25/12/2026 : aucune tournee reelle n'atteint
 * 500 km. Il etait a 1 500 km auparavant, ce qui laissait entrer des compteurs mal
 * recopies. Depuis que le carburant est reparti au kilometre, chaque kilometre
 * faux devient de l'argent faux.
 */
export const MAX_KM_PER_DAY = 500;

/** Seuil « tres eleve mais possible » du controle des donnees. */
export const SUSPICIOUS_KM_PER_DAY = 400;

/**
 * A partir de ce kilometrage, la saisie demande de confirmer les compteurs.
 * Choix de l'exploitation le 26/12/2026 : un garde-fou, pas un blocage. Un
 * chauffeur envoye plus loin que d'habitude doit pouvoir etre enregistre, mais
 * jamais sans que quelqu'un ait relu les deux compteurs.
 */
export const KM_A_CONFIRMER = 300;

/**
 * Seul refus definitif : aucun vehicule ne roule autant en une journee. C'est un
 * compteur recopie en entier ou un chiffre de trop (cas reel : 15 129 km).
 */
export const KM_IMPOSSIBLE = 1500;

export interface RunEntry {
  km_start?: number | null;
  km_end?: number | null;
  packages_loaded?: number | null;
  packages_delivered?: number | null;
  packages_advised?: number | null;
  packages_returned?: number | null;
  packages_relay?: number | null;
  /** Cout chauffeur calcule pour la tournee. */
  cost_driver?: number | null;
  /** Le chauffeur est-il salarie ? Un independant sans tournee ne coute rien. */
  driverIsSalarie?: boolean;
}

const num = (v: unknown): number => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

export function validateRunEntry(run: RunEntry): RunAnomaly[] {
  const anomalies: RunAnomaly[] = [];

  // Presence explicite : un compteur a 0 est une valeur legitime (vehicule neuf),
  // alors qu'un compteur absent ne doit RIEN declencher. Tester « > 0 » confondait
  // les deux et desactivait tout controle des qu'un depart valait 0.
  const hasKm = (v: unknown) => v !== null && v !== undefined && Number.isFinite(Number(v));
  const kmStart = num(run.km_start);
  const kmEnd = num(run.km_end);

  // --- Kilometrage ---------------------------------------------------------
  if (hasKm(run.km_start) && hasKm(run.km_end) && (kmStart > 0 || kmEnd > 0)) {
    if (kmEnd < kmStart) {
      anomalies.push({
        field: "km_end",
        severity: "bloquant",
        message: `Compteur d'arrivée (${kmEnd.toLocaleString("fr-FR")} km) inférieur au compteur de départ (${kmStart.toLocaleString("fr-FR")} km). Un véhicule ne recule pas : vérifiez les deux relevés.`,
      });
    } else {
      const parcourus = kmEnd - kmStart;
      if (parcourus > KM_IMPOSSIBLE) {
        anomalies.push({
          field: "km_end",
          severity: "bloquant",
          message: `${parcourus.toLocaleString("fr-FR")} km sur une seule tournée : saisie impossible. Vérifiez le compteur d'arrivée — une erreur ici peut déclencher la pénalité de dépassement kilométrique et coûter plusieurs milliers d'euros de marge.`,
        });
      } else if (parcourus >= KM_A_CONFIRMER) {
        anomalies.push({
          field: "km_end",
          severity: "avertissement",
          message: `${parcourus.toLocaleString("fr-FR")} km sur une tournée, c'est plus que d'habitude. Relisez le compteur de départ et le compteur d'arrivée.`,
        });
      }
    }
  }

  // --- Colis ---------------------------------------------------------------
  const charges = num(run.packages_loaded);
  const sortis = num(run.packages_delivered) + num(run.packages_advised) + num(run.packages_returned);
  if (charges > 0 && sortis > charges) {
    anomalies.push({
      field: "packages_delivered",
      severity: "bloquant",
      message: `${sortis} colis livrés, avisés ou retournés pour ${charges} chargés. Le total ne peut pas dépasser ce qui a été chargé.`,
    });
  }

  // --- Cout chauffeur ------------------------------------------------------
  // 367 tournees cloturees portaient 33 535 EUR de chiffre d'affaires sans
  // aucun cout chauffeur en face : la marge de ces journees est fausse, a la
  // hausse, et rien ne le signalait.
  if (run.driverIsSalarie && num(run.cost_driver) <= 0) {
    anomalies.push({
      field: "cost_driver",
      severity: "avertissement",
      message:
        "Aucun coût chauffeur sur cette tournée alors que le chauffeur est salarié. La marge de la journée sera surestimée. Vérifiez le forfait journalier sur sa fiche.",
    });
  }

  return anomalies;
}

/** Kilometres a faire confirmer avant d'enregistrer, ou null s'il n'y a rien a demander. */
export function kmAConfirmer(kmStart: unknown, kmEnd: unknown): number | null {
  if (kmStart === null || kmStart === undefined || kmEnd === null || kmEnd === undefined) return null;
  const d = Math.round((Number(kmEnd) - Number(kmStart)) * 10) / 10;
  return Number.isFinite(d) && d >= KM_A_CONFIRMER && d <= KM_IMPOSSIBLE ? d : null;
}

/**
 * Message de refus tant que ces kilometres n'ont pas ete confirmes, ou null.
 * La confirmation porte sur un nombre precis : changer un compteur l'annule.
 */
export function kmNonConfirmes(kmStart: unknown, kmEnd: unknown, confirmation: unknown): string | null {
  const km = kmAConfirmer(kmStart, kmEnd);
  if (km === null || confirmation === String(km)) return null;
  return `${km.toLocaleString("fr-FR")} km sur cette tournée : vérifiez les deux compteurs, puis cochez la case de confirmation pour enregistrer.`;
}

/** Les anomalies qui doivent empecher l'enregistrement. */
export function blockingAnomalies(run: RunEntry): RunAnomaly[] {
  return validateRunEntry(run).filter((a) => a.severity === "bloquant");
}

/** Message unique pret a etre remonte a l'utilisateur, ou null. */
export function blockingMessage(run: RunEntry): string | null {
  const blocking = blockingAnomalies(run);
  if (blocking.length === 0) return null;
  return blocking.map((a) => a.message).join(" ");
}
