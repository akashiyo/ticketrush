import { describe, expect, it } from "vitest";

import { traduireMessageCatalogue } from "./mise-en-vente-kafka.js";

const evenement = {
  evenementId: "evt-1",
  organisationId: "org-1",
  categories: [
    {
      categorieId: "fosse",
      libelle: "Fosse",
      placement: "libre" as const,
      capacite: 3,
      prixCentimes: 4500,
    },
  ],
};

describe("traduction des messages du catalogue (contrat AsyncAPI)", () => {
  const enveloppe = {
    id: "msg-1",
    versionSchema: 1,
    survenuLe: "2026-12-09T10:00:00Z",
    evenementId: "evt-1",
    organisationId: "org-1",
  };

  it("traduit EvenementPublie en état à mettre en vente", () => {
    const fait = traduireMessageCatalogue(
      JSON.stringify({
        ...enveloppe,
        type: "EvenementPublie",
        donnees: {
          titre: "Concert",
          salle: { salleId: "s", nom: "Arène", ville: "Lyon" },
          debutLe: "2027-01-01T20:00:00Z",
          devise: "EUR",
          versionEvenement: 1,
          categories: evenement.categories,
        },
      }),
    );
    expect(fait).toEqual({ type: "etat", evenement });
  });

  it("traduit TarifModifie, ignore un type inconnu", () => {
    expect(
      traduireMessageCatalogue(
        JSON.stringify({
          ...enveloppe,
          type: "TarifModifie",
          donnees: { categorieId: "cat1", prixCentimes: 7000, devise: "EUR", versionEvenement: 2 },
        }),
      ),
    ).toEqual({ type: "prix", evenementId: "evt-1", categorieId: "cat1", prixCentimes: 7000 });
    expect(traduireMessageCatalogue(JSON.stringify({ ...enveloppe, type: "Inconnu" }))).toBeNull();
  });
});
