import type { Changement, Evenement, Organisateur, Salle } from "./evenement.js";
import type { Organisation } from "./organisation.js";

/** Une ligne du journal d'audit, en ajout seul (ADR 016, scénario S-4). */
export interface LigneAudit {
  le: Date;
  utilisateurId: string;
  action: string;
  objet: string;
  objetId: string;
  avant: unknown;
  apres: unknown;
}

/**
 * Port de stockage des événements d'un organisateur (implémenté avec PostgreSQL et la Row-Level
 * Security, ADR 016). Chaque opération ne voit que les données de l'organisation de
 * l'organisateur ; chaque modification est écrite au journal d'audit dans la même transaction.
 */
export interface DepotEvenements {
  salles(): Promise<Salle[]>;
  salle(id: string): Promise<Salle | null>;
  lister(organisateur: Organisateur): Promise<Evenement[]>;
  trouver(organisateur: Organisateur, evenementId: string): Promise<Evenement | null>;
  creer(organisateur: Organisateur, evenement: Evenement): Promise<void>;
  /**
   * Applique un changement de façon atomique : lecture verrouillée, règle métier, écriture,
   * journal d'audit et événement publié, dans une seule transaction. Lève EvenementIntrouvable.
   */
  appliquer(
    organisateur: Organisateur,
    evenementId: string,
    action: string,
    changement: (evenement: Evenement) => Changement,
  ): Promise<Evenement>;
  journal(organisateur: Organisateur, limite: number): Promise<LigneAudit[]>;
  /**
   * Crée l'organisation sous la RLS, avec sa ligne d'audit, dans une transaction. Idempotent :
   * une organisation qui existe déjà avec cet identifiant n'est ni modifiée ni dupliquée.
   */
  creerOrganisation(createurId: string, organisation: Organisation): Promise<void>;
}

/**
 * Port vers l'annuaire des comptes (Keycloak, API d'administration, ADR 024). Chaque opération
 * est idempotente : une inscription interrompue se rejoue sans dommage.
 */
export interface AnnuaireComptes {
  /** Organisation déjà portée par le compte dans l'annuaire, ou null. */
  organisationDe(utilisateurId: string): Promise<string | null>;
  /** Fixe l'organisation du compte et lui donne le rôle organisateur-admin. */
  rattacherCommeAdministrateur(utilisateurId: string, organisationId: string): Promise<void>;
}

/** L'annuaire ne répond pas (panne, délai dépassé) : l'inscription est à refaire plus tard. */
export class AnnuaireIndisponible extends Error {
  constructor(cause: string) {
    super(`Annuaire des comptes indisponible : ${cause}`);
    this.name = "AnnuaireIndisponible";
  }
}

export interface ResumeVentes {
  places: number;
  vendues: number;
  bloquees: number;
  recetteCentimes: number;
}

/** Les ventes de ses événements, lues auprès de la Réservation. */
export interface LectureVentes {
  parEvenement(evenementIds: string[]): Promise<Map<string, ResumeVentes>>;
}

export type Horloge = () => Date;

export const DEPOT_EVENEMENTS = Symbol("DepotEvenements");
export const LECTURE_VENTES = Symbol("LectureVentes");
export const ANNUAIRE_COMPTES = Symbol("AnnuaireComptes");
