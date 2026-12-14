import { describe, expect, it } from "vitest";

import { admissionsPermises, capaciteTotale, variationStock } from "./stock.js";

describe("stock restant suivi par la File", () => {
  it("applique les variations du contrat", () => {
    expect(variationStock("PlaceBloquee")).toBe(-1);
    expect(variationStock("BlocageExpire")).toBe(1);
    expect(variationStock("BilletEmis")).toBeNull();
    expect(variationStock("TarifModifie")).toBeNull();
  });

  it("additionne les capacités des catégories", () => {
    expect(capaciteTotale([{ capacite: 1_000 }, { capacite: 4_000 }])).toBe(5_000);
  });

  it("n'admet pas plus d'acheteurs qu'il ne reste de places, et plus du tout à zéro", () => {
    expect(admissionsPermises(50, null)).toBe(50);
    expect(admissionsPermises(50, 1_000)).toBe(50);
    expect(admissionsPermises(50, 12)).toBe(12);
    expect(admissionsPermises(50, 0)).toBe(0);
    expect(admissionsPermises(50, -3)).toBe(0);
  });
});
