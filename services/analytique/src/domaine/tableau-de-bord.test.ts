import { describe, expect, it } from "vitest";

import { CATEGORIE_FOSSE, CATEGORIE_GRADIN, ORGA_A, ORGA_B } from "../test/evenements.js";
import { construireTableau, controlerAcces, type InfoEvenement } from "./tableau-de-bord.js";

const INFO: InfoEvenement = {
  organisationId: ORGA_A,
  titre: "Concert",
  debutLe: "2027-06-01T20:00:00.000Z",
  categories: [
    { categorieId: CATEGORIE_FOSSE, libelle: "Fosse", capacite: 100 },
    { categorieId: CATEGORIE_GRADIN, libelle: "Gradin", capacite: 300 },
  ],
};

describe("controlerAcces (S-3)", () => {
  it("autorise l'organisation propriétaire", () => {
    expect(controlerAcces(INFO, ORGA_A)).toBe("autorise");
  });
  it("répond « introuvable » à une autre organisation, sans révéler que l'événement existe", () => {
    expect(controlerAcces(INFO, ORGA_B)).toBe("introuvable");
    expect(controlerAcces(null, ORGA_A)).toBe("introuvable");
  });
  it("refuse un compte sans organisation", () => {
    expect(controlerAcces(INFO, null)).toBe("refuse");
  });
});

describe("construireTableau", () => {
  it("calcule les totaux et le remplissage par catégorie", () => {
    const tableau = construireTableau(
      "evt",
      {
        info: INFO,
        cumul: {
          ventes: 150,
          blocagesEnCours: 4,
          [`ventes:${CATEGORIE_FOSSE}`]: 100,
          [`ventes:${CATEGORIE_GRADIN}`]: 50,
          chiffreAffairesCentimes: 900_000,
        },
        secondes: [{ debut: 0, compteurs: { ventes: 3 } }],
        minutes: [],
      },
      0,
    );
    expect(tableau.totaux).toMatchObject({ ventes: 150, capacite: 400, tauxRemplissage: 0.375 });
    expect(tableau.categories.map((c) => [c.libelle, c.tauxRemplissage])).toEqual([
      ["Fosse", 1],
      ["Gradin", 50 / 300],
    ]);
    expect(tableau.parSeconde[0]).toMatchObject({
      debut: "1970-01-01T00:00:00.000Z",
      ventes: 3,
      blocages: 0,
    });
  });

  it("garde les ventes d'une catégorie absente du catalogue reçu, sans capacité", () => {
    const tableau = construireTableau(
      "evt",
      { info: null, cumul: { ventes: 2, "ventes:inconnue": 2 }, secondes: [], minutes: [] },
      0,
    );
    expect(tableau.categories).toEqual([
      {
        categorieId: "inconnue",
        libelle: "inconnue",
        capacite: null,
        ventes: 2,
        tauxRemplissage: null,
      },
    ]);
    expect(tableau.totaux.capacite).toBeNull();
  });
});
