import { Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { Redis } from "ioredis";

import { Analytique } from "./application/analytique.js";
import { DEPOT_AGREGATS, type DepotAgregats, HORLOGE, type Horloge } from "./domaine/ports.js";
import { CONFIG, type Config, lireConfig } from "./infrastructure/config.js";
import { ConsommateurVentes } from "./infrastructure/consommateur-kafka.js";
import { DepotAgregatsRedis } from "./infrastructure/depot-redis.js";
import { AnalytiqueController } from "./infrastructure/http/analytique.controller.js";
import {
  creerVerificateurKeycloak,
  GardeOrganisateur,
  VERIFICATEUR_JETON,
} from "./infrastructure/http/authentification.js";
import { PublicsController } from "./infrastructure/http/publics.controller.js";
import { MetriquesAnalytique } from "./infrastructure/metriques.js";

export const REDIS = Symbol("Redis");

/** Le consommateur Kafka est séparé : les tests d'API démarrent le module sans broker. */
export const fournisseursDeBase = [
  { provide: CONFIG, useFactory: () => lireConfig() },
  { provide: HORLOGE, useValue: (() => Date.now()) satisfies Horloge },
  {
    provide: REDIS,
    useFactory: (config: Config) => new Redis(config.redisUrl, { maxRetriesPerRequest: 2 }),
    inject: [CONFIG],
  },
  {
    provide: DEPOT_AGREGATS,
    useFactory: (redis: Redis) => new DepotAgregatsRedis(redis),
    inject: [REDIS],
  },
  {
    provide: Analytique,
    useFactory: (depot: DepotAgregats, horloge: Horloge) => new Analytique(depot, horloge),
    inject: [DEPOT_AGREGATS, HORLOGE],
  },
  {
    provide: VERIFICATEUR_JETON,
    useFactory: (config: Config) => creerVerificateurKeycloak(config),
    inject: [CONFIG],
  },
  GardeOrganisateur,
  MetriquesAnalytique,
];

/** Assemblage : le domaine ne connaît que ses ports, l'infrastructure est branchée ici (ADR 020). */
@Module({
  controllers: [AnalytiqueController, PublicsController],
  providers: [...fournisseursDeBase, ConsommateurVentes],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
