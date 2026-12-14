import type { Redis } from "ioredis";

import type { Compteurs, Fenetre, MiseAJourVente } from "../domaine/agregats.js";
import type { DepotAgregats } from "../domaine/ports.js";
import type { DonneesEvenement, EtatFile, InfoEvenement } from "../domaine/tableau-de-bord.js";

/**
 * Agrégats de l'Analytique dans Redis (ADR 019). Ce sont des données **recalculables** (les faits
 * restent dans Redpanda et PostgreSQL) : chaque clé a une durée de vie.
 *
 * - `analytique:vu:{message}`                       : messages déjà comptés (idempotence), 7 jours,
 *                                                     la rétention de Redpanda
 * - `analytique:evenement:{id}`                     : organisation, titre, catégories, version
 * - `analytique:evenement:{id}:cumul`               : compteurs cumulés
 * - `analytique:evenement:{id}:s:{début}` / `:m:…`  : fenêtres d'une seconde (2 h) et d'une minute (2 j)
 * - `analytique:organisation:{id}:evenements`       : événements de l'organisation
 */
const DUREE = {
  vu: 7 * 24 * 3600,
  long: 30 * 24 * 3600,
  seconde: 2 * 3600,
  minute: 2 * 24 * 3600,
};

const cle = {
  vu: (message: string) => `analytique:vu:${message}`,
  info: (evenement: string) => `analytique:evenement:${evenement}`,
  cumul: (evenement: string) => `analytique:evenement:${evenement}:cumul`,
  seconde: (evenement: string, debut: number) => `analytique:evenement:${evenement}:s:${debut}`,
  minute: (evenement: string, debut: number) => `analytique:evenement:${evenement}:m:${debut}`,
  organisation: (organisation: string) => `analytique:organisation:${organisation}:evenements`,
  file: (evenement: string) => `analytique:evenement:${evenement}:file`,
};

/**
 * « Si le message n'est pas encore connu, l'enregistrer **et** mettre à jour les agrégats ; sinon
 * ne rien faire », en une seule opération atomique (ADR 019) : un crash ne peut ni perdre ni
 * doubler un comptage, un doublon de l'Outbox ou un rejeu est ignoré.
 *
 * KEYS : vu, cumul, info, organisation, seconde ou "", minute ou ""
 * ARGV : durées (vu, long, seconde, minute), organisationId, evenementId,
 *        compteurs JSON (cumul, seconde, minute)
 */
const SCRIPT_VENTE = `
if not redis.call('SET', KEYS[1], '1', 'NX', 'EX', ARGV[1]) then return 0 end
local function incrementer(cle, json, duree)
  for champ, n in pairs(cjson.decode(json)) do redis.call('HINCRBY', cle, champ, n) end
  redis.call('EXPIRE', cle, duree)
end
incrementer(KEYS[2], ARGV[7], ARGV[2])
if KEYS[5] ~= '' then incrementer(KEYS[5], ARGV[8], ARGV[3]) end
if KEYS[6] ~= '' then incrementer(KEYS[6], ARGV[9], ARGV[4]) end
redis.call('HSETNX', KEYS[3], 'organisationId', ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[2])
redis.call('SADD', KEYS[4], ARGV[6])
redis.call('EXPIRE', KEYS[4], ARGV[2])
return 1
`;

/**
 * Enregistre l'état d'un événement si sa version est plus récente (ADR 014) : un message rejoué
 * ou arrivé dans le désordre n'écrase pas un état plus récent.
 *
 * KEYS : info, organisation · ARGV : version, organisationId, titre, debutLe, catégories JSON,
 * evenementId, durée
 */
const SCRIPT_EVENEMENT = `
local connue = tonumber(redis.call('HGET', KEYS[1], 'version') or '0')
if tonumber(ARGV[1]) <= connue then return 0 end
redis.call('HSET', KEYS[1], 'version', ARGV[1], 'organisationId', ARGV[2], 'titre', ARGV[3],
  'debutLe', ARGV[4], 'categories', ARGV[5])
redis.call('EXPIRE', KEYS[1], ARGV[7])
redis.call('SADD', KEYS[2], ARGV[6])
redis.call('EXPIRE', KEYS[2], ARGV[7])
return 1
`;

/**
 * Garde la mesure de la file la plus récente (jauge, D-031) : une mesure rejouée ou arrivée en
 * retard n'écrase pas une plus récente. KEYS : file · ARGV : instant (ms), JSON, durée
 */
const SCRIPT_FILE = `
local connue = tonumber(redis.call('HGET', KEYS[1], 'instant') or '0')
if tonumber(ARGV[1]) <= connue then return 0 end
redis.call('HSET', KEYS[1], 'instant', ARGV[1], 'etat', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1
`;

type Script = (...args: (string | number)[]) => Promise<number>;

function nombres(brut: Record<string, string>): Compteurs {
  return Object.fromEntries(Object.entries(brut).map(([champ, n]) => [champ, Number(n)]));
}

export class DepotAgregatsRedis implements DepotAgregats {
  private readonly vente: Script;
  private readonly evenement: Script;
  private readonly mesureFile: Script;

  constructor(private readonly redis: Redis) {
    // defineCommand envoie le script une fois, puis l'appelle par son empreinte (EVALSHA).
    redis.defineCommand("analytiqueVente", { numberOfKeys: 6, lua: SCRIPT_VENTE });
    redis.defineCommand("analytiqueEvenement", { numberOfKeys: 2, lua: SCRIPT_EVENEMENT });
    redis.defineCommand("analytiqueFile", { numberOfKeys: 1, lua: SCRIPT_FILE });
    const commandes = redis as unknown as Record<string, Script>;
    this.vente = commandes.analytiqueVente!.bind(redis);
    this.evenement = commandes.analytiqueEvenement!.bind(redis);
    this.mesureFile = commandes.analytiqueFile!.bind(redis);
  }

  async appliquerVente(maj: MiseAJourVente): Promise<boolean> {
    const e = maj.evenementId;
    const resultat = await this.vente(
      cle.vu(maj.messageId),
      cle.cumul(e),
      cle.info(e),
      cle.organisation(maj.organisationId),
      maj.seconde ? cle.seconde(e, maj.seconde.debut) : "",
      maj.minute ? cle.minute(e, maj.minute.debut) : "",
      DUREE.vu,
      DUREE.long,
      DUREE.seconde,
      DUREE.minute,
      maj.organisationId,
      e,
      JSON.stringify(maj.cumul),
      JSON.stringify(maj.seconde?.compteurs ?? {}),
      JSON.stringify(maj.minute?.compteurs ?? {}),
    );
    return resultat === 1;
  }

  async enregistrerEvenement(
    evenementId: string,
    info: InfoEvenement,
    version: number,
  ): Promise<boolean> {
    const resultat = await this.evenement(
      cle.info(evenementId),
      cle.organisation(info.organisationId),
      version,
      info.organisationId,
      info.titre ?? "",
      info.debutLe ?? "",
      JSON.stringify(info.categories),
      evenementId,
      DUREE.long,
    );
    return resultat === 1;
  }

  async enregistrerMesureFile(evenementId: string, etat: EtatFile): Promise<boolean> {
    const instant = Date.parse(etat.mesureLe);
    return (
      (await this.mesureFile(
        cle.file(evenementId),
        instant,
        JSON.stringify(etat),
        DUREE.minute,
      )) === 1
    );
  }

  async lireInfo(evenementId: string): Promise<InfoEvenement | null> {
    const brut = await this.redis.hgetall(cle.info(evenementId));
    if (!brut.organisationId) return null;
    return {
      organisationId: brut.organisationId,
      titre: brut.titre || null,
      debutLe: brut.debutLe || null,
      categories: brut.categories
        ? (JSON.parse(brut.categories) as InfoEvenement["categories"])
        : [],
    };
  }

  async lireDonnees(
    evenementId: string,
    fenetres: { secondes: number[]; minutes: number[] },
  ): Promise<DonneesEvenement> {
    // Une seule aller-retour réseau pour toutes les clés lues à chaque seconde par le flux SSE.
    const lot = this.redis.pipeline();
    lot.hgetall(cle.cumul(evenementId));
    for (const d of fenetres.secondes) lot.hgetall(cle.seconde(evenementId, d));
    for (const d of fenetres.minutes) lot.hgetall(cle.minute(evenementId, d));
    const reponses = (await lot.exec()) ?? [];
    const valeurs = reponses.map(([erreur, valeur]) => {
      if (erreur) throw erreur;
      return nombres(valeur as Record<string, string>);
    });
    const [cumul = {}, ...reste] = valeurs;
    const fenetre = (debut: number, i: number): Fenetre => ({ debut, compteurs: reste[i] ?? {} });
    const n = fenetres.secondes.length;
    const etatFile = await this.redis.hget(cle.file(evenementId), "etat");
    return {
      info: await this.lireInfo(evenementId),
      file: etatFile ? (JSON.parse(etatFile) as EtatFile) : null,
      cumul,
      secondes: fenetres.secondes.map((d, i) => fenetre(d, i)),
      minutes: fenetres.minutes.map((d, i) => fenetre(d, n + i)),
    };
  }

  async evenementsDe(organisationId: string): Promise<string[]> {
    return this.redis.smembers(cle.organisation(organisationId));
  }
}
