import { createLocalJWKSet, errors, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";

/**
 * Clés publiques de Keycloak qui **survivent à une panne de Keycloak** (dette D-029, scénario D-4).
 *
 * `createRemoteJWKSet` de jose garde les clés 10 minutes, puis les recharge : si Keycloak est
 * arrêté à ce moment, plus aucun jeton n'est vérifiable, alors que les clés connues sont toujours
 * bonnes. Ici :
 * - les clés sont rechargées toutes les `fraicheurMs`, mais **un échec garde les dernières clés
 *   connues** : la vérification continue tant que Keycloak ne les a pas changées ;
 * - un jeton signé par une clé inconnue (rotation des clés) provoque un rechargement immédiat,
 *   au plus une fois par `attenteRechargementMs`, pour qu'un flot de faux jetons ne bombarde pas
 *   Keycloak ;
 * - sans aucune clé connue (premier démarrage, Keycloak arrêté), la vérification échoue.
 *
 * Code recopié dans chaque service de P2 et non partagé : deux services ne partagent que les
 * contrats (ADR 005).
 */
export interface OptionsCles {
  fraicheurMs?: number;
  attenteRechargementMs?: number;
  delaiMs?: number;
  horloge?: () => number;
  charger?: (url: URL, delaiMs: number) => Promise<JSONWebKeySet>;
  surEchec?: (erreur: Error) => void;
}

async function chargerJwks(url: URL, delaiMs: number): Promise<JSONWebKeySet> {
  const reponse = await fetch(url, { signal: AbortSignal.timeout(delaiMs) });
  if (!reponse.ok) throw new Error(`JWKS : HTTP ${reponse.status}`);
  return (await reponse.json()) as JSONWebKeySet;
}

export function creerClesResilientes(url: URL, options: OptionsCles = {}): JWTVerifyGetKey {
  const fraicheurMs = options.fraicheurMs ?? 10 * 60_000;
  const attenteRechargementMs = options.attenteRechargementMs ?? 30_000;
  const delaiMs = options.delaiMs ?? 3_000;
  const horloge = options.horloge ?? Date.now;
  const charger = options.charger ?? chargerJwks;

  let local: JWTVerifyGetKey | null = null;
  let chargeLe = 0;
  let tenteLe = -Infinity;
  let enCours: Promise<void> | null = null;

  /** Recharge les clés ; un échec garde les anciennes, sauf s'il n'y en a aucune. */
  const recharger = (): Promise<void> => {
    enCours ??= (async () => {
      tenteLe = horloge();
      try {
        local = createLocalJWKSet(await charger(url, delaiMs));
        chargeLe = horloge();
      } catch (erreur) {
        options.surEchec?.(erreur as Error);
        if (!local) throw erreur;
      } finally {
        enCours = null;
      }
    })();
    return enCours;
  };

  return async (entete, jeton) => {
    if (!local || horloge() - chargeLe > fraicheurMs) await recharger();
    try {
      return await local!(entete, jeton);
    } catch (erreur) {
      const cleInconnue = erreur instanceof errors.JWKSNoMatchingKey;
      if (!cleInconnue || horloge() - tenteLe < attenteRechargementMs) throw erreur;
      await recharger();
      return local!(entete, jeton);
    }
  };
}
