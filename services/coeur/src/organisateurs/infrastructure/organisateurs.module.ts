import { randomUUID } from "node:crypto";

import { Module } from "@nestjs/common";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { BASE } from "../../commun/base-de-donnees.js";
import { CONFIG, type Config } from "../../commun/config.js";
import { creerFournisseurJetonService } from "../../commun/jeton-service.js";
import {
  ReservationModule,
  STATISTIQUES_VENTES,
  type StatistiquesVentes,
} from "../../reservation/api/index.js";
import { GestionEvenements } from "../application/gestion-evenements.js";
import { InscriptionOrganisateurs } from "../application/inscription-organisateurs.js";
import {
  ANNUAIRE_COMPTES,
  type AnnuaireComptes,
  DEPOT_EVENEMENTS,
  type DepotEvenements,
  LECTURE_VENTES,
  type LectureVentes,
} from "../domaine/ports.js";
import { AnnuaireKeycloak } from "./annuaire-keycloak.js";
import { DepotEvenementsPostgres } from "./depot-evenements-postgres.js";
import { InscriptionController } from "./http/inscription.controller.js";
import { identifiantOrganisationPour } from "./identifiant-organisation.js";
import { OrganisateursController } from "./http/organisateurs.controller.js";
import { InitialisationOrganisateurs } from "./initialisation-organisateurs.js";
import { VentesReservation } from "./ventes-reservation.js";

/** Assemblage du module Organisateurs : back-office multi-tenant (ADR 016, 023). */
@Module({
  imports: [ReservationModule],
  controllers: [OrganisateursController, InscriptionController],
  providers: [
    InitialisationOrganisateurs,
    {
      provide: DEPOT_EVENEMENTS,
      useFactory: (db: NodePgDatabase) => new DepotEvenementsPostgres(db),
      inject: [BASE],
    },
    {
      provide: LECTURE_VENTES,
      useFactory: (statistiques: StatistiquesVentes) => new VentesReservation(statistiques),
      inject: [STATISTIQUES_VENTES],
    },
    {
      provide: ANNUAIRE_COMPTES,
      useFactory: (config: Config) =>
        new AnnuaireKeycloak({
          urlAdmin: config.inscriptionAdminUrl,
          jeton: creerFournisseurJetonService({
            urlJeton: config.inscriptionJetonUrl,
            clientId: config.inscriptionClientId,
            clientSecret: config.inscriptionClientSecret,
          }),
        }),
      inject: [CONFIG],
    },
    {
      provide: InscriptionOrganisateurs,
      useFactory: (depot: DepotEvenements, annuaire: AnnuaireComptes) =>
        new InscriptionOrganisateurs(depot, annuaire, identifiantOrganisationPour),
      inject: [DEPOT_EVENEMENTS, ANNUAIRE_COMPTES],
    },
    {
      provide: GestionEvenements,
      useFactory: (depot: DepotEvenements, ventes: LectureVentes) =>
        new GestionEvenements(depot, ventes, randomUUID, () => new Date()),
      inject: [DEPOT_EVENEMENTS, LECTURE_VENTES],
    },
  ],
})
export class OrganisateursModule {}
