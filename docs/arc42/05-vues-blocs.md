# 5. Vues de blocs

> Diagrammes C4 écrits en code dans [`../architecture/workspace.dsl`](../architecture/workspace.dsl) :
> vues `Conteneurs` (niveau 2) et `Composants-Coeur` (niveau 3). Pour les afficher, voir la
> [section 3.3](03-contexte.md). Le niveau 1 (contexte) est en [section 3](03-contexte.md).
>
> Légende commune aux vues : personnes en bleu foncé ; conteneurs en bleu ; **cylindre** = stockage
> de données ; **tuyau** = broker ; **hexagone** = point d'entrée ; **navigateur** = application
> web ; gris = système externe ; **pointillé** = prévu ou non prioritaire.

## 5.1 Niveau 1 : TicketRush dans son environnement

Voir la [section 3.1](03-contexte.md). TicketRush est une boîte noire utilisée par l'acheteur,
l'organisateur et l'exploitant ; elle dépend d'un prestataire de paiement et, plus tard, d'un
service d'e-mails.

## 5.2 Niveau 2 : conteneurs

### Motivation

Le découpage suit l'ADR 001 (monolithe modulaire, services séparés seulement si un scénario
l'exige) et l'ADR 002 (contextes délimités). Chaque relation porte sa technologie et son protocole.

### Unités déployables (notre code)

| Conteneur             | Responsabilité                                                                                 | Technologie           | Pourquoi séparé (scénario)                                    | Piste |
| --------------------- | ---------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------- | ----- |
| **Application web**   | Catalogue, salle d'attente, réservation, back-office et dashboard des organisateurs            | React, Vite, Nginx    | Fichiers statiques mis en cache, servis sans calcul (P-3, ADR 015) | P1 + P2 |
| **File d'attente**    | Entrée, position, admission au débit réglé, jetons d'admission signés, anti-robots             | NestJS, Node.js 24    | P-1, P-5 : monte en charge seule à l'ouverture                | P2    |
| **Cœur**              | Catalogue, Réservation, Organisateurs ; décision de vente ; Outbox ; projection du catalogue   | NestJS, Node.js 24    | C-1 : les trois modules partagent des transactions             | P1    |
| **Analytique**        | Flux des ventes, agrégats par fenêtre, dashboard en direct (SSE)                               | NestJS, KafkaJS       | D-2 : sa panne n'a aucun effet sur la vente                    | P2    |
| **Faux prestataire de paiement** | Simule le prestataire externe ; on peut le couper pendant la démo (modélisé comme système externe) | NestJS        | D-1 : c'est la panne que le comité injecte                    | P2    |

### Briques d'infrastructure

| Conteneur                       | Rôle                                                                                  | Technologie                       | ADR           |
| ------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------- | ------------- |
| **Point d'entrée**              | Seule adresse vue des navigateurs : routage, limite de débit par IP, routes de secours 503, début des traces | Traefik v3       | 013           |
| **Fournisseur d'identité**      | Connexion OIDC (code + PKCE), rôles, organisation dans le jeton                       | Keycloak 26                       | 010           |
| **Base de données**             | Source de vérité : un schéma par module du Cœur, RLS ; base de Keycloak               | PostgreSQL 18                     | 003, 004, 016 |
| **Redis**                       | File (sorted set), anti-rejeu, défis, cache des fiches, agrégats de l'Analytique       | Redis 8, AOF chaque seconde       | 008, 011, 015 |
| **Broker d'événements**         | Événements de vente rejouables 7 jours ; un topic par contexte producteur             | Redpanda (protocole Kafka)        | 006           |
| **Moteur de recherche**         | Modèle de lecture du catalogue public                                                 | Meilisearch                       | 014           |
| **Collecteur de télémétrie**, **Observabilité** | Traces, métriques, journaux ; SLO et alertes ; tableaux de bord versionnés | OpenTelemetry Collector ; Prometheus, Tempo, Loki, Grafana | 017, 018 |

### Interfaces importantes

| Interface                                    | Contrat (dans `packages/contrats`)                    | Producteur → consommateur            |
| -------------------------------------------- | ----------------------------------------------------- | ------------------------------------ |
| API du Cœur (catalogue, réservation, back-office) | `openapi/coeur.yaml`                             | Navigateur → Cœur                    |
| API de la File d'attente                     | `openapi/file-attente.yaml`                           | Navigateur → File                    |
| API du faux prestataire de paiement          | `openapi/faux-paiement.yaml`                          | Cœur → prestataire                   |
| Jeton d'admission (JWT ES256, JWKS publié)   | ADR 011 ; clé publique sur `/.well-known/jwks.json`   | File → navigateur → Cœur             |
| Événements de vente et du catalogue          | `asyncapi/evenements-coeur.yaml` + types TypeScript   | Cœur → Redpanda → projection, Analytique |

Leur compatibilité est vérifiée à chaque poussée par la fonction de fitness n° 2 (ADR 021). Chaque
contrat OpenAPI est en plus comparé aux routes du code par un test du service qui le fournit.
L'Analytique n'est pas encore livrée (pointillé dans les vues).

Le chemin critique d'un achat ne traverse que **Traefik → Cœur → PostgreSQL**, plus le prestataire
au moment du paiement. La File n'est jamais appelée par le Cœur : l'admission voyage dans le jeton
(ADR 005).

## 5.3 Niveau 3 : composants du Cœur

### Motivation

Le Cœur porte l'invariant le plus important (C-1) et trois modules qui doivent rester séparables.
Ses composants sont groupés par module ; chaque module est en architecture hexagonale (ADR 020) :
`domaine/` (règles, ports), `application/` (cas d'usage), `infrastructure/` (adaptateurs), `api/`
(seule porte visible des autres modules).

### Module Réservation (sous-domaine cœur)

| Composant                     | Responsabilité                                                                                         | Code (`services/coeur/src/reservation/`) |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| API Réservation               | `GET /evenements/:id/plan`, `POST /evenements/:id/blocages`, `POST /reservations/:id/paiement`          | `infrastructure/http/`                   |
| Bloquer une place             | Vérifie le jeton d'admission, puis bloque 10 minutes                                                    | `application/bloquer-place.ts`           |
| Payer une réservation         | Délai restant (marge 15 s), paiement idempotent, émission du billet, place perdue → à rembourser        | `application/payer-reservation.ts`       |
| Vérificateur d'admission      | Signature ES256, émetteur, audience, acheteur (`sub`), vente (`evt`), expiration                         | `infrastructure/verificateur-admission-jose.ts` |
| Dépôt des places              | `UPDATE` conditionnel (numéroté) ou `SKIP LOCKED` (placement libre) + `PlaceBloquee` dans l'Outbox       | `infrastructure/depot-sieges-postgres.ts` |
| Dépôt des réservations        | Billet + place vendue + `BilletEmis` en une transaction ; `UNIQUE (événement, place)`                    | `infrastructure/depot-reservations-postgres.ts` |
| Passerelle de paiement        | Délai 2 s, 3 tentatives avec attente aléatoire, même clé d'idempotence, disjoncteur                     | `infrastructure/paiement/`               |
| Tâches de fond                | Libération des places expirées (5 s), relais de l'Outbox (200 ms)                                       | `infrastructure/taches-periodiques.ts`   |
| Statistiques des ventes       | Ventes par événement, exposées aux Organisateurs par `api/`                                             | `infrastructure/statistiques-ventes-postgres.ts` |
| Contrôle du stock             | Places par statut et violations de l'invariant, exportées en métriques toutes les 10 s                  | `infrastructure/controle-stock-postgres.ts`, `metriques-reservation.ts` |
| Registre des jetons consommés | Anti-rejeu : `SET jti NX EX` au blocage, jeton rendu si la place est prise                              | `infrastructure/registre-jetons-redis.ts` |
| Mise en vente                 | Crée les places d'un événement publié (rangs de 100), suit les prix ; idempotent                        | `application/mettre-en-vente.ts`, `infrastructure/mise-en-vente-kafka.ts` |

### Module Catalogue (support, côté lecture du CQRS)

| Composant              | Responsabilité                                                                                      | Code (`services/coeur/src/catalogue/`) |
| ---------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------- |
| API Catalogue          | `GET /catalogue/recherche`, `GET /catalogue/evenements/:id` ; public, sans compte                   | `infrastructure/http/`                 |
| Index de recherche     | Recherche par mots (fautes tolérées), filtres ville, genre, dates                                   | `infrastructure/index-meilisearch.ts`  |
| Fiches en cache        | Cache-aside Redis, verrou anti-avalanche, repli sur PostgreSQL                                      | `infrastructure/lecture-fiche-en-cache.ts`, `cache-redis.ts` |
| Projection             | Consomme `catalogue.evenements`, met à jour l'index et les fiches, ignore les versions anciennes    | `application/projeter-evenement.ts`, `infrastructure/projection.ts` |

### Module Organisateurs (support, côté écriture)

| Composant               | Responsabilité                                                                                | Code (`services/coeur/src/organisateurs/`) |
| ----------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------ |
| API back-office         | Salles, événements, tarifs, publication, ventes, journal (`/organisateur`)                    | `infrastructure/http/`                     |
| Gestion des événements  | Règles métier et rôles (`peutModifier`) ; seuls les changements publics émettent un événement | `application/gestion-evenements.ts`        |
| Dépôt sous RLS          | Organisation du jeton fixée par `set_config(…, true)`, rôle sans privilège, audit et Outbox dans la même transaction | `infrastructure/depot-evenements-postgres.ts` |

### Commun

| Composant       | Responsabilité                                                                  | Code (`services/coeur/src/commun/`) |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------------- |
| Authentification | Vérifie les jetons Keycloak localement ; gardes `ExigerRole`, `ExigerUnDesRoles` | `authentification.ts`               |
| Outbox et relais | Table Outbox par schéma, relais par polling, producteur et consommateur KafkaJS | `evenements/`                       |

### Règles entre modules, vérifiées en CI

| Règle                                                                       | Vérifiée par                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------ |
| Un module n'importe d'un autre que son dossier `api/`                        | dependency-cruiser (`coeur-modules-par-api`)     |
| Le domaine ne dépend ni de l'application, ni de l'infrastructure, ni d'une bibliothèque technique | dependency-cruiser (`domaine-sans-…`) |
| Un module n'écrit que dans son schéma PostgreSQL (`reservation`, `catalogue`, `organisateurs`) | Migrations par module ; rôle par module à venir (dette D-021) |
| Le Cœur n'importe aucun autre service, seulement `packages/contrats` et `packages/observabilite` | dependency-cruiser (`pas-d-autre-service`) |

Seule dépendance entre modules aujourd'hui : les Organisateurs lisent les ventes par
`reservation/api` (statistiques). Les autres effets passent par les événements : les Organisateurs
publient ; le Catalogue projette (ADR 023) ; la Réservation crée les places d'un événement publié
et suit ses prix (composant « Mise en vente », groupe de consommateurs
`coeur-reservation-mise-en-vente`).
