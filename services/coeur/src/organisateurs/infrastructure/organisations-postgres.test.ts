import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { demarrerPostgres, dockerDisponible } from "../../test/postgres-de-test.js";
import { DepotEvenementsPostgres } from "./depot-evenements-postgres.js";
import { chargerOrganisateursDemo } from "./donnees-demo.js";
import { identifiantOrganisationPour } from "./identifiant-organisation.js";
import { migrerOrganisateurs } from "./initialisation-organisateurs.js";

const ALPHA = "6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e01";

/**
 * Scénario S-7 (ADR 024) sur un vrai PostgreSQL : l'organisation créée par une inscription est
 * sous la RLS (invisible des autres), la demande rejouée n'ajoute rien, et une inscription ne
 * peut ni renommer ni s'approprier une organisation existante.
 */
describe.skipIf(!(await dockerDisponible()))(
  "Organisations créées par l'inscription (S-7, PostgreSQL réel)",
  () => {
    let db: NodePgDatabase;
    let arreter: () => Promise<void>;
    let depot: DepotEvenementsPostgres;

    /** Ce que voit le rôle applicatif sous l'identité d'une organisation (RLS). */
    const vues = (organisationId: string) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT set_config('app.organisation_id', ${organisationId}, true)`);
        await tx.execute(sql.raw("SET LOCAL ROLE organisateurs_app"));
        const organisations = await tx.execute(sql`SELECT id, nom FROM organisateurs.organisation`);
        const audit = await tx.execute(
          sql`SELECT action FROM organisateurs.audit WHERE objet = 'organisation'`,
        );
        return { organisations: organisations.rows, audit: audit.rows };
      });

    beforeAll(async () => {
      ({ db, arreter } = await demarrerPostgres());
      await migrerOrganisateurs(db);
      await chargerOrganisateursDemo(db);
      depot = new DepotEvenementsPostgres(db);
    }, 120_000);

    afterAll(async () => arreter?.());

    it("crée l'organisation, une seule fois, avec une ligne d'audit", async () => {
      const id = identifiantOrganisationPour("nina");
      await depot.creerOrganisation("nina", { id, nom: "Les Nuits du Port" });
      await depot.creerOrganisation("nina", { id, nom: "Les Nuits du Port" });
      expect(await vues(id)).toEqual({
        organisations: [{ id, nom: "Les Nuits du Port" }],
        audit: [{ action: "inscription" }],
      });
    });

    it("reste invisible d'une autre organisation", async () => {
      const { organisations } = await vues(ALPHA);
      expect(organisations).toEqual([{ id: ALPHA, nom: "Alpha Productions" }]);
    });

    it("ne renomme ni ne s'approprie une organisation existante", async () => {
      await depot.creerOrganisation("intrus", { id: ALPHA, nom: "Piratée" });
      expect(await vues(ALPHA)).toEqual({
        organisations: [{ id: ALPHA, nom: "Alpha Productions" }],
        audit: [],
      });
    });
  },
);
