import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { User } from "oidc-client-ts";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Contexte, type ContexteAuth } from "../../auth/auth";
import {
  type ApiAnalytique,
  creerApiAnalytique,
  type EtatFlux,
  type TableauDeBord,
} from "./api-analytique";
import { TableauDirect } from "./TableauDirect";

const EVT = "7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50";

const TABLEAU: TableauDeBord = {
  evenementId: EVT,
  titre: "Concert de démonstration",
  debutLe: "2027-06-01T20:00:00.000Z",
  genereLe: "2026-12-09T10:00:00.000Z",
  totaux: {
    ventes: 1_250,
    blocagesEnCours: 40,
    blocages: 1_400,
    expirations: 110,
    chiffreAffairesCentimes: 6_250_000,
    retardataires: 0,
    capacite: 5_000,
    tauxRemplissage: 0.25,
  },
  categories: [
    { categorieId: "fosse", libelle: "Fosse", capacite: 1_000, ventes: 1_000, tauxRemplissage: 1 },
  ],
  parSeconde: [],
  parMinute: [],
  file: {
    enAttente: 8_400,
    debitParSeconde: 50,
    placesRestantes: 3_710,
    mesureLe: "2026-12-09T10:00:00.000Z",
  },
};

beforeAll(() => {
  // Recharts mesure son conteneur : jsdom n'a pas de ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

function afficher(api: ApiAnalytique, chemin = `/organisateur/direct/${EVT}`) {
  const auth: ContexteAuth = {
    utilisateur: { access_token: "jeton", profile: {} } as unknown as User,
    chargement: false,
    seConnecter: vi.fn(async () => {}),
    seDeconnecter: vi.fn(async () => {}),
    rafraichirSession: vi.fn(async () => {}),
    terminerConnexion: vi.fn(async () => "/"),
  };
  const routeur = createMemoryRouter(
    [
      { path: "/organisateur/direct", element: <TableauDirect api={api} /> },
      { path: "/organisateur/direct/:evenementId", element: <TableauDirect api={api} /> },
    ],
    { initialEntries: [chemin] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Contexte.Provider value={auth}>
        <RouterProvider router={routeur} />
      </Contexte.Provider>
    </QueryClientProvider>,
  );
}

const faussesDonnees = (etat: EtatFlux, tableau: TableauDeBord | null): ApiAnalytique => ({
  evenements: vi.fn(async () => [
    { evenementId: EVT, titre: TABLEAU.titre, debutLe: TABLEAU.debutLe },
  ]),
  suivre: vi.fn((_id, surTableau, surEtat) => {
    surEtat(etat);
    if (tableau) surTableau(tableau);
    return () => {};
  }),
});

describe("Tableau de bord en direct", () => {
  it("affiche les indicateurs reçus par le flux", async () => {
    afficher(faussesDonnees("direct", TABLEAU));
    expect(
      await screen.findByRole("heading", { name: "Concert de démonstration" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/En direct/)).toBeInTheDocument();
    expect(screen.getByText(/1\s250 \/ 5\s000/)).toBeInTheDocument();
    expect(screen.getByText("25 %")).toBeInTheDocument();
    expect(screen.getByText(/8\s400/)).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Fosse" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Concert de démonstration" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("n'affiche rien d'un événement d'une autre organisation", async () => {
    afficher(faussesDonnees("introuvable", null));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Aucune donnée/);
  });
});

describe("Client de l'Analytique", () => {
  it("lit les messages SSE découpés n'importe où et envoie le jeton dans l'en-tête", async () => {
    const texte = `event: tableau\ndata: ${JSON.stringify(TABLEAU)}\n\n`;
    const morceaux = [texte.slice(0, 17), texte.slice(17, 60), texte.slice(60)];
    const corps = new ReadableStream<Uint8Array>({
      start(controleur) {
        for (const m of morceaux) controleur.enqueue(new TextEncoder().encode(m));
      },
    });
    const appel = vi.fn(async () => new Response(corps, { status: 200 }));
    vi.stubGlobal("fetch", appel);

    const recus: TableauDeBord[] = [];
    const arreter = creerApiAnalytique(() => "jeton-orga", "/api/analytique").suivre(
      EVT,
      (t) => recus.push(t),
      () => {},
    );
    await vi.waitFor(() => expect(recus).toHaveLength(1));
    arreter();
    expect(recus[0]!.totaux.ventes).toBe(1_250);
    expect(appel).toHaveBeenCalledWith(
      `/api/analytique/evenements/${EVT}/flux`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer jeton-orga" }) as unknown,
      }),
    );
  });
});
