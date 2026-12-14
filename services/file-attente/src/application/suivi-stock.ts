import { TOPIC_CATALOGUE, TOPIC_VENTES } from "@ticketrush/contrats";

import type { DepotFile } from "../domaine/ports.js";
import { capaciteTotale, variationStock } from "../domaine/stock.js";

export type IssueSuivi = "applique" | "doublon" | "ignore";

const texte = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/**
 * Suit le stock restant de chaque vente à partir des événements du Cœur (contrat AsyncAPI) :
 * capacité dans `EvenementPublie` / `EvenementModifie`, variations dans `PlaceBloquee` et
 * `BlocageExpire`. Un message illisible ou d'un type non suivi est ignoré, sans bloquer.
 */
export class SuiviStock {
  constructor(private readonly depot: DepotFile) {}

  async traiter(topic: string, valeur: string): Promise<IssueSuivi> {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(valeur) as Record<string, unknown>;
    } catch {
      return "ignore";
    }
    if (!texte(m.id) || !texte(m.evenementId) || typeof m.donnees !== "object" || !m.donnees) {
      return "ignore";
    }
    const donnees = m.donnees as Record<string, unknown>;

    if (topic === TOPIC_VENTES) {
      const variation = variationStock(String(m.type));
      if (variation === null) return "ignore";
      const nouveau = await this.depot.appliquerVariationStock(m.id, m.evenementId, variation);
      return nouveau ? "applique" : "doublon";
    }

    if (
      topic === TOPIC_CATALOGUE &&
      (m.type === "EvenementPublie" || m.type === "EvenementModifie")
    ) {
      const categories = donnees.categories;
      const version = donnees.versionEvenement;
      if (!Array.isArray(categories) || !Number.isInteger(version)) return "ignore";
      const capacite = capaciteTotale(categories as { capacite: number }[]);
      const nouveau = await this.depot.enregistrerCapacite(
        m.evenementId,
        capacite,
        Number(version),
      );
      return nouveau ? "applique" : "doublon";
    }
    return "ignore";
  }
}
