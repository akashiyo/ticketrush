import { type EvenementEnVente, placesDeLaCategorie } from "../domaine/mise-en-vente.js";
import type { DepotMiseEnVente } from "../domaine/ports.js";

/** Ce que la Réservation retient des événements du catalogue (langage publié, ADR 005). */
export type FaitMiseEnVente =
  /** `EvenementPublie` ou `EvenementModifie` : l'état complet de l'événement. */
  | { type: "etat"; evenement: EvenementEnVente }
  /** `TarifModifie` : le nouveau prix d'une catégorie. */
  | { type: "prix"; evenementId: string; categorieId: string; prixCentimes: number };

/**
 * Cas d'usage : tenir à jour ce qui est à vendre (dette D-022, ADR 023).
 *
 * - Une catégorie inconnue est créée avec ses places (publication, ou catégorie ajoutée).
 * - Le prix suit l'organisateur : il vaut pour les blocages suivants ; une place déjà bloquée
 *   garde le prix de sa réservation.
 * - La capacité d'une catégorie déjà en vente n'est pas modifiée (dette D-032).
 *
 * Idempotent : le relais de l'Outbox livre au moins une fois (ADR 007).
 */
export class MettreEnVente {
  constructor(private readonly depot: DepotMiseEnVente) {}

  async executer(fait: FaitMiseEnVente): Promise<number> {
    if (fait.type === "prix") {
      await this.depot.changerPrix(fait.evenementId, fait.categorieId, fait.prixCentimes);
      return 0;
    }
    const { evenement } = fait;
    const places = evenement.categories.flatMap(placesDeLaCategorie);
    const creees = await this.depot.ouvrir(evenement, places);
    for (const categorie of evenement.categories) {
      await this.depot.changerPrix(
        evenement.evenementId,
        categorie.categorieId,
        categorie.prixCentimes,
      );
    }
    return creees;
  }
}
