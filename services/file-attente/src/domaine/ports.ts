import type { Vente } from "./file.js";

/** Admission accordée à un acheteur : son jeton d'accès et sa date d'expiration. */
export interface Admission {
  jetonAcces: string;
  expireLe: string;
}

/** Port de stockage de la file, défini par le domaine (implémenté avec Redis, ADR 008). */
export interface DepotFile {
  configurerVente(vente: Vente): Promise<void>;
  lireVente(evenementId: string): Promise<Vente | null>;
  ventesConfigurees(): Promise<string[]>;

  /** Ajoute l'acheteur s'il n'y est pas déjà : une seule position par compte. */
  entrer(evenementId: string, acheteurId: string, score: number): Promise<void>;
  /** Position de l'acheteur (1 = le prochain), ou null s'il n'est pas dans la file. */
  position(evenementId: string, acheteurId: string): Promise<number | null>;
  /** Les N premiers de la file, sans les retirer. */
  premiers(evenementId: string, nombre: number): Promise<string[]>;
  /** Nombre d'acheteurs encore en attente (métrique de la file, ADR 017). */
  longueur(evenementId: string): Promise<number>;

  /** Enregistre les admissions et retire les acheteurs de la file, en une seule opération. */
  admettre(
    evenementId: string,
    admissions: { acheteurId: string; admission: Admission; dureeSec: number }[],
  ): Promise<void>;
  lireAdmission(evenementId: string, acheteurId: string): Promise<Admission | null>;

  /**
   * Stock restant suivi à partir des événements du Cœur (ADR 008). Chaque fait n'est appliqué
   * qu'une fois (identifiant du message) : l'Outbox livre au moins une fois.
   */
  appliquerVariationStock(
    messageId: string,
    evenementId: string,
    variation: number,
  ): Promise<boolean>;
  /** Capacité de la vente, si la version est plus récente que celle connue. */
  enregistrerCapacite(evenementId: string, capacite: number, version: number): Promise<boolean>;
  /** Places restantes, ou null si la capacité de la vente est inconnue. */
  stockRestant(evenementId: string): Promise<number | null>;

  /** Verrou de courte durée : un seul worker admet à la fois (ADR 008). */
  prendreVerrou(nom: string, dureeMs: number): Promise<boolean>;
}

/** Port de signature des jetons d'accès à la vente (ADR 011). */
export interface SignataireJeton {
  signer(acheteurId: string, evenementId: string): Promise<Admission>;
}

export const DEPOT_FILE = Symbol("DepotFile");
export const SIGNATAIRE_JETON = Symbol("SignataireJeton");
export const HORLOGE = Symbol("Horloge");
export type Horloge = () => Date;
