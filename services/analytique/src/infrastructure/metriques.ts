import { Injectable } from "@nestjs/common";
import type { Counter, Histogram } from "@opentelemetry/api";
import { mesureur } from "@ticketrush/observabilite";

import type { Traitement } from "../application/analytique.js";

/**
 * Bornes de l'histogramme de fraîcheur, en secondes. 5 s est une borne exacte : le SLO de
 * fraîcheur (P-4, ADR 018) compte les ventes visibles « en moins de 5 s ».
 */
export const BORNES_FRAICHEUR_SECONDES = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300] as const;

/**
 * Métriques de l'Analytique (ADR 017), exportées en OpenTelemetry vers Prometheus.
 *
 * - `ticketrush_analytique_fraicheur_seconds` : délai entre le fait (`survenuLe`, dans la
 *   transaction du Cœur) et sa prise en compte dans les agrégats. SLI du SLO de fraîcheur (P-4).
 * - `ticketrush_analytique_messages_total`    : messages lus, par type et par issue
 *   (compte, doublon, catalogue, ignore).
 */
@Injectable()
export class MetriquesAnalytique {
  private readonly mesure = mesureur("analytique");
  private readonly fraicheur: Histogram = this.mesure.createHistogram(
    "ticketrush.analytique.fraicheur",
    {
      description: "Délai entre un fait de vente et sa prise en compte dans le tableau de bord",
      unit: "s",
      advice: { explicitBucketBoundaries: [...BORNES_FRAICHEUR_SECONDES] },
    },
  );
  private readonly messages: Counter = this.mesure.createCounter("ticketrush.analytique.messages", {
    description: "Messages de Redpanda traités par l'Analytique",
    unit: "{message}",
  });

  enregistrer(traitement: Traitement): void {
    const type = "type" in traitement ? traitement.type : "inconnu";
    this.messages.add(1, { type, issue: traitement.statut });
    if (traitement.statut === "compte") {
      this.fraicheur.record(Math.max(0, traitement.fraicheurMs) / 1000, { type });
    }
  }
}
