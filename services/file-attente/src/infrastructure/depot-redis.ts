import type { Redis } from "ioredis";

import type { Vente } from "../domaine/file.js";
import type { Admission, DepotFile, EtatVenteAnnonce } from "../domaine/ports.js";

/**
 * Stockage de la file dans Redis (ADR 008).
 *
 * - `file:{evenement}`           sorted set : acheteurs triés par score d'entrée
 * - `admis:{evenement}:{acheteur}` jeton d'accès, expire avec le jeton
 * - `vente:{evenement}`          hash : ouverture, débit d'admission, organisation propriétaire
 * - `ventes`                     set des ventes configurées
 * - `verrou:{nom}`               verrou de courte durée du worker d'admission
 * - `stock:{evenement}`          hash : capacité, sa version, variation cumulée (stock restant)
 * - `stock:vu:{message}`         faits de vente déjà appliqués au stock (7 jours)
 */

/** Applique une variation une seule fois, en une opération atomique (idempotence, ADR 007). */
const SCRIPT_VARIATION = `
if not redis.call('SET', KEYS[1], '1', 'NX', 'EX', 604800) then return 0 end
redis.call('HINCRBY', KEYS[2], 'variation', ARGV[1])
return 1
`;

/**
 * État annoncé par le Cœur, seulement si la version de l'événement est plus récente (ADR 014) :
 * capacité, organisation propriétaire, et ouverture de la vente si elle est fournie (D-014).
 * KEYS : stock, vente, ventes. ARGV : capacité, version, organisation, ouverture (ms), débit par
 * défaut, identifiant de la vente. Une chaîne vide signifie « absent ».
 */
const SCRIPT_ETAT_VENTE = `
local connue = tonumber(redis.call('HGET', KEYS[1], 'version') or '0')
if tonumber(ARGV[2]) <= connue then return 0 end
redis.call('HSET', KEYS[1], 'capacite', ARGV[1], 'version', ARGV[2])
if ARGV[3] ~= '' then redis.call('HSET', KEYS[2], 'organisationId', ARGV[3]) end
if ARGV[4] ~= '' then
  redis.call('HSET', KEYS[2], 'ouvertureLe', ARGV[4])
  redis.call('HSETNX', KEYS[2], 'debitParSeconde', ARGV[5])
  redis.call('SADD', KEYS[3], ARGV[6])
end
return 1
`;

type Script = (...args: (string | number)[]) => Promise<number>;
export class DepotFileRedis implements DepotFile {
  private readonly variation: Script;
  private readonly etatVente: Script;

  constructor(private readonly redis: Redis) {
    redis.defineCommand("fileVariationStock", { numberOfKeys: 2, lua: SCRIPT_VARIATION });
    redis.defineCommand("fileEtatVente", { numberOfKeys: 3, lua: SCRIPT_ETAT_VENTE });
    const commandes = redis as unknown as Record<string, Script>;
    this.variation = commandes.fileVariationStock!.bind(redis);
    this.etatVente = commandes.fileEtatVente!.bind(redis);
  }

  async configurerVente(vente: Vente): Promise<void> {
    await this.redis
      .multi()
      .hset(`vente:${vente.evenementId}`, {
        ouvertureLe: vente.ouvertureLe.getTime(),
        debitParSeconde: vente.debitParSeconde,
      })
      .sadd("ventes", vente.evenementId)
      .exec();
  }

  async lireVente(evenementId: string): Promise<Vente | null> {
    const h = await this.redis.hgetall(`vente:${evenementId}`);
    if (!h.ouvertureLe || !h.debitParSeconde) return null;
    return {
      evenementId,
      ouvertureLe: new Date(Number(h.ouvertureLe)),
      debitParSeconde: Number(h.debitParSeconde),
    };
  }

  ventesConfigurees(): Promise<string[]> {
    return this.redis.smembers("ventes");
  }

  async entrer(evenementId: string, acheteurId: string, score: number): Promise<void> {
    // NX : n'ajoute jamais un acheteur déjà présent, et ne change pas sa place.
    await this.redis.zadd(`file:${evenementId}`, "NX", score, acheteurId);
  }

  async position(evenementId: string, acheteurId: string): Promise<number | null> {
    const rang = await this.redis.zrank(`file:${evenementId}`, acheteurId);
    return rang === null ? null : rang + 1;
  }

  premiers(evenementId: string, nombre: number): Promise<string[]> {
    return this.redis.zrange(`file:${evenementId}`, 0, nombre - 1);
  }

  longueur(evenementId: string): Promise<number> {
    return this.redis.zcard(`file:${evenementId}`);
  }

  async admettre(
    evenementId: string,
    admissions: { acheteurId: string; admission: Admission; dureeSec: number }[],
  ): Promise<void> {
    // Une seule transaction : un acheteur n'est retiré de la file que si son
    // admission est enregistrée en même temps. Aucun acheteur perdu en cas de panne.
    const transaction = this.redis.multi();
    for (const { acheteurId, admission, dureeSec } of admissions) {
      transaction.set(
        `admis:${evenementId}:${acheteurId}`,
        JSON.stringify(admission),
        "EX",
        dureeSec,
      );
    }
    transaction.zrem(`file:${evenementId}`, ...admissions.map((a) => a.acheteurId));
    await transaction.exec();
  }

  async lireAdmission(evenementId: string, acheteurId: string): Promise<Admission | null> {
    const brut = await this.redis.get(`admis:${evenementId}:${acheteurId}`);
    return brut ? (JSON.parse(brut) as Admission) : null;
  }

  async appliquerVariationStock(
    messageId: string,
    evenementId: string,
    variation: number,
  ): Promise<boolean> {
    return (await this.variation(`stock:vu:${messageId}`, `stock:${evenementId}`, variation)) === 1;
  }

  async enregistrerEtatVente(etat: EtatVenteAnnonce): Promise<boolean> {
    const id = etat.evenementId;
    const resultat = await this.etatVente(
      `stock:${id}`,
      `vente:${id}`,
      "ventes",
      etat.capacite,
      etat.version,
      etat.organisationId ?? "",
      etat.ouvertureLe ? etat.ouvertureLe.getTime() : "",
      etat.debitParDefaut,
      id,
    );
    return resultat === 1;
  }

  async proprietaire(evenementId: string): Promise<string | null> {
    return this.redis.hget(`vente:${evenementId}`, "organisationId");
  }

  async stockRestant(evenementId: string): Promise<number | null> {
    const [capacite, variation] = await this.redis.hmget(
      `stock:${evenementId}`,
      "capacite",
      "variation",
    );
    if (capacite === null) return null;
    return Number(capacite) + Number(variation ?? 0);
  }

  async prendreVerrou(nom: string, dureeMs: number): Promise<boolean> {
    return (await this.redis.set(`verrou:${nom}`, "1", "PX", dureeMs, "NX")) === "OK";
  }
}
