import "reflect-metadata";

import type { AddressInfo } from "node:net";

import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { TOPIC_CATALOGUE, TOPIC_VENTES } from "@ticketrush/contrats";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "../../app.module.js";
import { Analytique } from "../../application/analytique.js";
import type { TableauDeBord } from "../../domaine/tableau-de-bord.js";
import { billetEmis, evenementPublie, ORGA_A, ORGA_B } from "../../test/evenements.js";
import { demarrerRedis } from "../../test/redis-de-test.js";
import { ConsommateurVentes } from "../consommateur-kafka.js";
import { creerVerificateur, VERIFICATEUR_JETON } from "./authentification.js";

const EMETTEUR_KEYCLOAK = "http://keycloak-test/realms/ticketrush";
const EVT = "7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50";

let app: INestApplication;
let arreterRedis: () => Promise<void>;
let jeton: (roles: string[], organisationId?: string) => Promise<string>;

beforeAll(async () => {
  const redis = await demarrerRedis();
  arreterRedis = redis.arreter;
  process.env.REDIS_URL = redis.url;
  process.env.FLUX_INTERVALLE_MS = "100";

  // Une paire de clés de test remplace Keycloak : les jetons sont vraiment signés et vérifiés.
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "kc-test", alg: "RS256" };
  jeton = (roles, organisationId) =>
    new SignJWT({
      realm_access: { roles },
      ...(organisationId ? { organisation_id: organisationId } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: "kc-test" })
      .setIssuer(EMETTEUR_KEYCLOAK)
      .setAudience("ticketrush-api")
      .setSubject("orga-test")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(VERIFICATEUR_JETON)
    .useValue(
      creerVerificateur(createLocalJWKSet({ keys: [jwk] }), {
        emetteur: EMETTEUR_KEYCLOAK,
        audience: "ticketrush-api",
      }),
    )
    // Pas de Redpanda dans ce test : les messages sont injectés directement.
    .overrideProvider(ConsommateurVentes)
    .useValue({})
    .compile();
  app = module.createNestApplication();
  await app.init();

  const analytique = app.get(Analytique);
  await analytique.traiter(TOPIC_CATALOGUE, JSON.stringify(evenementPublie({ evenementId: EVT })));
  await analytique.traiter(TOPIC_VENTES, JSON.stringify(billetEmis({ evenementId: EVT })));
}, 120_000);

afterAll(async () => {
  await app?.close();
  await arreterRedis?.();
});

const http = () => request(app.getHttpServer());

describe("API de l'Analytique", () => {
  it("répond à la santé sans authentification", async () => {
    await http().get("/sante").expect(200, { statut: "ok" });
  });

  it("exige un jeton, un rôle organisateur et une organisation", async () => {
    await http().get("/evenements").expect(401);
    await http()
      .get("/evenements")
      .auth(await jeton(["acheteur"], ORGA_A), { type: "bearer" })
      .expect(403);
    await http()
      .get("/evenements")
      .auth(await jeton(["organisateur-lecteur"]), { type: "bearer" })
      .expect(403);
  });

  it("liste les événements de l'organisation et sert leur tableau de bord", async () => {
    const auth = await jeton(["organisateur-lecteur"], ORGA_A);
    const liste = await http().get("/evenements").auth(auth, { type: "bearer" }).expect(200);
    expect(liste.body).toEqual([
      { evenementId: EVT, titre: "Concert de test", debutLe: "2027-06-01T20:00:00.000Z" },
    ]);
    const tableau = await http()
      .get(`/evenements/${EVT}`)
      .auth(auth, { type: "bearer" })
      .expect(200);
    expect((tableau.body as TableauDeBord).totaux.ventes).toBe(1);
  });

  it("ne montre rien à une autre organisation : 404, comme un événement inconnu (S-3)", async () => {
    const auth = await jeton(["organisateur-admin"], ORGA_B);
    expect(
      (await http().get("/evenements").auth(auth, { type: "bearer" }).expect(200)).body,
    ).toEqual([]);
    await http().get(`/evenements/${EVT}`).auth(auth, { type: "bearer" }).expect(404);
    await http().get(`/evenements/${EVT}/flux`).auth(auth, { type: "bearer" }).expect(404);
  });

  it("envoie le tableau de bord en direct par SSE", async () => {
    await app.listen(0);
    const { port } = app.getHttpServer().address() as AddressInfo;
    const reponse = await fetch(`http://127.0.0.1:${port}/evenements/${EVT}/flux`, {
      headers: { authorization: `Bearer ${await jeton(["organisateur-gestionnaire"], ORGA_A)}` },
    });
    expect(reponse.status).toBe(200);
    expect(reponse.headers.get("content-type")).toContain("text/event-stream");

    const lecteur = reponse.body!.getReader();
    let recu = "";
    while ((recu.match(/\n\n/g) ?? []).length < 2) {
      const { value, done } = await lecteur.read();
      if (done) break;
      recu += new TextDecoder().decode(value);
    }
    await lecteur.cancel();
    const messages = recu.split("\n\n").filter((bloc) => bloc.includes("data:"));
    expect(messages.length).toBeGreaterThanOrEqual(2);
    expect(messages[0]).toContain("event: tableau");
    const donnees = JSON.parse(messages[0]!.split("data: ")[1]!) as TableauDeBord;
    expect(donnees).toMatchObject({ evenementId: EVT, totaux: { ventes: 1 } });
  });
});
