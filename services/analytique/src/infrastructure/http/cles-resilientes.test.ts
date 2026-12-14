import { exportJWK, generateKeyPair, type JSONWebKeySet, jwtVerify, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { creerClesResilientes } from "./cles-resilientes.js";

const URL_JWKS = new URL("http://keycloak-test/certs");

interface Cle {
  jwks: JSONWebKeySet;
  signer: () => Promise<string>;
}

async function nouvelleCle(kid: string): Promise<Cle> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "RS256" };
  return {
    jwks: { keys: [jwk] },
    signer: () =>
      new SignJWT({})
        .setProtectedHeader({ alg: "RS256", kid })
        .setExpirationTime("5m")
        .sign(privateKey),
  };
}

let cleA: Cle;
let cleB: Cle;
beforeAll(async () => {
  [cleA, cleB] = await Promise.all([nouvelleCle("a"), nouvelleCle("b")]);
});

/** Keycloak simulé : renvoie les clés publiées, ou échoue s'il est « arrêté ». */
function keycloak(publiees: () => JSONWebKeySet) {
  const etat = { arrete: false, appels: 0 };
  const charger = async () => {
    etat.appels++;
    if (etat.arrete) throw new Error("Keycloak arrêté");
    return publiees();
  };
  return { etat, charger };
}

describe("creerClesResilientes (D-029)", () => {
  it("garde les dernières clés connues quand Keycloak est arrêté au moment du rechargement", async () => {
    let maintenant = 0;
    const { etat, charger } = keycloak(() => cleA.jwks);
    const cles = creerClesResilientes(URL_JWKS, { charger, horloge: () => maintenant });
    await jwtVerify(await cleA.signer(), cles);

    etat.arrete = true;
    maintenant += 60 * 60_000; // une heure plus tard, cache périmé
    await expect(jwtVerify(await cleA.signer(), cles)).resolves.toBeDefined();
    expect(etat.appels).toBe(2); // rechargement tenté, échec ignoré
  });

  it("échoue s'il n'a jamais pu charger de clé", async () => {
    const { etat, charger } = keycloak(() => cleA.jwks);
    etat.arrete = true;
    const cles = creerClesResilientes(URL_JWKS, { charger });
    await expect(jwtVerify(await cleA.signer(), cles)).rejects.toThrow("Keycloak arrêté");
  });

  it("recharge tout de suite après une rotation des clés, au plus une fois par période", async () => {
    let maintenant = 0;
    let publiees = cleA.jwks;
    const { etat, charger } = keycloak(() => publiees);
    const cles = creerClesResilientes(URL_JWKS, {
      charger,
      horloge: () => maintenant,
      attenteRechargementMs: 30_000,
    });
    await jwtVerify(await cleA.signer(), cles);

    maintenant += 31_000;
    publiees = cleB.jwks; // Keycloak change de clé
    await expect(jwtVerify(await cleB.signer(), cles)).resolves.toBeDefined();
    expect(etat.appels).toBe(2);

    // Un jeton signé par une clé inconnue ne déclenche pas de rechargement en rafale.
    const inconnue = await nouvelleCle("inconnue");
    await expect(jwtVerify(await inconnue.signer(), cles)).rejects.toThrow();
    await expect(jwtVerify(await inconnue.signer(), cles)).rejects.toThrow();
    expect(etat.appels).toBe(2);
  });
});
