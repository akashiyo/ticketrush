import { randomUUID } from "node:crypto";

import { Module } from "@nestjs/common";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Redis } from "ioredis";

import { BASE } from "../../commun/base-de-donnees.js";
import { REDIS } from "../../commun/commun.module.js";
import { CONFIG, type Config } from "../../commun/config.js";
import { BloquerPlace } from "../application/bloquer-place.js";
import { MettreEnVente } from "../application/mettre-en-vente.js";
import { PayerReservation } from "../application/payer-reservation.js";
import {
  DEPOT_RESERVATIONS,
  DEPOT_SIEGES,
  type DepotReservations,
  type DepotSieges,
  GENERATEUR_ID,
  type GenerateurId,
  HORLOGE,
  type Horloge,
  LECTURE_PLAN,
  PASSERELLE_PAIEMENT,
  REGISTRE_JETONS,
  type RegistreJetonsConsommes,
  STATISTIQUES_VENTES,
  type PasserelleDePaiement,
  VERIFICATEUR_ADMISSION,
  type VerificateurAdmission,
} from "../domaine/ports.js";
import { ControleStockPostgres } from "./controle-stock-postgres.js";
import { DepotMiseEnVentePostgres } from "./depot-mise-en-vente-postgres.js";
import { DepotReservationsPostgres } from "./depot-reservations-postgres.js";
import { DepotSiegesPostgres } from "./depot-sieges-postgres.js";
import { ReservationsController } from "./http/reservations.controller.js";
import { LecturePlanEnCache } from "./lecture-plan-en-cache.js";
import { LecturePlanPostgres } from "./lecture-plan-postgres.js";
import { JaugesStock } from "./metriques-reservation.js";
import { MiseEnVenteKafka } from "./mise-en-vente-kafka.js";
import { InitialisationReservation } from "./migrations-reservation.js";
import { Disjoncteur } from "./paiement/disjoncteur.js";
import { creerFournisseurJetonService } from "../../commun/jeton-service.js";
import { PasserelleFauxPaiement } from "./paiement/passerelle-faux-paiement.js";
import { RegistreJetonsRedis } from "./registre-jetons-redis.js";
import { StatistiquesVentesPostgres } from "./statistiques-ventes-postgres.js";
import { TachesPeriodiques } from "./taches-periodiques.js";
import { creerVerificateurAdmissionFile } from "./verificateur-admission-jose.js";

/** Assemblage du module Réservation : le domaine ne connaît que ses ports (ADR 020). */
@Module({
  controllers: [ReservationsController],
  providers: [
    InitialisationReservation,
    TachesPeriodiques,
    { provide: GENERATEUR_ID, useValue: (() => randomUUID()) satisfies GenerateurId },
    { provide: HORLOGE, useValue: (() => new Date()) satisfies Horloge },

    // Adaptateurs PostgreSQL
    {
      provide: DepotSiegesPostgres,
      useFactory: (db: NodePgDatabase, nouvelId: GenerateurId) =>
        new DepotSiegesPostgres(db, nouvelId),
      inject: [BASE, GENERATEUR_ID],
    },
    { provide: DEPOT_SIEGES, useExisting: DepotSiegesPostgres },
    {
      provide: DEPOT_RESERVATIONS,
      useFactory: (db: NodePgDatabase, nouvelId: GenerateurId) =>
        new DepotReservationsPostgres(db, nouvelId),
      inject: [BASE, GENERATEUR_ID],
    },

    // Plan de salle : lecture PostgreSQL derrière un cache de 2 s (décorateur)
    {
      provide: LECTURE_PLAN,
      useFactory: (db: NodePgDatabase) => new LecturePlanEnCache(new LecturePlanPostgres(db)),
      inject: [BASE],
    },

    // Contrôle continu du stock et métriques métier (ADR 017, 018)
    {
      provide: ControleStockPostgres,
      useFactory: (db: NodePgDatabase) => new ControleStockPostgres(db),
      inject: [BASE],
    },
    JaugesStock,

    // Ventes par événement, lues par le dashboard des organisateurs
    {
      provide: STATISTIQUES_VENTES,
      useFactory: (db: NodePgDatabase) => new StatistiquesVentesPostgres(db),
      inject: [BASE],
    },

    // Jeton d'accès de la File (ADR 011)
    {
      provide: VERIFICATEUR_ADMISSION,
      useFactory: (config: Config) =>
        creerVerificateurAdmissionFile(config.admissionJwksUrl, config.admissionEmetteur),
      inject: [CONFIG],
    },

    // Prestataire de paiement (ADR 005)
    {
      provide: PASSERELLE_PAIEMENT,
      useFactory: (config: Config) =>
        new PasserelleFauxPaiement({
          url: config.paiementUrl,
          obtenirJeton: creerFournisseurJetonService({
            urlJeton: config.paiementJetonUrl,
            clientId: config.paiementClientId,
            clientSecret: config.paiementClientSecret,
          }),
          disjoncteur: new Disjoncteur(),
        }),
      inject: [CONFIG],
    },

    // Mise en vente des événements publiés (D-022, ADR 023)
    {
      provide: MettreEnVente,
      useFactory: (db: NodePgDatabase, nouvelId: GenerateurId) =>
        new MettreEnVente(new DepotMiseEnVentePostgres(db, nouvelId)),
      inject: [BASE, GENERATEUR_ID],
    },
    MiseEnVenteKafka,

    // Anti-rejeu des jetons d'accès (ADR 011)
    {
      provide: REGISTRE_JETONS,
      useFactory: (redis: Redis) => new RegistreJetonsRedis(redis),
      inject: [REDIS],
    },

    // Cas d'usage
    {
      provide: BloquerPlace,
      useFactory: (
        verificateur: VerificateurAdmission,
        registre: RegistreJetonsConsommes,
        depot: DepotSieges,
        nouvelId: GenerateurId,
      ) => new BloquerPlace(verificateur, registre, depot, nouvelId),
      inject: [VERIFICATEUR_ADMISSION, REGISTRE_JETONS, DEPOT_SIEGES, GENERATEUR_ID],
    },
    {
      provide: PayerReservation,
      useFactory: (depot: DepotReservations, passerelle: PasserelleDePaiement, horloge: Horloge) =>
        new PayerReservation(depot, passerelle, horloge),
      inject: [DEPOT_RESERVATIONS, PASSERELLE_PAIEMENT, HORLOGE],
    },
  ],
  exports: [STATISTIQUES_VENTES],
})
export class ReservationModule {}
