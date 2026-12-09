import { describe, expect, it, vi } from "vitest";

import type { DepotMiseEnVente } from "../domaine/ports.js";
import { MettreEnVente } from "./mettre-en-vente.js";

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
    {
      categorieId: "cat1",
      libelle: "Catégorie 1",
      placement: "numerote" as const,
      capacite: 2,
      prixCentimes: 6500,
    },
  ],
};

function depot(): DepotMiseEnVente {
  return {
    ouvrir: vi.fn(async (_e, places) => places.length),
    changerPrix: vi.fn(async () => undefined),
  };
}

describe("MettreEnVente (D-022)", () => {
  it("crée toutes les places d'un événement publié et fixe les prix", async () => {
    const d = depot();
    const creees = await new MettreEnVente(d).executer({ type: "etat", evenement });

    expect(creees).toBe(5);
    expect(d.ouvrir).toHaveBeenCalledWith(evenement, [
      { categorieId: "fosse", numero: null },
      { categorieId: "fosse", numero: null },
      { categorieId: "fosse", numero: null },
      { categorieId: "cat1", numero: "A-1" },
      { categorieId: "cat1", numero: "A-2" },
    ]);
    expect(d.changerPrix).toHaveBeenCalledWith("evt-1", "cat1", 6500);
  });

  it("suit un changement de tarif sans créer de places", async () => {
    const d = depot();
    await new MettreEnVente(d).executer({
      type: "prix",
      evenementId: "evt-1",
      categorieId: "cat1",
      prixCentimes: 7000,
    });
    expect(d.changerPrix).toHaveBeenCalledWith("evt-1", "cat1", 7000);
    expect(d.ouvrir).not.toHaveBeenCalled();
  });
});
