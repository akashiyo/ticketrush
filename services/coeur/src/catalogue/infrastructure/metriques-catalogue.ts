import type { Histogram } from "@opentelemetry/api";
import { mesureur } from "@ticketrush/observabilite";

/**
 * Fraîcheur du modèle de lecture (ADR 014, 017) : délai entre le moment où l'événement est
 * survenu (publication, modification) et sa projection dans l'index et les fiches. C'est le SLI
 * de la cohérence à terme du catalogue : `ticketrush_catalogue_projection_decalage_seconds`.
 * Un rejeu (reconstruction de l'index) donne volontairement de grandes valeurs.
 */
const decalage: Histogram = mesureur("coeur").createHistogram(
  "ticketrush.catalogue.projection.decalage",
  {
    description: "Délai entre un événement du catalogue et sa projection",
    unit: "s",
    advice: { explicitBucketBoundaries: [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300] },
  },
);

/** Mesure le décalage d'un message projeté ; ignore une date absente ou illisible. */
export function mesurerDecalage(
  survenuLe: string | undefined,
  maintenant = Date.now(),
): number | null {
  const instant = survenuLe ? Date.parse(survenuLe) : Number.NaN;
  if (Number.isNaN(instant)) return null;
  const secondes = Math.max(0, (maintenant - instant) / 1000);
  decalage.record(secondes);
  return secondes;
}
