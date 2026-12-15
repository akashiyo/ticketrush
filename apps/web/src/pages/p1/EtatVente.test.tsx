import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { etatVente, IndicateurVente } from "./EtatVente";

const MAINTENANT = new Date("2026-12-15T12:00:00Z");
const SPECTACLE = "2027-03-12T19:00:00.000Z";

describe("État de la vente", () => {
  it("ouverte entre l'ouverture et le spectacle, fermée avant et après", () => {
    expect(etatVente("2026-12-01T09:00:00.000Z", SPECTACLE, MAINTENANT)).toEqual({
      statut: "ouverte",
    });
    expect(etatVente("2026-12-20T09:00:00.000Z", SPECTACLE, MAINTENANT)).toEqual({
      statut: "a_venir",
      ouvertureLe: "2026-12-20T09:00:00.000Z",
    });
    expect(etatVente("2026-12-01T09:00:00.000Z", "2026-12-10T19:00:00.000Z", MAINTENANT)).toEqual({
      statut: "terminee",
    });
    expect(etatVente(null, SPECTACLE, MAINTENANT)).toEqual({ statut: "inconnue" });
    expect(etatVente(undefined, SPECTACLE, MAINTENANT)).toEqual({ statut: "inconnue" });
  });

  it("affiche une pastille lisible, avec la date d'ouverture si elle est à venir", () => {
    const { rerender } = render(
      <IndicateurVente
        ouvertureVenteLe="2020-01-01T09:00:00.000Z"
        debutLe="2099-01-01T19:00:00.000Z"
      />,
    );
    expect(screen.getByText("Vente ouverte")).toBeInTheDocument();

    rerender(
      <IndicateurVente
        ouvertureVenteLe="2098-06-01T09:00:00.000Z"
        debutLe="2099-01-01T19:00:00.000Z"
      />,
    );
    expect(screen.getByText("Vente fermée")).toBeInTheDocument();
    expect(screen.getByText(/ouverture le/)).toBeInTheDocument();
  });
});
