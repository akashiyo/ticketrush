import { TOPIC_CATALOGUE, TOPIC_VENTES } from "@ticketrush/contrats";

import type { DepotFile } from "../domaine/ports.js";
import { capaciteTotale, variationStock } from "../domaine/stock.js";

export type IssueSuivi = "applique" | "doublon" | "ignore";

const texte = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/**
 * Suit chaque vente à partir des événements du Cœur (contrat AsyncAPI) : capacité, organisation
 * propriétaire et ouverture de la vente dans `EvenementPublie` / `EvenementModifie` (la File
 * ouvre la vente d'elle-même, fin de D-014), variations du stock dans `PlaceBloquee` et
 * `BlocageExpire`. Un message illisible ou d'un type non suivi est ignoré, sans bloquer.
 */
export class SuiviStock {
  /** @param debitParDefaut débit d'une vente ouverte par le Cœur, tant qu'aucun n'est réglé (ADR 008). */
  constructor(
    private readonly depot: DepotFile,
    private readonly debitParDefaut = 200,
  ) {}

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
      const ouverture = texte(donnees.ouvertureVenteLe) ? new Date(donnees.ouvertureVenteLe) : null;
      const nouveau = await this.depot.enregistrerEtatVente({
        evenementId: m.evenementId,
        version: Number(version),
        capacite: capaciteTotale(categories as { capacite: number }[]),
        organisationId: texte(m.organisationId) ? m.organisationId : null,
        // Lecteur tolérant : une date illisible n'ouvre rien (la vente reste réglable à la main).
        ouvertureLe: ouverture && !Number.isNaN(ouverture.getTime()) ? ouverture : null,
        debitParDefaut: this.debitParDefaut,
      });
      return nouveau ? "applique" : "doublon";
    }
    return "ignore";
  }
}
