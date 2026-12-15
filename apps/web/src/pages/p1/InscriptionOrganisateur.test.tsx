import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { User } from "oidc-client-ts";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Contexte, type ContexteAuth } from "../../auth/auth";
import { InscriptionOrganisateur } from "./InscriptionOrganisateur";

afterEach(() => vi.unstubAllGlobals());

function afficher(reponse: Response) {
  const appels: { url: string; corps: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      appels.push({ url, corps: init.body ? JSON.parse(String(init.body)) : null });
      return reponse;
    }),
  );
  const auth: ContexteAuth = {
    utilisateur: { access_token: "jeton-nina", profile: {} } as unknown as User,
    chargement: false,
    seConnecter: vi.fn(async () => {}),
    seDeconnecter: vi.fn(async () => {}),
    rafraichirSession: vi.fn(async () => {}),
    terminerConnexion: vi.fn(async () => "/"),
  };
  const routeur = createMemoryRouter(
    [{ path: "/organisateur", element: <InscriptionOrganisateur /> }],
    { initialEntries: ["/organisateur"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Contexte.Provider value={auth}>
        <RouterProvider router={routeur} />
      </Contexte.Provider>
    </QueryClientProvider>,
  );
  return { auth, appels };
}

describe("Inscription d'un organisateur, étape 2 (ADR 024)", () => {
  it("crée l'organisation puis renouvelle le jeton", async () => {
    const { auth, appels } = afficher(
      Response.json({ organisationId: "org-1", nom: "Les Nuits du Port" }, { status: 201 }),
    );
    expect(screen.getByText("Étape 2 sur 2")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Nom de votre organisation"), "Les Nuits du Port");
    await userEvent.click(screen.getByRole("button", { name: "Créer mon organisation" }));
    await vi.waitFor(() => expect(auth.rafraichirSession).toHaveBeenCalled());
    expect(appels).toHaveLength(1);
    expect(appels[0]!.url).toMatch(/\/organisateur\/inscription$/);
    expect(appels[0]!.corps).toEqual({ nomOrganisation: "Les Nuits du Port" });
  });

  it("affiche l'erreur sans renouveler le jeton si le service est indisponible", async () => {
    const { auth } = afficher(Response.json({ message: "indisponible" }, { status: 503 }));
    await userEvent.type(screen.getByLabelText("Nom de votre organisation"), "Les Nuits du Port");
    await userEvent.click(screen.getByRole("button", { name: "Créer mon organisation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Réessayez dans un instant/);
    expect(auth.rafraichirSession).not.toHaveBeenCalled();
  });
});
