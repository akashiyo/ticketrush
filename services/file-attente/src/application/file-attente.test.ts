import { TOPIC_CATALOGUE, TOPIC_VENTES } from "@ticketrush/contrats";
import { createLocalJWKSet, decodeJwt, errors, jwtVerify } from "jose";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Vente } from "../domaine/file.js";
import { DepotFileRedis } from "../infrastructure/depot-redis.js";
import { AUDIENCE_RESERVATION, SignataireJose } from "../infrastructure/signataire-jose.js";
import { demarrerRedis } from "../test/redis-de-test.js";
import { FileAttente, VenteInconnueErreur } from "./file-attente.js";
import { SuiviStock } from "./suivi-stock.js";

const OUVERTURE = new Date("2026-12-01T10:00:00Z");
const EMETTEUR = "ticketrush-file-attente";

let redis: Redis;
let arreterRedis: () => Promise<void>;

beforeAll(async () => {
  const r = await demarrerRedis();
  redis = r.client;
  arreterRedis = r.arreter;
}, 120_000);

afterAll(async () => {
  await arreterRedis?.();
});

beforeEach(async () => {
  await redis.flushall();
});

/** Une file avec une horloge contrôlée par le test. */
async function nouvelleFile(options: { debit?: number; aleatoire?: () => number } = {}) {
  const horloge = { maintenant: new Date("2026-12-01T09:00:00Z") };
  const lireHorloge = () => horloge.maintenant;
  const signataire = await SignataireJose.creer({
    emetteur: EMETTEUR,
    dureeSec: 600,
    horloge: lireHorloge,
  });
  const file = new FileAttente(
    new DepotFileRedis(redis),
    signataire,
    lireHorloge,
    options.aleatoire,
  );
  const vente: Vente = {
    evenementId: "concert-1",
    ouvertureLe: OUVERTURE,
    debitParSeconde: options.debit ?? 2,
  };
  await file.configurerVente(vente);
  return { file, signataire, horloge };
}

describe("Entrée dans la file", () => {
  it("refuse une vente qui n'est pas configurée", async () => {
    const { file } = await nouvelleFile();
    await expect(file.entrer("concert-inconnu", "alice")).rejects.toBeInstanceOf(
      VenteInconnueErreur,
    );
  });

  it("donne une seule position par compte, même en entrant plusieurs fois", async () => {
    const { file, horloge } = await nouvelleFile();
    horloge.maintenant = new Date("2026-12-01T10:00:01Z");

    const premiere = await file.entrer("concert-1", "alice");
    const seconde = await file.entrer("concert-1", "alice"); // deuxième onglet
    await file.entrer("concert-1", "bruno");

    expect(premiere).toMatchObject({ statut: "en_attente", position: 1 });
    expect(seconde).toMatchObject({ statut: "en_attente", position: 1 });
    expect(await redis.zcard("file:concert-1")).toBe(2);
  });

  it("ne remet pas en file un acheteur déjà admis", async () => {
    const { file, horloge } = await nouvelleFile();
    horloge.maintenant = new Date("2026-12-01T10:00:01Z");
    await file.entrer("concert-1", "alice");
    await file.admettreUnTour();

    expect((await file.entrer("concert-1", "alice")).statut).toBe("admis");
    expect(await redis.zcard("file:concert-1")).toBe(0);
  });
});

describe("Position et temps d'attente", () => {
  it("affiche la position, l'attente estimée et le prochain appel", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 2 });
    for (let i = 1; i <= 5; i++) {
      horloge.maintenant = new Date(OUVERTURE.getTime() + i * 1000);
      await file.entrer("concert-1", `acheteur-${i}`);
    }
    const etat = await file.consulter("concert-1", "acheteur-5");

    expect(etat).toEqual({
      statut: "en_attente",
      position: 5,
      attenteEstimeeSec: 3, // 5 acheteurs ÷ 2 par seconde
      prochainAppelDansSec: 2,
      ouvertureLe: OUVERTURE.toISOString(),
      venteComplete: false,
    });
  });

  it("indique « absent » pour un acheteur qui n'est pas entré", async () => {
    const { file } = await nouvelleFile();
    expect(await file.consulter("concert-1", "inconnu")).toEqual({ statut: "absent" });
  });
});

describe("Ordre d'admission", () => {
  it("n'admet personne avant l'ouverture", async () => {
    const { file } = await nouvelleFile();
    await file.entrer("concert-1", "alice");
    expect(await file.admettreUnTour()).toBe(0);
  });

  it("admet par ordre d'arrivée après l'ouverture, au débit réglé", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 2 });
    for (const [i, nom] of ["alice", "bruno", "chloe", "david"].entries()) {
      horloge.maintenant = new Date(OUVERTURE.getTime() + (i + 1) * 1000);
      await file.entrer("concert-1", nom);
    }

    horloge.maintenant = new Date(OUVERTURE.getTime() + 10_000);
    expect(await file.admettreUnTour()).toBe(2);
    expect((await file.consulter("concert-1", "alice")).statut).toBe("admis");
    expect((await file.consulter("concert-1", "bruno")).statut).toBe("admis");
    expect(await file.consulter("concert-1", "chloe")).toMatchObject({ position: 1 });

    await redis.del("verrou:admission:concert-1"); // tour suivant, une seconde plus tard
    expect(await file.admettreUnTour()).toBe(2);
    expect((await file.consulter("concert-1", "david")).statut).toBe("admis");
  });

  it("fait passer la salle d'attente (tirée au sort) avant les arrivés après l'ouverture", async () => {
    const tirages = [0.9, 0.1];
    const { file, horloge } = await nouvelleFile({
      debit: 10,
      aleatoire: () => tirages.shift() ?? 0.5,
    });
    await file.entrer("concert-1", "attend-depuis-longtemps"); // avant l'ouverture, tire 0.9
    await file.entrer("concert-1", "arrive-juste-avant"); // avant l'ouverture, tire 0.1
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    await file.entrer("concert-1", "arrive-apres");

    expect(await redis.zrange("file:concert-1", 0, -1)).toEqual([
      "arrive-juste-avant",
      "attend-depuis-longtemps",
      "arrive-apres",
    ]);
  });

  it("n'admet qu'une fois par tour, même avec deux workers en parallèle (verrou)", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 1 });
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    await file.entrer("concert-1", "alice");
    await file.entrer("concert-1", "bruno");

    const [a, b] = await Promise.all([file.admettreUnTour(), file.admettreUnTour()]);
    expect(a + b).toBe(1);
  });
});

describe("Jeton d'accès signé et limité dans le temps", () => {
  it("signe un jeton ES256 lié à l'acheteur et à la vente, valable 10 minutes", async () => {
    const { file, signataire, horloge } = await nouvelleFile();
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    await file.entrer("concert-1", "alice");
    await file.admettreUnTour();

    const etat = await file.consulter("concert-1", "alice");
    if (etat.statut !== "admis") throw new Error("admission attendue");
    const contenu = decodeJwt(etat.jetonAcces);

    expect(contenu).toMatchObject({
      sub: "alice",
      evt: "concert-1",
      aud: AUDIENCE_RESERVATION,
      iss: EMETTEUR,
    });
    expect(contenu.jti).toBeTruthy();
    expect((contenu.exp ?? 0) - (contenu.iat ?? 0)).toBe(600);
    expect(etat.expireLe).toBe(new Date((contenu.exp ?? 0) * 1000).toISOString());

    // Vérifiable avec la seule clé publique publiée (ce que fera le Cœur).
    const verifie = await jwtVerify(etat.jetonAcces, createLocalJWKSet(signataire.jwks()), {
      issuer: EMETTEUR,
      audience: AUDIENCE_RESERVATION,
      currentDate: horloge.maintenant,
    });
    expect(verifie.payload.sub).toBe("alice");
  });

  it("refuse le jeton une fois expiré", async () => {
    const { signataire, horloge } = await nouvelleFile();
    const { jetonAcces } = await signataire.signer("alice", "concert-1");
    const apresExpiration = new Date(horloge.maintenant.getTime() + 601_000);

    await expect(
      jwtVerify(jetonAcces, createLocalJWKSet(signataire.jwks()), {
        issuer: EMETTEUR,
        audience: AUDIENCE_RESERVATION,
        currentDate: apresExpiration,
      }),
    ).rejects.toBeInstanceOf(errors.JWTExpired);
  });

  it("efface l'admission de Redis à l'expiration du jeton", async () => {
    const { file, horloge } = await nouvelleFile();
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    await file.entrer("concert-1", "alice");
    await file.admettreUnTour();

    const ttl = await redis.ttl("admis:concert-1:alice");
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(600);
  });
});

describe("Vente complète (stock suivi à partir des événements du Cœur)", () => {
  const vente = (type: string, id: string) =>
    JSON.stringify({ id, type, evenementId: "concert-1", donnees: { categorieId: "c" } });
  const publication = (capacite: number, version = 1) =>
    JSON.stringify({
      id: `pub-${version}`,
      type: "EvenementPublie",
      evenementId: "concert-1",
      donnees: { categories: [{ capacite }], versionEvenement: version },
    });

  it("n'admet pas plus d'acheteurs qu'il ne reste de places, puis plus du tout", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 5 });
    const suivi = new SuiviStock(new DepotFileRedis(redis));
    await suivi.traiter(TOPIC_CATALOGUE, publication(3));
    await suivi.traiter(TOPIC_VENTES, vente("PlaceBloquee", "m1"));
    for (const acheteur of ["a", "b", "c", "d"]) await file.entrer("concert-1", acheteur);

    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    expect(await file.admettreUnTour()).toBe(2); // 3 places − 1 bloquée
    await suivi.traiter(TOPIC_VENTES, vente("PlaceBloquee", "m2"));
    await suivi.traiter(TOPIC_VENTES, vente("PlaceBloquee", "m3"));
    expect(await file.admettreUnTour()).toBe(0);
    // L'ordre d'avant l'ouverture est tiré au sort : on regarde ceux qui attendent encore.
    const etats = await Promise.all(
      ["a", "b", "c", "d"].map((a) => file.consulter("concert-1", a)),
    );
    const enAttente = etats.filter((e) => e.statut === "en_attente");
    expect(enAttente).toHaveLength(2);
    for (const etat of enAttente) expect(etat).toMatchObject({ venteComplete: true });
  });

  it("reprend les admissions quand un blocage expire, et ignore un doublon", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 5 });
    const suivi = new SuiviStock(new DepotFileRedis(redis));
    await suivi.traiter(TOPIC_CATALOGUE, publication(1));
    expect(await suivi.traiter(TOPIC_VENTES, vente("PlaceBloquee", "m1"))).toBe("applique");
    await file.entrer("concert-1", "a");
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    expect(await file.admettreUnTour()).toBe(0);

    expect(await suivi.traiter(TOPIC_VENTES, vente("BlocageExpire", "m2"))).toBe("applique");
    expect(await suivi.traiter(TOPIC_VENTES, vente("BlocageExpire", "m2"))).toBe("doublon");
    expect(await file.admettreUnTour()).toBe(1);
  });

  it("admet au débit tant que la capacité est inconnue, et mesure chaque vente", async () => {
    const { file, horloge } = await nouvelleFile({ debit: 2 });
    for (const acheteur of ["a", "b", "c"]) await file.entrer("concert-1", acheteur);
    expect(await file.mesurer()).toEqual([
      { evenementId: "concert-1", enAttente: 3, debitParSeconde: 2, placesRestantes: null },
    ]);
    horloge.maintenant = new Date(OUVERTURE.getTime() + 1_000);
    expect(await file.admettreUnTour()).toBe(2);
  });

  it("ignore une capacité plus ancienne que celle connue", async () => {
    const depot = new DepotFileRedis(redis);
    const suivi = new SuiviStock(depot);
    await suivi.traiter(TOPIC_CATALOGUE, publication(500, 2));
    expect(await suivi.traiter(TOPIC_CATALOGUE, publication(100, 1))).toBe("doublon");
    expect(await depot.stockRestant("concert-1")).toBe(500);
    expect(await suivi.traiter(TOPIC_VENTES, "{illisible")).toBe("ignore");
  });
});

describe("Ouverture de la vente annoncée par le Cœur (fin de D-014)", () => {
  const annonce = (options: { version?: number; ouverture?: string; organisation?: string }) =>
    JSON.stringify({
      id: `pub-${options.version ?? 1}`,
      type: options.version && options.version > 1 ? "EvenementModifie" : "EvenementPublie",
      evenementId: "concert-annonce",
      organisationId: options.organisation ?? "org-a",
      donnees: {
        categories: [{ capacite: 100 }],
        versionEvenement: options.version ?? 1,
        ...(options.ouverture ? { ouvertureVenteLe: options.ouverture } : {}),
      },
    });

  it("ouvre la vente d'elle-même, au débit par défaut, sans appel manuel", async () => {
    const depot = new DepotFileRedis(redis);
    const suivi = new SuiviStock(depot, 150);
    expect(await depot.lireVente("concert-annonce")).toBeNull();
    await suivi.traiter(TOPIC_CATALOGUE, annonce({ ouverture: "2026-12-20T10:00:00.000Z" }));
    expect(await depot.lireVente("concert-annonce")).toEqual({
      evenementId: "concert-annonce",
      ouvertureLe: new Date("2026-12-20T10:00:00.000Z"),
      debitParSeconde: 150,
    });
    expect(await depot.ventesConfigurees()).toContain("concert-annonce");
    expect(await depot.proprietaire("concert-annonce")).toBe("org-a");
  });

  it("suit l'ouverture décalée, garde le débit réglé, ignore une version plus ancienne", async () => {
    const depot = new DepotFileRedis(redis);
    const suivi = new SuiviStock(depot, 150);
    await suivi.traiter(TOPIC_CATALOGUE, annonce({ ouverture: "2026-12-20T10:00:00.000Z" }));
    await depot.configurerVente({
      evenementId: "concert-annonce",
      ouvertureLe: new Date("2026-12-20T10:00:00.000Z"),
      debitParSeconde: 30,
    });
    await suivi.traiter(
      TOPIC_CATALOGUE,
      annonce({ version: 2, ouverture: "2026-12-22T10:00:00.000Z" }),
    );
    expect(
      await suivi.traiter(TOPIC_CATALOGUE, annonce({ ouverture: "2026-12-20T10:00:00.000Z" })),
    ).toBe("doublon");
    expect(await depot.lireVente("concert-annonce")).toMatchObject({
      ouvertureLe: new Date("2026-12-22T10:00:00.000Z"),
      debitParSeconde: 30,
    });
  });

  it("sans ouverture dans l'annonce (message ancien), la vente n'est pas ouverte", async () => {
    const depot = new DepotFileRedis(redis);
    await new SuiviStock(depot).traiter(TOPIC_CATALOGUE, annonce({}));
    expect(await depot.lireVente("concert-annonce")).toBeNull();
    expect(await depot.proprietaire("concert-annonce")).toBe("org-a");
  });

  it("le réglage manuel est réservé à l'organisation propriétaire (S-3)", async () => {
    const { file } = await nouvelleFile();
    const depot = new DepotFileRedis(redis);
    await new SuiviStock(depot).traiter(
      TOPIC_CATALOGUE,
      annonce({ ouverture: "2026-12-20T10:00:00.000Z" }),
    );
    const reglage = {
      evenementId: "concert-annonce",
      ouvertureLe: new Date("2026-12-20T10:00:00.000Z"),
      debitParSeconde: 500,
    };
    await expect(file.configurerVentePour("org-b", reglage)).rejects.toBeInstanceOf(
      VenteInconnueErreur,
    );
    await expect(
      file.configurerVentePour("org-a", { ...reglage, evenementId: "jamais-annoncee" }),
    ).rejects.toBeInstanceOf(VenteInconnueErreur);
    await file.configurerVentePour("org-a", reglage);
    expect(await depot.lireVente("concert-annonce")).toMatchObject({ debitParSeconde: 500 });
  });
});
