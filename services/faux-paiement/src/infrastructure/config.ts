import type { Instabilite } from "../domaine/paiement.js";

/** Configuration du service, lue dans les variables d'environnement. */
export interface Config {
  port: number;
  /** Émetteur attendu des jetons de service (Keycloak, ADR 010). */
  authEmetteur: string;
  /** Adresse des clés publiques de Keycloak (JWKS). */
  authJwksUrl: string;
  /** Audience attendue : le jeton doit être destiné à ce service. */
  authAudience: string;
  /**
   * Instabilité simulée (dette D-027, scénario D-1). Par défaut, stable ; réglable sans
   * reconstruire l'image, par exemple pour le test de résilience :
   *   PAIEMENT_TAUX_INDISPONIBILITE=0.3 docker compose up -d faux-paiement
   */
  instabilite: Instabilite;
}

export const CONFIG = Symbol("Config");

/** Taux entre 0 et 1 ; toute autre valeur est refusée au démarrage. */
function taux(valeur: string | undefined, nom: string): number {
  const n = Number(valeur ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`${nom} doit être entre 0 et 1`);
  return n;
}

function duree(valeur: string | undefined, nom: string, parDefaut: number): number {
  const n = Number(valeur ?? parDefaut);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${nom} doit être un entier positif (ms)`);
  return n;
}

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    authEmetteur: env.AUTH_EMETTEUR ?? "http://localhost:8000/auth/realms/ticketrush",
    authJwksUrl:
      env.AUTH_JWKS_URL ??
      "http://localhost:8000/auth/realms/ticketrush/protocol/openid-connect/certs",
    authAudience: env.AUTH_AUDIENCE ?? "ticketrush-faux-paiement",
    instabilite: {
      tauxIndisponibilite: taux(env.PAIEMENT_TAUX_INDISPONIBILITE, "PAIEMENT_TAUX_INDISPONIBILITE"),
      tauxLenteur: taux(env.PAIEMENT_TAUX_LENTEUR, "PAIEMENT_TAUX_LENTEUR"),
      latenceMs: duree(env.PAIEMENT_LATENCE_MS, "PAIEMENT_LATENCE_MS", 0),
      // Au-delà du délai de 2 s du Cœur : la réponse lente provoque un délai dépassé.
      lenteurMs: duree(env.PAIEMENT_LENTEUR_MS, "PAIEMENT_LENTEUR_MS", 5_000),
    },
  };
}
