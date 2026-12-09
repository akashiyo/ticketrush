import { describe, expect, it } from "vitest";

import { nomDeRang, placesDeLaCategorie, SIEGES_PAR_RANG } from "./mise-en-vente.js";

describe("mise en vente : places d'une catégorie", () => {
  it("nomme les rangs A…Z puis AA, AB…", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(nomDeRang)).toEqual([
      "A",
      "B",
      "Z",
      "AA",
      "AB",
      "AZ",
      "BA",
    ]);
  });

  it("numérote les places par rangs de 100", () => {
    const places = placesDeLaCategorie({
      categorieId: "cat",
      libelle: "Catégorie 1",
      placement: "numerote",
      capacite: SIEGES_PAR_RANG + 2,
      prixCentimes: 6500,
    });
    expect(places).toHaveLength(102);
    expect(places[0]?.numero).toBe("A-1");
    expect(places[99]?.numero).toBe("A-100");
    expect(places[101]?.numero).toBe("B-2");
    expect(new Set(places.map((p) => p.numero)).size).toBe(102);
  });

  it("ne numérote pas le placement libre", () => {
    const places = placesDeLaCategorie({
      categorieId: "fosse",
      libelle: "Fosse",
      placement: "libre",
      capacite: 3,
      prixCentimes: 4500,
    });
    expect(places).toEqual([
      { categorieId: "fosse", numero: null },
      { categorieId: "fosse", numero: null },
      { categorieId: "fosse", numero: null },
    ]);
  });

  it("refuse une capacité négative, fractionnaire ou démesurée", () => {
    const base = { categorieId: "c", libelle: "x", placement: "libre", prixCentimes: 1 } as const;
    expect(() => placesDeLaCategorie({ ...base, capacite: -1 })).toThrow();
    expect(() => placesDeLaCategorie({ ...base, capacite: 1.5 })).toThrow();
    expect(() => placesDeLaCategorie({ ...base, capacite: 1_000_000 })).toThrow();
  });
});
