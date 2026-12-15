import { readFileSync } from "node:fs";

/** Configuration du service, lue dans les variables d'environnement. */
export interface Config {
  port: number;
  redisUrl: string;
  /** Jetons des acheteurs et organisateurs, émis par Keycloak (ADR 010). */
  authEmetteur: string;
  authJwksUrl: string;
  authAudience: string;
  /** Émetteur des jetons d'admission signés par la File (ADR 011). */
  jetonEmetteur: string;
  /** Durée de validité d'un jeton d'admission : 10 minutes (ADR 011). */
  jetonDureeSec: number;
  /** Clé privée EC P-256 (PKCS#8) des jetons d'admission. Absente : clé générée au démarrage. */
  jetonClePriveePem: string | undefined;
  /**
   * Brokers Redpanda (ADR 006) : suivi du stock restant (vente complète) et publication des
   * mesures de la file (D-033). Vide : pas de Kafka (tests) ; la file fonctionne sans.
   */
  kafkaBrokers: string[];
  /** Intervalle de publication des mesures de la file ; 0 désactive la publication. */
  mesuresIntervalleMs: number;
  /** Débit d'une vente ouverte par EvenementPublie, tant qu'aucun n'est réglé (ADR 008). */
  debitParDefaut: number;
  /** Intervalle entre deux tours d'admission ; 0 désactive le worker. */
  admissionIntervalleMs: number;
  /** Preuve de travail ALTCHA exigée à l'entrée de la file (ADR 012). */
  altchaActif: boolean;
  /** Secret HMAC qui signe les défis ALTCHA. Absent : secret généré au démarrage. */
  altchaSecret: string | undefined;
  /** Difficulté : compteur maximal que le navigateur doit essayer (plus grand = plus long). */
  altchaDifficulte: number;
  /** Durée de validité d'un défi, en secondes. */
  altchaDureeSec: number;
}

export const CONFIG = Symbol("Config");

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    authEmetteur: env.AUTH_EMETTEUR ?? "http://localhost:8000/auth/realms/ticketrush",
    authJwksUrl:
      env.AUTH_JWKS_URL ??
      "http://localhost:8000/auth/realms/ticketrush/protocol/openid-connect/certs",
    authAudience: env.AUTH_AUDIENCE ?? "ticketrush-api",
    jetonEmetteur: env.JETON_EMETTEUR ?? "ticketrush-file-attente",
    jetonDureeSec: Number(env.JETON_DUREE_SEC ?? 600),
    jetonClePriveePem: secret(env, "JETON_CLE_PRIVEE_PEM")?.replace(/\\n/g, "\n"),
    kafkaBrokers: (env.KAFKA_BROKERS ?? "").split(",").filter(Boolean),
    mesuresIntervalleMs: Number(env.MESURES_INTERVALLE_MS ?? 1000),
    admissionIntervalleMs: Number(env.ADMISSION_INTERVALLE_MS ?? 1000),
    debitParDefaut: Number(env.DEBIT_PAR_DEFAUT ?? 200),
    // Désactivable uniquement par une valeur explicite (mode de test de charge, ADR 012).
    altchaActif: env.ALTCHA_ACTIF !== "false",
    altchaSecret: secret(env, "ALTCHA_SECRET"),
    altchaDifficulte: Number(env.ALTCHA_DIFFICULTE ?? 100_000),
    altchaDureeSec: Number(env.ALTCHA_DUREE_SEC ?? 300),
  };
}

/**
 * Secret lu dans la variable `NOM`, ou dans le fichier désigné par `NOM_FICHIER` (secrets
 * Docker, montés sous /run/secrets). Vide : la File en génère un au démarrage (dette D-015),
 * ce qui ne convient qu'à une seule instance qu'on ne redémarre pas pendant une vente.
 */
function secret(env: NodeJS.ProcessEnv, nom: string): string | undefined {
  const fichier = env[`${nom}_FICHIER`];
  if (fichier) return readFileSync(fichier, "utf8").trim() || undefined;
  return env[nom] || undefined;
}
