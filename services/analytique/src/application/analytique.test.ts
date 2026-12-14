import { randomUUID } from "node:crypto";

import { TOPIC_CATALOGUE, TOPIC_FILE, TOPIC_VENTES } from "@ticketrush/contrats";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { DepotAgregatsRedis } from "../infrastructure/depot-redis.js";
import {
  billetEmis,
  CATEGORIE_FOSSE,
  evenementPublie,
  ORGA_A,
  ORGA_B,
  placeBloquee,
} from "../test/evenements.js";
import { demarrerRedis } from "../test/redis-de-test.js";
import { Analytique } from "./analytique.js";

/**
 * Tests d'intégration avec un vrai Redis (Testcontainers) : le script Lua atomique est la
 * garantie « exactement une fois » de l'ADR 019, il doit être testé pour de vrai.
 */
let redis: Redis;
let arreter: () => Promise<void>;
let maintenant = Date.now();
let analytique: Analytique;

beforeAll(async () => {
  ({ client: redis, arreter } = await demarrerRedis());
}, 120_000);

afterAll(async () => {
  await arreter?.();
});

beforeEach(async () => {
  await redis.flushall();
  maintenant = Date.now();
  analytique = new Analytique(new DepotAgregatsRedis(redis), () => maintenant);
});

const EVT = "7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50";
const vente = (m: object) => analytique.traiter(TOPIC_VENTES, JSON.stringify(m));
const catalogue = (m: object) => analytique.traiter(TOPIC_CATALOGUE, JSON.stringify(m));

describe("Analytique, avec Redis", () => {
  it("compte chaque fait une seule fois : un doublon de l'Outbox est ignoré", async () => {
    const billet = billetEmis({ evenementId: EVT, prixCentimes: 4_200 });
    expect((await vente(billet)).statut).toBe("compte");
    expect((await vente(billet)).statut).toBe("doublon");
    const resultat = await analytique.tableau(EVT, ORGA_A);
    expect(resultat.acces === "autorise" && resultat.tableau.totaux).toMatchObject({
      ventes: 1,
      chiffreAffairesCentimes: 4_200,
    });
  });

  it("reste juste quand le même message arrive plusieurs fois en même temps", async () => {
    const billet = JSON.stringify(billetEmis({ evenementId: EVT }));
    const issues = await Promise.all(
      Array.from({ length: 20 }, () => analytique.traiter(TOPIC_VENTES, billet)),
    );
    expect(issues.filter((i) => i.statut === "compte")).toHaveLength(1);
    expect(await redis.hget(`analytique:evenement:${EVT}:cumul`, "ventes")).toBe("1");
  });

  it("alimente les courbes par seconde et le remplissage par catégorie", async () => {
    await catalogue(evenementPublie({ evenementId: EVT }));
    await vente(placeBloquee({ evenementId: EVT, survenuLe: new Date(maintenant) }));
    await vente(billetEmis({ evenementId: EVT, survenuLe: new Date(maintenant) }));
    const resultat = await analytique.tableau(EVT, ORGA_A);
    if (resultat.acces !== "autorise") throw new Error(resultat.acces);
    const { tableau } = resultat;
    expect(tableau.titre).toBe("Concert de test");
    expect(tableau.totaux).toMatchObject({
      ventes: 1,
      blocages: 1,
      blocagesEnCours: 0,
      capacite: 400,
    });
    expect(tableau.categories.find((c) => c.categorieId === CATEGORIE_FOSSE)).toMatchObject({
      ventes: 1,
      tauxRemplissage: 0.01,
    });
    expect(tableau.parSeconde.at(-1)).toMatchObject({ ventes: 1, blocages: 1 });
    expect(tableau.parMinute.at(-1)).toMatchObject({ ventes: 1 });
  });

  it("n'écrase pas l'état d'un événement par une version plus ancienne", async () => {
    await catalogue(evenementPublie({ evenementId: EVT, titre: "Version 2", version: 2 }));
    await catalogue(evenementPublie({ evenementId: EVT, titre: "Version 1", version: 1 }));
    expect((await analytique.evenements(ORGA_A))[0]?.titre).toBe("Version 2");
  });

  it("isole les organisations (S-3)", async () => {
    await catalogue(evenementPublie({ evenementId: EVT }));
    expect(await analytique.evenements(ORGA_B)).toEqual([]);
    expect((await analytique.tableau(EVT, ORGA_B)).acces).toBe("introuvable");
  });

  it("ignore sans erreur un message illisible ou d'un type inconnu", async () => {
    expect((await analytique.traiter(TOPIC_VENTES, "{pas du json")).statut).toBe("ignore");
    expect((await vente({ ...billetEmis({ evenementId: EVT }), type: "Inconnu" })).statut).toBe(
      "ignore",
    );
    expect((await vente({ type: "BilletEmis" })).statut).toBe("ignore");
  });

  it("garde la mesure de la file la plus récente et l'affiche au tableau de bord (D-033)", async () => {
    await catalogue(evenementPublie({ evenementId: EVT }));
    const mesure = (enAttente: number, decalageMs: number) =>
      analytique.traiter(
        TOPIC_FILE,
        JSON.stringify({
          id: randomUUID(),
          type: "FileMesuree",
          versionSchema: 1,
          survenuLe: new Date(maintenant + decalageMs).toISOString(),
          evenementId: EVT,
          donnees: { enAttente, debitParSeconde: 50, placesRestantes: 1_200 },
        }),
      );
    expect((await mesure(8_000, 0)).statut).toBe("jauge");
    await mesure(9_000, -5_000); // plus ancienne : ignorée
    const resultat = await analytique.tableau(EVT, ORGA_A);
    expect(resultat.acces === "autorise" && resultat.tableau.file).toMatchObject({
      enAttente: 8_000,
      debitParSeconde: 50,
      placesRestantes: 1_200,
    });
  });

  it("mesure la fraîcheur : délai entre le fait et sa prise en compte (P-4)", async () => {
    const issue = await vente(
      billetEmis({ evenementId: EVT, survenuLe: new Date(maintenant - 1_500) }),
    );
    expect(issue).toMatchObject({ statut: "compte", fraicheurMs: 1_500 });
  });
});
