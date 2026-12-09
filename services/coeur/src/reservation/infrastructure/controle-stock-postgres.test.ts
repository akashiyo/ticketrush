import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demarrerPostgres, dockerDisponible } from "../../test/postgres-de-test.js";
import { creerVenteDeTest } from "../../test/vente-de-test.js";
import { ControleStockPostgres } from "./controle-stock-postgres.js";
import { migrerReservation } from "./migrations-reservation.js";

/** Contrôle continu de l'invariant zéro survente (ADR 003, 018) sur un vrai PostgreSQL. */
describe.skipIf(!(await dockerDisponible()))("ControleStockPostgres (PostgreSQL réel)", () => {
  let db: NodePgDatabase;
  let controle: ControleStockPostgres;
  let arreter: () => Promise<void>;

  beforeAll(async () => {
    ({ db, arreter } = await demarrerPostgres());
    await migrerReservation(db);
    controle = new ControleStockPostgres(db);
  });

  afterAll(async () => arreter?.());

  async function reserver(evenementId: string, siegeId: string, statut: string) {
    const id = randomUUID();
    await db.execute(sql`
      INSERT INTO reservation.reservation
        (id, evenement_id, acheteur_id, siege_id, statut, prix_centimes, bloque_jusqua)
      VALUES (${id}, ${evenementId}, 'acheteur', ${siegeId}, ${statut}, 6500, now())`);
    return id;
  }

  async function emettreBillet(evenementId: string, siegeId: string, reservationId: string) {
    await db.execute(sql`
      INSERT INTO reservation.billet
        (id, reservation_id, evenement_id, siege_id, prix_centimes, acheteur_id)
      VALUES (${randomUUID()}, ${reservationId}, ${evenementId}, ${siegeId}, 6500, 'acheteur')`);
  }

  it("compte les places par statut et ne voit aucune violation dans une vente saine", async () => {
    const { evenementId, sieges } = await creerVenteDeTest(db, { places: 3 });
    const payee = await reserver(evenementId, sieges[0]!, "payee");
    const enCours = await reserver(evenementId, sieges[1]!, "en_attente_paiement");
    await db.execute(sql`
      UPDATE reservation.siege SET statut = 'vendu', reservation_id = ${payee}
      WHERE id = ${sieges[0]!}`);
    await db.execute(sql`
      UPDATE reservation.siege
      SET statut = 'bloque', reservation_id = ${enCours}, bloque_jusqua = now() + interval '10 minutes'
      WHERE id = ${sieges[1]!}`);
    await emettreBillet(evenementId, sieges[0]!, payee);

    const places = (await controle.placesParStatut()).find((p) => p.evenementId === evenementId);
    expect(places).toEqual({ evenementId, libres: 1, bloquees: 1, vendues: 1 });
    expect(await controle.violations()).toEqual({
      doublons: 0,
      billetsAuDelaDuStock: 0,
      billetsSansPaiement: 0,
      venduesSansBillet: 0,
    });
  });

  it("détecte un billet sans paiement et une place vendue sans billet", async () => {
    const { evenementId, sieges } = await creerVenteDeTest(db, { places: 2 });
    const nonPayee = await reserver(evenementId, sieges[0]!, "en_attente_paiement");
    await emettreBillet(evenementId, sieges[0]!, nonPayee);
    const payee = await reserver(evenementId, sieges[1]!, "payee");
    await db.execute(sql`
      UPDATE reservation.siege SET statut = 'vendu', reservation_id = ${payee}
      WHERE id = ${sieges[1]!}`);

    expect(await controle.violations()).toMatchObject({
      billetsSansPaiement: 1,
      venduesSansBillet: 1,
    });
  });
});
