/** Configuration du service, lue dans les variables d'environnement. */
export interface Config {
  port: number;
  redisUrl: string;
  /** Brokers Redpanda (ADR 006). */
  kafkaBrokers: string[];
  /** Groupe de consommateurs : sa position de lecture survit aux redémarrages (ADR 019). */
  kafkaGroupe: string;
  /** Jetons des organisateurs, émis par Keycloak (ADR 010). */
  authEmetteur: string;
  authJwksUrl: string;
  authAudience: string;
  /** Intervalle entre deux envois du flux en direct : une mise à jour par seconde (ADR 019). */
  fluxIntervalleMs: number;
}

export const CONFIG = Symbol("Config");

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    kafkaBrokers: (env.KAFKA_BROKERS ?? "localhost:19092").split(",").filter(Boolean),
    kafkaGroupe: env.KAFKA_GROUPE ?? "ticketrush-analytique",
    authEmetteur: env.AUTH_EMETTEUR ?? "http://localhost:8000/auth/realms/ticketrush",
    authJwksUrl:
      env.AUTH_JWKS_URL ??
      "http://localhost:8000/auth/realms/ticketrush/protocol/openid-connect/certs",
    authAudience: env.AUTH_AUDIENCE ?? "ticketrush-api",
    fluxIntervalleMs: Number(env.FLUX_INTERVALLE_MS ?? 1000),
  };
}
