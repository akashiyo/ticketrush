import { randomUUID } from "node:crypto";

import type {
  BilletEmis,
  BlocageExpire,
  EvenementPublie,
  PlaceBloquee,
} from "@ticketrush/contrats";

/** Fabriques de messages conformes au contrat AsyncAPI du Cœur, pour les tests. */
export const ORGA_A = "6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e01";
export const ORGA_B = "6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e02";
export const CATEGORIE_FOSSE = "0b6c1f3e-1d2a-4c5b-8e9f-000000000001";
export const CATEGORIE_GRADIN = "0b6c1f3e-1d2a-4c5b-8e9f-000000000002";

interface Base {
  evenementId: string;
  organisationId?: string;
  survenuLe?: Date;
  id?: string;
}

const enveloppe = (b: Base) => ({
  id: b.id ?? randomUUID(),
  versionSchema: 1 as const,
  survenuLe: (b.survenuLe ?? new Date()).toISOString(),
  evenementId: b.evenementId,
  organisationId: b.organisationId ?? ORGA_A,
});

export const placeBloquee = (b: Base & { categorieId?: string }): PlaceBloquee => ({
  ...enveloppe(b),
  type: "PlaceBloquee",
  donnees: {
    reservationId: randomUUID(),
    siegeId: randomUUID(),
    categorieId: b.categorieId ?? CATEGORIE_FOSSE,
    bloqueJusqua: new Date(Date.now() + 600_000).toISOString(),
  },
});

export const blocageExpire = (b: Base & { categorieId?: string }): BlocageExpire => ({
  ...enveloppe(b),
  type: "BlocageExpire",
  donnees: {
    reservationId: randomUUID(),
    siegeId: randomUUID(),
    categorieId: b.categorieId ?? CATEGORIE_FOSSE,
  },
});

export const billetEmis = (
  b: Base & { categorieId?: string; prixCentimes?: number },
): BilletEmis => ({
  ...enveloppe(b),
  type: "BilletEmis",
  donnees: {
    billetId: randomUUID(),
    reservationId: randomUUID(),
    siegeId: randomUUID(),
    categorieId: b.categorieId ?? CATEGORIE_FOSSE,
    acheteurId: "acheteur-test",
    prixCentimes: b.prixCentimes ?? 5_000,
    devise: "EUR",
  },
});

export const evenementPublie = (
  b: Base & { titre?: string; version?: number },
): EvenementPublie => ({
  ...enveloppe(b),
  type: "EvenementPublie",
  donnees: {
    titre: b.titre ?? "Concert de test",
    salle: { salleId: randomUUID(), nom: "Salle de test", ville: "Paris" },
    debutLe: "2027-06-01T20:00:00.000Z",
    categories: [
      {
        categorieId: CATEGORIE_FOSSE,
        libelle: "Fosse",
        placement: "libre",
        capacite: 100,
        prixCentimes: 5_000,
      },
      {
        categorieId: CATEGORIE_GRADIN,
        libelle: "Gradin",
        placement: "numerote",
        capacite: 300,
        prixCentimes: 8_000,
      },
    ],
    devise: "EUR",
    versionEvenement: b.version ?? 1,
  },
});
