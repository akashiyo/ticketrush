import { type ReactNode, useEffect } from "react";
import { Link, useLocation } from "react-router";

import { roleOrganisateur, rolesDe, useAuth } from "./auth";

/**
 * Garde des pages organisateurs (back-office, ventes en direct) : sans session, connexion dans
 * l'espace organisateur ; avec un compte qui n'est pas (encore) organisateur, `siPasOrganisateur`
 * (l'espace organisateur y propose de créer son organisation, ADR 024) au lieu d'une erreur 403.
 * Confort d'affichage seulement : le Cœur et l'Analytique vérifient eux-mêmes les rôles et
 * l'organisation du jeton (ADR 010, 016).
 */
export function ReserveAuxOrganisateurs({
  children,
  siPasOrganisateur,
}: {
  children: ReactNode;
  siPasOrganisateur?: ReactNode;
}) {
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
      siPasOrganisateur ?? (
        <div className="encart">
          <h2>Cet espace est réservé aux organisateurs</h2>
          <p>
            Votre compte n'est rattaché à aucune organisation. Créez votre espace organisateur, ou
            connectez-vous avec un compte organisateur.
          </p>
          <p className="actions">
            <Link to="/organisateur" className="bouton">
              Créer mon espace organisateur
            </Link>
            <ChangerDeCompte />
          </p>
        </div>
      )
    );
  }
  return <>{children}</>;
}

/** Se reconnecter avec un autre compte (Keycloak redemande l'identifiant : prompt=login). */
export function ChangerDeCompte() {
  const { seConnecter } = useAuth();
  const location = useLocation();
  return (
    <button
      type="button"
      className="bouton-secondaire"
      onClick={() => void seConnecter(location.pathname, "organisateur", { changerDeCompte: true })}
    >
      Se connecter avec un compte organisateur
    </button>
  );
}
