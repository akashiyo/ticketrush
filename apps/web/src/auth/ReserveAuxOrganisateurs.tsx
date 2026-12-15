import { type ReactNode, useEffect } from "react";
import { Link, useLocation } from "react-router";

import { roleOrganisateur, rolesDe, useAuth } from "./auth";

/**
 * Garde des pages organisateurs (back-office, ventes en direct) : sans session, connexion dans
 * l'espace organisateur ; avec un compte client, une explication et un changement de compte au
 * lieu d'une erreur 403. Confort d'affichage seulement : le Cœur et l'Analytique vérifient
 * eux-mêmes les rôles et l'organisation du jeton (ADR 010, 016).
 */
export function ReserveAuxOrganisateurs({ children }: { children: ReactNode }) {
  const { utilisateur, chargement, seConnecter } = useAuth();
  const location = useLocation();
  useEffect(() => {
    if (!chargement && !utilisateur) void seConnecter(location.pathname, "organisateur");
  }, [chargement, utilisateur, seConnecter, location.pathname]);

  if (!utilisateur) return <p role="status">Connexion à votre espace organisateur…</p>;

  const roles = rolesDe(utilisateur);
  // Jeton illisible : on laisse le serveur décider (il répondra 403 si besoin).
  if (roles !== null && !roleOrganisateur(roles)) {
    return (
      <div className="reserve">
        <h2>Cet espace est réservé aux organisateurs</h2>
        <p>
          Vous êtes connecté avec un compte client. Pour gérer vos événements, connectez-vous avec
          le compte organisateur fourni par TicketRush.
        </p>
        <p className="reserve-actions">
          <button
            type="button"
            onClick={() =>
              void seConnecter(location.pathname, "organisateur", { changerDeCompte: true })
            }
          >
            Se connecter avec un compte organisateur
          </button>
          <Link to="/" className="bouton bouton-secondaire">
            Retour aux concerts
          </Link>
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
