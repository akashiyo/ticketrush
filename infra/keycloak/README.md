# Keycloak — domaine `ticketrush` (ADR 010)

Le fichier `realm-ticketrush.json` est importé par Keycloak **au premier démarrage** du Compose (`--import-realm`). S'il est modifié, il faut supprimer le domaine existant pour qu'il soit réimporté (par exemple `docker compose down -v`, qui efface aussi toutes les données).

- Console d'administration : http://localhost:8000/auth (via Traefik, ADR 013) (compte `admin` / `admin_dev`, valeurs de `.env.example`)
- Émetteur des jetons (`iss`) : `http://localhost:8000/auth/realms/ticketrush`, identique depuis la machine et depuis les autres conteneurs
- Clés publiques (JWKS) depuis un conteneur : `http://keycloak:8080/auth/realms/ticketrush/protocol/openid-connect/certs`

## Rôles

| Rôle                        | Accès                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `acheteur`                  | File d'attente, réservation, paiement, ses billets. Donné à **tout** compte, y compris à l'inscription |
| `organisateur-admin`        | Tout le dashboard de son organisation, gestion des membres                                             |
| `organisateur-gestionnaire` | Événements et tarifs de son organisation                                                               |
| `organisateur-lecteur`      | Consultation des ventes de son organisation                                                            |

Les rôles sont dans le jeton, dans `realm_access.roles`. Les organisateurs ont en plus le champ **`organisation_id`** (UUID), utilisé par la Row-Level Security du Cœur (ADR 016). Seul un administrateur Keycloak peut modifier l'organisation d'un utilisateur.

## Clients

| Client             | Type                                                   | Usage                                                                                                                                             |
| ------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticketrush-web`   | Public, code d'autorisation + PKCE (S256)              | Application web. Connexion par mot de passe directe refusée (OAuth 2.1). Jeton d'accès de 15 min, audience `ticketrush-api`                       |
| `ticketrush-coeur` | Confidentiel, compte de service (`client_credentials`) | Appels du Cœur vers le faux prestataire de paiement. Secret de développement : `ticketrush-coeur-secret-dev`. Audience `ticketrush-faux-paiement` |

URL de retour autorisées pour `ticketrush-web` : `http://localhost:8000/*` (Traefik, adresse par défaut), `http://localhost:5173/*` (Vite, `pnpm dev`) et `http://localhost/*` (Traefik sur le port 80).

## Comptes de test

Mot de passe de tous les comptes : `ticketrush-dev` (valeur de développement uniquement).

| Identifiant                           | Rôles                               | Organisation (`organisation_id`)                         |
| ------------------------------------- | ----------------------------------- | -------------------------------------------------------- |
| `acheteur1`, `acheteur2`, `acheteur3` | acheteur                            | —                                                        |
| `alpha.admin`                         | acheteur, organisateur-admin        | Alpha Productions `6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e01` |
| `alpha.gestion`                       | acheteur, organisateur-gestionnaire | Alpha Productions `6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e01` |
| `beta.admin`                          | acheteur, organisateur-admin        | Beta Live `6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e02`         |
| `beta.lecteur`                        | acheteur, organisateur-lecteur      | Beta Live `6f1c3a52-8d2e-4b7a-9c41-1a2b3c4d5e02`         |

Deux organisations distinctes permettent de tester l'isolation entre organisateurs (scénario S-3).

## Thème de connexion

La page de connexion utilise le thème `ticketrush` (`themes/ticketrush/login`) : celui de
Keycloak (`keycloak.v2`) aux couleurs du site, toujours clair (`darkMode=false`). Il est monté
dans le conteneur par le Compose ; en `start-dev`, une modification est visible sans redémarrer.

- **Espace client ou organisateur** : le site note l'espace demandé dans le `sessionStorage`
  (`ticketrush.espace`) avant de rediriger vers Keycloak, servi à la même adresse
  (`localhost:8000/auth`). Le script du thème (`js/espace.js`) adapte le titre (« Accès à votre
  espace client / organisateur »), ajoute une aide et un lien pour changer d'espace, et masque
  le titre de l'inscription (« Étape 1 sur 2 » côté organisateur). C'est de l'affichage : les
  droits viennent des rôles du jeton.
- **Domaine déjà créé** : `--import-realm` n'importe pas un domaine qui existe déjà. Sur une base
  créée avant l'ajout du thème, l'appliquer une fois (ou repartir de zéro avec `docker compose down -v`) :

  ```sh
  docker compose exec keycloak sh -c '/opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080/auth --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" && /opt/keycloak/bin/kcadm.sh update realms/ticketrush -s loginTheme=ticketrush'
  ```

## Inscription des organisateurs (ADR 024)

Un organisateur crée son compte (inscription Keycloak, espace organisateur), puis son organisation
sur le site : le Cœur appelle alors l'API d'administration avec le client confidentiel
**`ticketrush-inscription`** (compte de service, droits `manage-users` et `view-realm` de
`realm-management`, rien d'autre) pour fixer l'attribut `organisation_id` et donner le rôle
`organisateur-admin`. Ce client est distinct de `ticketrush-coeur`, dont le jeton part vers le faux
prestataire de paiement. Secret de développement : `ticketrush-inscription-secret-dev` (dette D-035).

Sur une base créée avant l'ADR 024, ajouter le client une fois (idempotent) :

```sh
docker compose exec keycloak sh -c '
K=/opt/keycloak/bin/kcadm.sh
$K config credentials --server http://localhost:8080/auth --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"
[ -n "$($K get clients -r ticketrush -q clientId=ticketrush-inscription --fields id --format csv --noquotes)" ] ||
  $K create clients -r ticketrush -s clientId=ticketrush-inscription -s publicClient=false -s secret=ticketrush-inscription-secret-dev -s serviceAccountsEnabled=true -s standardFlowEnabled=false -s directAccessGrantsEnabled=false
$K add-roles -r ticketrush --uusername service-account-ticketrush-inscription --cclientid realm-management --rolename manage-users --rolename view-realm'
```
