import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider } from "react-router";

import { roleOrganisateur, rolesDe, useAuth } from "../auth/auth";
import { Catalogue } from "../pages/p1/Catalogue";
import { FicheEvenement } from "../pages/p1/FicheEvenement";
import { Organisateur } from "../pages/p1/Organisateur";
import { Reservation } from "../pages/p1/Reservation";
import { Accueil } from "../pages/p2/Accueil";
import { ConnexionRetour } from "../pages/p2/ConnexionRetour";
import { SalleAttente } from "../pages/p2/SalleAttente";
import { TableauDirect } from "../pages/p2/TableauDirect";

/**
 * Routes de l'application. Chaque page vit dans le dossier de sa piste :
 * pages/p1 (catalogue, réservation, organisateurs) et pages/p2 (connexion, file d'attente,
 * ventes en direct des organisateurs).
 */
export const routes = [
  {
    element: <Gabarit />,
    children: [
      { path: "/", element: <Catalogue /> },
      { path: "/evenements/:evenementId", element: <FicheEvenement /> },
      // Accès direct à une vente par son identifiant (développement, démonstration).
      { path: "/acces", element: <Accueil /> },
      { path: "/connexion/retour", element: <ConnexionRetour /> },
      { path: "/vente/:evenementId", element: <SalleAttente /> },
      { path: "/vente/:evenementId/reservation", element: <Reservation /> },
      { path: "/organisateur", element: <Organisateur /> },
      // Tableau de bord en direct (module Analytique, ADR 019).
      { path: "/organisateur/direct", element: <TableauDirect /> },
      { path: "/organisateur/direct/:evenementId", element: <TableauDirect /> },
      { path: "*", element: <p role="alert">Page introuvable.</p> },
    ],
  },
];

const routeur = createBrowserRouter(routes);

export function Application() {
  return <RouterProvider router={routeur} />;
}

const LIBELLES_ROLE = {
  "organisateur-admin": "administrateur",
  "organisateur-gestionnaire": "gestionnaire",
  "organisateur-lecteur": "lecture seule",
} as const;

function Gabarit() {
  const { utilisateur, seConnecter, seDeconnecter } = useAuth();
  const nom = utilisateur
    ? String(utilisateur.profile.given_name ?? utilisateur.profile.preferred_username ?? "")
    : "";
  // Un client n'a pas d'indication ; un organisateur voit son espace et son rôle.
  const role = roleOrganisateur(rolesDe(utilisateur));
  return (
    <>
      <header className="entete">
        <div className="entete-contenu">
          <Link to="/" className="marque">
            <span className="marque-logo" aria-hidden="true">
              T
            </span>
            TicketRush
          </Link>
          <nav className="navigation" aria-label="Navigation principale">
            <NavLink to="/" end>
              Concerts et événements
            </NavLink>
            <NavLink to="/organisateur">Espace organisateur</NavLink>
          </nav>
          {utilisateur ? (
            <span className="compte">
              {role && (
                <Link to="/organisateur" className="badge-organisateur">
                  Organisateur · {LIBELLES_ROLE[role]}
                </Link>
              )}
              <span className="avatar" aria-hidden="true">
                {nom.slice(0, 1)}
              </span>
              {nom}{" "}
              <button type="button" onClick={() => void seDeconnecter()}>
                Se déconnecter
              </button>
            </span>
          ) : (
            <span className="compte">
              <button type="button" onClick={() => void seConnecter(window.location.pathname)}>
                Se connecter
              </button>
            </span>
          )}
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="pied">
        <div className="pied-contenu">
          <span>© 2026 TicketRush — billetterie de démonstration (projet ESGI)</span>
          <span>
            Vous organisez des événements ?{" "}
            <Link to="/organisateur">Créer votre espace organisateur</Link>
          </span>
          <span>Paiement simulé · aucune donnée bancaire réelle</span>
        </div>
      </footer>
    </>
  );
}
