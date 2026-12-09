import { describe, expect, it } from "vitest";

import { mesurerDecalage } from "./metriques-catalogue.js";

describe("fraîcheur de la projection du catalogue", () => {
  it("mesure le délai en secondes depuis l'événement", () => {
    const maintenant = Date.parse("2026-12-09T10:00:02.500Z");
    expect(mesurerDecalage("2026-12-09T10:00:00.000Z", maintenant)).toBe(2.5);
  });

  it("ignore une date absente ou illisible, et ne mesure jamais un délai négatif", () => {
    expect(mesurerDecalage(undefined)).toBeNull();
    expect(mesurerDecalage("pas une date")).toBeNull();
    expect(mesurerDecalage("2030-01-01T00:00:00Z", Date.parse("2026-12-09T10:00:00Z"))).toBe(0);
  });
});
