import { describe, expect, it } from "vitest";

import {
  type DemandePaiement,
  type Instabilite,
  JETON_PRESTATAIRE_INDISPONIBLE,
  JETON_PRESTATAIRE_LENT,
  STABLE,
} from "../domaine/paiement.js";
import { DepotPaiementsMemoire } from "../infrastructure/depot-memoire.js";
import { CreerPaiement } from "./creer-paiement.js";

const demande: DemandePaiement = {
  reference: "reservation-42",
  montantCentimes: 7_500,
  devise: "EUR",
  moyenDePaiement: { jeton: "carte-acceptee" },
};

const nouveauCasDUsage = () => {
  const depot = new DepotPaiementsMemoire();
  return { depot, creer: new CreerPaiement(depot, () => new Date("2026-11-25T10:00:00Z")) };
};

describe("CreerPaiement", () => {
  it("crée et enregistre un paiement accepté", async () => {
    const { depot, creer } = nouveauCasDUsage();
    const resultat = await creer.executer("cle-1", demande);

    expect(resultat.type).toBe("cree");
    if (resultat.type !== "cree") return;
    expect(resultat.paiement).toMatchObject({
      reference: "reservation-42",
      montantCentimes: 7_500,
      statut: "accepte",
      creeLe: "2026-11-25T10:00:00.000Z",
    });
    expect(await depot.trouverParId(resultat.paiement.id)).toEqual(resultat.paiement);
  });

  it("renvoie le même paiement si la même demande est rejouée avec la même clé", async () => {
    const { creer } = nouveauCasDUsage();
    const premier = await creer.executer("cle-1", demande);
    const second = await creer.executer("cle-1", { ...demande });

    expect(second.type).toBe("rejoue");
    if (premier.type !== "cree" || second.type !== "rejoue") return;
    expect(second.paiement).toEqual(premier.paiement);
  });

  it("refuse de réutiliser une clé pour une demande différente", async () => {
    const { creer } = nouveauCasDUsage();
    await creer.executer("cle-1", demande);
    const resultat = await creer.executer("cle-1", { ...demande, montantCentimes: 9_999 });

    expect(resultat.type).toBe("conflit");
  });

  it("crée deux paiements distincts avec deux clés différentes", async () => {
    const { creer } = nouveauCasDUsage();
    const a = await creer.executer("cle-a", demande);
    const b = await creer.executer("cle-b", demande);

    if (a.type !== "cree" || b.type !== "cree") throw new Error("deux créations attendues");
    expect(a.paiement.id).not.toBe(b.paiement.id);
  });
});

describe("CreerPaiement, prestataire instable (D-027)", () => {
  const avecSimulation = (instabilite: Partial<Instabilite>, tirage = () => 0.99) => {
    const depot = new DepotPaiementsMemoire();
    const attentes: number[] = [];
    const creer = new CreerPaiement(depot, () => new Date("2026-11-25T10:00:00Z"), {
      instabilite: { ...STABLE, ...instabilite },
      tirage,
      attendre: async (ms) => {
        attentes.push(ms);
      },
    });
    return { depot, creer, attentes };
  };
  const avecJeton = (jeton: string): DemandePaiement => ({
    ...demande,
    moyenDePaiement: { jeton },
  });

  it("indisponible : 503 sans rien enregistrer ; une nouvelle tentative peut réussir", async () => {
    // Premier tirage sous le taux (indisponible), les suivants au-dessus.
    const tirages = [0.1, 0.9, 0.9];
    const { creer, depot } = avecSimulation(
      { tauxIndisponibilite: 0.5 },
      () => tirages.shift() ?? 0.9,
    );
    expect((await creer.executer("cle-1", demande)).type).toBe("indisponible");
    expect(await depot.trouverParCle("cle-1")).toBeNull();
    expect((await creer.executer("cle-1", demande)).type).toBe("cree");
  });

  it("lent : enregistre puis répond en retard ; la nouvelle tentative avec la même clé est rejouée, vite", async () => {
    const { creer, attentes } = avecSimulation({ latenceMs: 20, lenteurMs: 5_000 });
    const premier = await creer.executer("cle-1", avecJeton(JETON_PRESTATAIRE_LENT));
    const second = await creer.executer("cle-1", avecJeton(JETON_PRESTATAIRE_LENT));
    expect(premier.type).toBe("cree");
    expect(second.type).toBe("rejoue");
    if (premier.type !== "cree" || second.type !== "rejoue") return;
    expect(second.paiement.id).toBe(premier.paiement.id);
    expect(attentes).toEqual([5_020, 20]);
  });

  it("le jeton « carte-indisponible » répond toujours 503", async () => {
    const { creer } = avecSimulation({}, () => 0.99);
    expect((await creer.executer("cle-1", avecJeton(JETON_PRESTATAIRE_INDISPONIBLE))).type).toBe(
      "indisponible",
    );
  });
});
