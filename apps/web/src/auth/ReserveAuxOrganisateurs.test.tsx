import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { User } from "oidc-client-ts";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { Contexte, type ContexteAuth, roleOrganisateur, rolesDe } from "./auth";
import { ReserveAuxOrganisateurs } from "./ReserveAuxOrganisateurs";

/** Un jeton au format JWT (non signé : l'affichage ne vérifie rien, les services si). */
const jeton = (roles: string[]) =>
  `e30.${btoa(JSON.stringify({ realm_access: { roles } })).replace(/=+$/, "")}.signature`;
const utilisateur = (roles: string[]) =>
  ({ access_token: jeton(roles), profile: {} }) as unknown as User;

function afficher(u: User | null) {
  const auth: ContexteAuth = {
    utilisateur: u,
    chargement: false,
    seConnecter: vi.fn(async () => {}),
    seDeconnecter: vi.fn(async () => {}),
    rafraichirSession: vi.fn(async () => {}),
    terminerConnexion: vi.fn(async () => "/"),
  };
  const routeur = createMemoryRouter(
    [
      {
        path: "/organisateur",
        element: (
          <ReserveAuxOrganisateurs>
            <p>Contenu organisateur</p>
          </ReserveAuxOrganisateurs>
        ),
      },
    ],
    { initialEntries: ["/organisateur"] },
  );
  render(
    <Contexte.Provider value={auth}>
      <RouterProvider router={routeur} />
    </Contexte.Provider>,
  );
  return auth;
}

describe("Rôles lus dans le jeton (affichage)", () => {
  it("lit realm_access.roles, et null si le jeton est illisible", () => {
    expect(rolesDe(utilisateur(["acheteur", "organisateur-admin"]))).toEqual([
      "acheteur",
      "organisateur-admin",
    ]);
    expect(rolesDe(null)).toEqual([]);
    expect(rolesDe({ access_token: "pas-un-jwt" } as unknown as User)).toBeNull();
    expect(roleOrganisateur(["acheteur"])).toBeNull();
    expect(roleOrganisateur(["acheteur", "organisateur-lecteur"])).toBe("organisateur-lecteur");
  });
});

describe("Pages réservées aux organisateurs", () => {
  it("sans session, connecte dans l'espace organisateur", () => {
    const auth = afficher(null);
    expect(auth.seConnecter).toHaveBeenCalledWith("/organisateur", "organisateur");
  });

  it("un client voit une explication et peut changer de compte", async () => {
    const auth = afficher(utilisateur(["acheteur"]));
    expect(screen.getByText("Cet espace est réservé aux organisateurs")).toBeInTheDocument();
    expect(screen.queryByText("Contenu organisateur")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Se connecter avec un compte organisateur" }),
    );
    expect(auth.seConnecter).toHaveBeenCalledWith("/organisateur", "organisateur", {
      changerDeCompte: true,
    });
  });

  it("un organisateur accède au contenu", () => {
    afficher(utilisateur(["acheteur", "organisateur-gestionnaire"]));
    expect(screen.getByText("Contenu organisateur")).toBeInTheDocument();
  });
});
