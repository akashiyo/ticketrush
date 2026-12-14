/**
 * Types TypeScript des événements publiés par la File d'attente (fournisseur : P2).
 *
 * Miroir de asyncapi/evenements-file.yaml, qui reste la source de vérité.
 */

export const TOPIC_FILE = "file.admissions";

/** État de la file d'une vente à un instant : une jauge, la plus récente fait foi. */
export interface FileMesuree {
  id: string;
  type: "FileMesuree";
  versionSchema: 1;
  /** Instant de la mesure (ISO 8601). */
  survenuLe: string;
  evenementId: string;
  donnees: {
    enAttente: number;
    debitParSeconde: number;
    /** Null tant que la capacité de la vente est inconnue de la File. */
    placesRestantes: number | null;
  };
}
