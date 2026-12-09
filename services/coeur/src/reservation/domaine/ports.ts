import type { Admission, Blocage, DemandeBlocage } from "./blocage.js";
import type { EvenementEnVente, PlaceACreer } from "./mise-en-vente.js";
import type { PlanDeSalle } from "./plan.js";
import type { Billet, DemandePaiement, Reservation, ResultatPaiement } from "./reservation.js";

/**
 * Port de stockage des places, défini par le domaine (implémenté avec PostgreSQL, ADR 003).
 *
 * `bloquer` est atomique : deux appels concurrents sur la même place ne peuvent pas réussir
 * tous les deux. Renvoie null si la place n'est pas disponible.
 */
export interface DepotSieges {
  bloquer(
    demande: DemandeBlocage,
    reservation: { reservationId: string; acheteurId: string },
    dureeSec: number,
  ): Promise<Blocage | null>;
}

/** Port de stockage des réservations et des billets. */
export interface DepotReservations {
  trouver(reservationId: string): Promise<Reservation | null>;
  /**
   * Dans une seule transaction : la place passe à « vendue » si elle est toujours bloquée par
   * cette réservation, le billet est créé, l'événement BilletEmis est écrit (ADR 003, 007).
   * Renvoie null si la place n'est plus bloquée pour cette réservation.
   */
  emettreBillet(reservationId: string, paiementId: string): Promise<Billet | null>;
  marquerARembourser(reservationId: string, paiementId: string): Promise<void>;
}

/** Port vers le prestataire de paiement : couche anticorruption (carte de contexte). */
export interface PasserelleDePaiement {
  /** Lève une PaiementIndisponible si le prestataire ne peut pas répondre. */
  payer(demande: DemandePaiement): Promise<ResultatPaiement>;
}

/** Lecture du plan de salle affiché à l'acheteur (indicative, ADR 015). Null si la vente est inconnue. */
export interface LecturePlan {
  lire(evenementId: string): Promise<PlanDeSalle | null>;
}

export interface VentesEvenement {
  places: number;
  vendues: number;
  /** Bloquées et pas encore expirées. */
  bloquees: number;
  recetteCentimes: number;
}

/** Les ventes de quelques événements, pour le dashboard des organisateurs (module Organisateurs). */
export interface StatistiquesVentes {
  parEvenement(evenementIds: string[]): Promise<Map<string, VentesEvenement>>;
}

/** Port de vérification du jeton d'accès émis par la File d'attente (ADR 011). */
export interface VerificateurAdmission {
  /** Vérifie signature, émetteur, audience et expiration ; lève une AdmissionRefusee sinon. */
  verifier(jetonAcces: string): Promise<Admission>;
}

/**
 * Anti-rejeu des jetons d'accès (ADR 011, scénario S-2) : un jeton ne sert qu'à un seul blocage
 * réussi. Implémenté dans Redis (`SET jti:<jti> NX EX <durée restante>`).
 */
export interface RegistreJetonsConsommes {
  /** Consomme le jeton jusqu'à son expiration ; `false` s'il l'est déjà (rejeu). */
  consommer(jti: string, expireLe: Date): Promise<boolean>;
  /** Rend un jeton dont le blocage a échoué (place déjà prise) : l'acheteur peut en tenter une autre. */
  rendre(jti: string): Promise<void>;
}

/** Les places et les prix à vendre, tenus à jour depuis les événements du catalogue (D-022). */
export interface DepotMiseEnVente {
  /**
   * Crée les catégories et leurs places, en une transaction. Idempotent : une catégorie déjà
   * connue n'est pas recréée (livraison au moins une fois, ADR 007). Renvoie le nombre de places créées.
   */
  ouvrir(evenement: EvenementEnVente, places: PlaceACreer[]): Promise<number>;
  /** Met à jour le prix d'une catégorie : il vaut pour les blocages suivants. */
  changerPrix(evenementId: string, categorieId: string, prixCentimes: number): Promise<void>;
}

export type GenerateurId = () => string;
export type Horloge = () => Date;

export const DEPOT_SIEGES = Symbol("DepotSieges");
export const DEPOT_RESERVATIONS = Symbol("DepotReservations");
export const LECTURE_PLAN = Symbol("LecturePlan");
export const STATISTIQUES_VENTES = Symbol("StatistiquesVentes");
export const PASSERELLE_PAIEMENT = Symbol("PasserelleDePaiement");
export const VERIFICATEUR_ADMISSION = Symbol("VerificateurAdmission");
export const REGISTRE_JETONS = Symbol("RegistreJetonsConsommes");
export const GENERATEUR_ID = Symbol("GenerateurId");
export const HORLOGE = Symbol("Horloge");
