import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demarrerPostgres, dockerDisponible } from "../../test/postgres-de-test.js";
import { placesDeLaCategorie } from "../domaine/mise-en-vente.js";
import { DepotMiseEnVentePostgres } from "./depot-mise-en-vente-postgres.js";
import { migrerReservation } from "./migrations-reservation.js";
import { categorie, siege } from "./schema.js";

/** Mise en vente d'un événement publié (D-022) sur un vrai PostgreSQL. */
describe.skipIf(!(await dockerDisponible()))("DepotMiseEnVentePostgres (PostgreSQL réel)", () => {
  let db: NodePgDatabase;
  let depot: DepotMiseEnVentePostgres;
  let arreter: () => Promise<void>;

  beforeAll(async () => {
    ({ db, arreter } = await demarrerPostgres());
    await migrerReservation(db);
    depot = new DepotMiseEnVentePostgres(db, randomUUID);
  });

  afterAll(async () => arreter?.());

  function evenement() {
    return {
      evenementId: randomUUID(),
      organisationId: randomUUID(),
      categories: [
        {
          categorieId: randomUUID(),
          libelle: "Fosse",
          placement: "libre" as const,
          capacite: 30,
          prixCentimes: 4500,
        },
        {
          categorieId: randomUUID(),
          libelle: "Catégorie 1",
          placement: "numerote" as const,
          capacite: 150,
          prixCentimes: 6500,
        },
      ],
    };
  }

  it("crée les catégories et toutes leurs places, une seule fois même si le message est relivré", async () => {
    const e = evenement();
    const places = e.categories.flatMap(placesDeLaCategorie);

    expect(await depot.ouvrir(e, places)).toBe(180);
    expect(await depot.ouvrir(e, places)).toBe(0);

    const creees = await db.select().from(siege).where(eq(siege.evenementId, e.evenementId));
    expect(creees).toHaveLength(180);
    expect(creees.every((p) => p.statut === "libre")).toBe(true);
    expect(creees.every((p) => p.organisationId === e.organisationId)).toBe(true);
  });

  it("ajoute seulement une catégorie nouvelle, et suit les prix", async () => {
    const e = evenement();
    await depot.ouvrir(e, e.categories.flatMap(placesDeLaCategorie));
    const ajoutee = {
      categorieId: randomUUID(),
      libelle: "Balcon",
      placement: "numerote" as const,
      capacite: 10,
      prixCentimes: 3000,
    };
    const modifie = { ...e, categories: [...e.categories, ajoutee] };

    expect(await depot.ouvrir(modifie, modifie.categories.flatMap(placesDeLaCategorie))).toBe(10);

    await depot.changerPrix(e.evenementId, ajoutee.categorieId, 3500);
    const [balcon] = await db.select().from(categorie).where(eq(categorie.id, ajoutee.categorieId));
    expect(balcon?.prixCentimes).toBe(3500);
  });
});
