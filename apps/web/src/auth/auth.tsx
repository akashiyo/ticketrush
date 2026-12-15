import { User, UserManager, WebStorageStateStore } from "oidc-client-ts";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { config } from "../commun/config";

/**
 * Connexion par Keycloak en OpenID Connect, flux « code d'autorisation + PKCE »
 * (ADR 010) : l'application ne voit jamais le mot de passe. La bibliothèque
 * oidc-client-ts gère PKCE, l'échange du code et le renouvellement du jeton.
 */
export function creerGestionnaire(origine = window.location.origin): UserManager {
  return new UserManager({
    authority: config.keycloakUrl,
    client_id: config.keycloakClientId,
    redirect_uri: `${origine}/connexion/retour`,
    post_logout_redirect_uri: `${origine}/`,
    response_type: "code",
    scope: "openid profile email",
    // Session limitée à l'onglet : rien ne survit à la fermeture du navigateur.
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    automaticSilentRenew: true,
  });
}

/** Dernière page demandée avant la connexion, pour un retour de Keycloak rejoué. */
const CLE_DERNIER_RETOUR = "connexion.dernierRetour";

/**
 * Espace dans lequel on se connecte : il ne change que la page de connexion (titre, aide), lue
 * par le thème Keycloak « ticketrush » (infra/keycloak/themes), servi à la même adresse. Les
 * droits, eux, viennent toujours des rôles du jeton (ADR 010, 016).
 */
export type Espace = "client" | "organisateur";
const CLE_ESPACE = "ticketrush.espace";

export const ROLES_ORGANISATEUR = [
  "organisateur-admin",
  "organisateur-gestionnaire",
  "organisateur-lecteur",
] as const;

/**
 * Rôles du domaine lus dans le jeton d'accès (claim realm_access.roles), pour l'affichage
 * seulement : chaque service vérifie lui-même la signature et les rôles. Null si le jeton est
 * illisible.
 */
export function rolesDe(utilisateur: User | null): string[] | null {
  if (!utilisateur) return [];
  try {
    const charge = utilisateur.access_token.split(".")[1] ?? "";
    const json = atob(charge.replace(/-/g, "+").replace(/_/g, "/"));
    const contenu = JSON.parse(json) as { realm_access?: { roles?: unknown } };
    const roles = contenu.realm_access?.roles;
    return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === "string") : [];
  } catch {
    return null;
  }
}

/** Le rôle d'organisateur le plus élevé du jeton, ou null pour un client. */
export function roleOrganisateur(
  roles: string[] | null,
): (typeof ROLES_ORGANISATEUR)[number] | null {
  return ROLES_ORGANISATEUR.find((r) => roles?.includes(r)) ?? null;
}

export interface ContexteAuth {
  utilisateur: User | null;
  chargement: boolean;
  /**
   * Redirige vers Keycloak, puis revient sur `retour` une fois connecté. `changerDeCompte`
   * redemande l'identifiant même si une session Keycloak est ouverte (prompt=login).
   */
  seConnecter: (
    retour: string,
    espace?: Espace,
    options?: { changerDeCompte?: boolean },
  ) => Promise<void>;
  seDeconnecter: () => Promise<void>;
  /**
   * Renouvelle le jeton sans quitter la page (jeton de rafraîchissement) : après l'inscription
   * d'un organisateur, le nouveau jeton porte son rôle et son organisation (ADR 024).
   */
  rafraichirSession: () => Promise<void>;
  /** Termine la connexion au retour de Keycloak et renvoie l'adresse de retour. */
  terminerConnexion: () => Promise<string>;
}

/** Exporté pour les tests, qui fournissent un utilisateur factice. */
export const Contexte = createContext<ContexteAuth | null>(null);

export function FournisseurAuth({
  gestionnaire,
  children,
}: {
  gestionnaire: UserManager;
  children: ReactNode;
}) {
  const [utilisateur, setUtilisateur] = useState<User | null>(null);
  const [chargement, setChargement] = useState(true);

  useEffect(() => {
    let actif = true;
    void gestionnaire.getUser().then((u) => {
      if (!actif) return;
      setUtilisateur(u && !u.expired ? u : null);
      setChargement(false);
    });
    const surChargement = (u: User) => setUtilisateur(u);
    const surDeconnexion = () => setUtilisateur(null);
    gestionnaire.events.addUserLoaded(surChargement);
    gestionnaire.events.addUserUnloaded(surDeconnexion);
    gestionnaire.events.addAccessTokenExpired(surDeconnexion);
    return () => {
      actif = false;
      gestionnaire.events.removeUserLoaded(surChargement);
      gestionnaire.events.removeUserUnloaded(surDeconnexion);
      gestionnaire.events.removeAccessTokenExpired(surDeconnexion);
    };
  }, [gestionnaire]);

  const seConnecter = useCallback(
    (retour: string, espace: Espace = "client", options: { changerDeCompte?: boolean } = {}) => {
      window.sessionStorage.setItem(CLE_DERNIER_RETOUR, retour);
      window.sessionStorage.setItem(CLE_ESPACE, espace);
      return gestionnaire.signinRedirect({
        state: { retour },
        ...(options.changerDeCompte ? { prompt: "login" } : {}),
      });
    },
    [gestionnaire],
  );
  const seDeconnecter = useCallback(() => gestionnaire.signoutRedirect(), [gestionnaire]);
  const rafraichirSession = useCallback(async () => {
    const u = await gestionnaire.signinSilent();
    if (u) setUtilisateur(u);
  }, [gestionnaire]);
  const terminerConnexion = useCallback(async () => {
    try {
      const u = await gestionnaire.signinRedirectCallback();
      setUtilisateur(u);
      return (u.state as { retour?: string } | undefined)?.retour ?? "/";
    } catch (erreur) {
      // Bouton « précédent » après la connexion : le navigateur repasse par Keycloak, qui
      // renvoie aussitôt ici avec un state déjà consommé (« No matching state found in
      // storage »). Si la session est valide, ce n'est pas une erreur : on revient à la page.
      const u = await gestionnaire.getUser();
      if (!u || u.expired) throw erreur;
      setUtilisateur(u);
      return window.sessionStorage.getItem(CLE_DERNIER_RETOUR) ?? "/";
    }
  }, [gestionnaire]);

  const valeur = useMemo(
    () => ({
      utilisateur,
      chargement,
      seConnecter,
      seDeconnecter,
      rafraichirSession,
      terminerConnexion,
    }),
    [utilisateur, chargement, seConnecter, seDeconnecter, rafraichirSession, terminerConnexion],
  );
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

export function useAuth(): ContexteAuth {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("useAuth doit être utilisé dans <FournisseurAuth>");
  return contexte;
}
