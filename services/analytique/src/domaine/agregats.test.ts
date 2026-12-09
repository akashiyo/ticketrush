import { describe, expect, it } from "vitest";

import { billetEmis, blocageExpire, CATEGORIE_GRADIN, placeBloquee } from "../test/evenements.js";
import { fenetresAffichees, GRACE_MS, miseAJourVente } from "./agregats.js";

const EVT = "7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50";
const T0 = Date.parse("2026-12-09T10:00:00.400Z");

describe("miseAJourVente", () => {
  it("un billet émis compte une vente, son prix, sa catégorie, et libère un blocage en cours", () => {
    const fait = billetEmis({
      evenementId: EVT,
      survenuLe: new Date(T0),
      prixCentimes: 7_500,
      categorieId: CATEGORIE_GRADIN,
    });
    const maj = miseAJourVente(fait, T0 + 200);
    expect(maj.cumul).toEqual({
      ventes: 1,
      chiffreAffairesCentimes: 7_500,
      blocagesEnCours: -1,
      [`ventes:${CATEGORIE_GRADIN}`]: 1,
    });
    expect(maj.seconde).toEqual({
      debut: Date.parse("2026-12-09T10:00:00.000Z"),
      compteurs: { ventes: 1, chiffreAffairesCentimes: 7_500 },
    });
    expect(maj.minute?.debut).toBe(Date.parse("2026-12-09T10:00:00.000Z"));
    expect(maj.messageId).toBe(fait.id);
  });

  it("un blocage ajoute un blocage en cours, une expiration en retire un", () => {
    expect(
      miseAJourVente(placeBloquee({ evenementId: EVT, survenuLe: new Date(T0) }), T0).cumul,
    ).toEqual({
      blocages: 1,
      blocagesEnCours: 1,
    });
    expect(
      miseAJourVente(blocageExpire({ evenementId: EVT, survenuLe: new Date(T0) }), T0).cumul,
    ).toEqual({
      expirations: 1,
      blocagesEnCours: -1,
    });
  });

  it("accepte un fait en retard pendant les 10 s de grâce après la fin de sa fenêtre", () => {
    const finSeconde = Date.parse("2026-12-09T10:00:01.000Z");
    const maj = miseAJourVente(
      billetEmis({ evenementId: EVT, survenuLe: new Date(T0) }),
      finSeconde + GRACE_MS,
    );
    expect(maj.seconde).not.toBeNull();
    expect(maj.cumul.retardataires).toBeUndefined();
  });

  it("au-delà de la grâce : cumul seulement, compté comme retardataire (ADR 019)", () => {
    const finSeconde = Date.parse("2026-12-09T10:00:01.000Z");
    const maj = miseAJourVente(
      billetEmis({ evenementId: EVT, survenuLe: new Date(T0) }),
      finSeconde + GRACE_MS + 1,
    );
    expect(maj.seconde).toBeNull();
    // La fenêtre d'une minute, elle, est encore ouverte.
    expect(maj.minute).not.toBeNull();
    expect(maj.cumul).toMatchObject({ ventes: 1, retardataires: 1 });
  });

  it("un rejeu longtemps après (reprise après panne) ne touche plus aucune fenêtre", () => {
    const maj = miseAJourVente(
      billetEmis({ evenementId: EVT, survenuLe: new Date(T0) }),
      T0 + 3_600_000,
    );
    expect(maj.seconde).toBeNull();
    expect(maj.minute).toBeNull();
    expect(maj.cumul.ventes).toBe(1);
  });
});

describe("fenetresAffichees", () => {
  it("renvoie les 60 dernières secondes et les 30 dernières minutes, dans l'ordre", () => {
    const { secondes, minutes } = fenetresAffichees(T0);
    expect(secondes).toHaveLength(60);
    expect(minutes).toHaveLength(30);
    expect(secondes.at(-1)).toBe(Date.parse("2026-12-09T10:00:00.000Z"));
    expect(secondes[0]).toBe(Date.parse("2026-12-09T09:59:01.000Z"));
    expect(minutes[0]).toBe(Date.parse("2026-12-09T09:31:00.000Z"));
  });
});
