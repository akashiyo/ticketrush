import { describe, expect, it } from "vitest";

import {
  choisirComportement,
  deciderPaiement,
  type DemandePaiement,
  type Instabilite,
  JETON_CARTE_REFUSEE,
  JETON_PRESTATAIRE_INDISPONIBLE,
  JETON_PRESTATAIRE_LENT,
  STABLE,
} from "./paiement.js";

const demande = (jeton: string): DemandePaiement => ({
  reference: "reservation-1",
  montantCentimes: 5_000,
  devise: "EUR",
  moyenDePaiement: { jeton },
});

describe("deciderPaiement", () => {
  it("accepte un paiement avec un jeton de carte ordinaire", () => {
    expect(deciderPaiement(demande("carte-acceptee"))).toEqual({
      statut: "accepte",
      motifRefus: null,
    });
  });

  it("refuse un paiement avec le jeton de test de carte refusée", () => {
    const decision = deciderPaiement(demande(JETON_CARTE_REFUSEE));
    expect(decision.statut).toBe("refuse");
    expect(decision.motifRefus).toBeTruthy();
  });
});

describe("choisirComportement (instabilité simulée, D-027)", () => {
  const instable = (taux: Partial<Instabilite>): Instabilite => ({ ...STABLE, ...taux });
  const jamais = () => 0.99;
  const toujours = () => 0;

  it("répond tout de suite quand le prestataire est stable", () => {
    expect(choisirComportement(demande("carte-acceptee"), STABLE, toujours)).toEqual({
      type: "repondre",
      delaiMs: 0,
      lent: false,
    });
  });

  it("le jeton « carte-indisponible » provoque toujours un 503", () => {
    expect(choisirComportement(demande(JETON_PRESTATAIRE_INDISPONIBLE), STABLE, jamais)).toEqual({
      type: "indisponible",
    });
  });

  it("le jeton « carte-lente » répond après le délai du Cœur", () => {
    expect(
      choisirComportement(demande(JETON_PRESTATAIRE_LENT), instable({ latenceMs: 50 }), jamais),
    ).toEqual({ type: "repondre", delaiMs: 5_050, lent: true });
  });

  it("applique les taux d'indisponibilité et de lenteur", () => {
    const taux = instable({ tauxIndisponibilite: 0.2, tauxLenteur: 0.5 });
    expect(choisirComportement(demande("c"), taux, () => 0.1).type).toBe("indisponible");
    expect(choisirComportement(demande("c"), taux, () => 0.3)).toMatchObject({ lent: true });
    expect(choisirComportement(demande("c"), taux, () => 0.7)).toMatchObject({ lent: false });
  });
});
