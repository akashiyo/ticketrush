import type { MiseAJourVente } from "./agregats.js";
import type { DonneesEvenement, EtatFile, InfoEvenement } from "./tableau-de-bord.js";

/** Port de stockage des agrégats, défini par le domaine (implémenté avec Redis, ADR 019). */
export interface DepotAgregats {
  /**
   * Applique la mise à jour **une seule fois** : si le message a déjà été compté (doublon de
   * l'Outbox, rejeu après panne), ne fait rien et renvoie false. Atomique (ADR 019).
   */
  appliquerVente(maj: MiseAJourVente): Promise<boolean>;

  /** Enregistre l'état d'un événement si sa version est plus récente que celle connue (ADR 014). */
  enregistrerEvenement(evenementId: string, info: InfoEvenement, version: number): Promise<boolean>;

  lireInfo(evenementId: string): Promise<InfoEvenement | null>;

  /** Cumuls et fenêtres demandées d'un événement. */
  lireDonnees(
    evenementId: string,
    fenetres: { secondes: number[]; minutes: number[] },
  ): Promise<DonneesEvenement>;

  /** Garde la mesure de la file si elle est plus récente que celle connue (jauge, D-033). */
  enregistrerMesureFile(evenementId: string, etat: EtatFile): Promise<boolean>;

  /** Événements connus d'une organisation. */
  evenementsDe(organisationId: string): Promise<string[]>;
}

export const DEPOT_AGREGATS = Symbol("DepotAgregats");

/** Horloge injectée, pour des tests déterministes. */
export type Horloge = () => number;
export const HORLOGE = Symbol("Horloge");
