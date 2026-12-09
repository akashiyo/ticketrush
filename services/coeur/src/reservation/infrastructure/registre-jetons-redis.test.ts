import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dockerDisponible } from "../../test/postgres-de-test.js";
import { RegistreJetonsRedis } from "./registre-jetons-redis.js";

/** Anti-rejeu des jetons d'accès (ADR 011, S-2) sur un vrai Redis, de la version du Compose. */
describe.skipIf(!(await dockerDisponible()))("RegistreJetonsRedis (Redis réel)", () => {
  let conteneur: StartedTestContainer;
  let redis: Redis;
  let registre: RegistreJetonsRedis;

  beforeAll(async () => {
    conteneur = await new GenericContainer("redis:8-alpine").withExposedPorts(6379).start();
    redis = new Redis(conteneur.getMappedPort(6379), conteneur.getHost());
    registre = new RegistreJetonsRedis(redis);
  });

  afterAll(async () => {
    redis?.disconnect();
    await conteneur?.stop();
  });

  const dansDixMinutes = () => new Date(Date.now() + 600_000);

  it("consomme un jeton une seule fois, jusqu'à son expiration", async () => {
    expect(await registre.consommer("jti-a", dansDixMinutes())).toBe(true);
    expect(await registre.consommer("jti-a", dansDixMinutes())).toBe(false);
    const ttl = await redis.ttl("jti:jti-a");
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(600);
  });

  it("rend un jeton : il peut de nouveau être consommé", async () => {
    await registre.consommer("jti-b", dansDixMinutes());
    await registre.rendre("jti-b");
    expect(await registre.consommer("jti-b", dansDixMinutes())).toBe(true);
  });

  it("50 blocages simultanés avec le même jeton : un seul le consomme", async () => {
    const resultats = await Promise.all(
      Array.from({ length: 50 }, () => registre.consommer("jti-c", dansDixMinutes())),
    );
    expect(resultats.filter(Boolean)).toHaveLength(1);
  });
});
