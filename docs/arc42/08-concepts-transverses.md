# 8. Concepts transverses

> Les règles qui valent pour tous les blocs. Chacune renvoie à l'ADR qui la décide et au scénario
> qu'elle sert. Le code de référence est indiqué quand il existe.

## 8.1 Modèle du domaine et langage omniprésent

- Le vocabulaire du domaine est en **français**, du mur d'Event Storming jusqu'au code :
  `Evenement`, `Siege`, `Reservation`, `Billet`, `JetonAdmission`, `PlaceBloquee`… Le
  [glossaire](12-glossaire.md) fait foi.
- Un **contexte délimité = un module** (ou un service) avec son propre modèle : le Catalogue et les
  Organisateurs parlent tous deux d'« événement », mais ce ne sont pas les mêmes objets (ADR 002,
  023). Ils ne partagent que des événements publiés au format du contrat.
- Le **domaine est pur** : ni NestJS, ni Drizzle, ni réseau. Les ports sont des interfaces du
  domaine ; les adaptateurs sont dans `infrastructure/` (hexagonal, ADR 020). Vérifié par
  dependency-cruiser (ADR 021).

## 8.2 Cohérence et transactions

- **Une décision = une transaction PostgreSQL locale.** Aucune transaction ne traverse deux
  services ; aucune ne traverse deux schémas (ADR 002, 004).
- **Écritures conditionnelles plutôt que verrous longs** : `UPDATE … WHERE <condition> RETURNING`,
  `FOR UPDATE SKIP LOCKED` pour les tâches et le placement libre (ADR 003, 007).
- **Contraintes en base comme filet de sécurité** : `UNIQUE (evenement_id, siege_id)`, `CHECK` sur
  la cohérence du statut d'une place. Un bug applicatif bute sur la base.
- **L'heure de référence est celle de PostgreSQL** (`now()`) pour les blocages et les expirations,
  jamais celle d'une instance.
- **Ce qui est affiché peut être en retard, ce qui est vendu jamais** : disponibilités, recherche
  et analytique sont des modèles de lecture, éventuellement cohérents (PACELC : cohérence pour la
  vente, latence pour l'affichage).

## 8.3 Communication et événements

- **Synchrone** (REST + JSON, contrats OpenAPI) seulement quand l'utilisateur attend ;
  **asynchrone** (Redpanda) entre contextes (ADR 005, 006).
- **Outbox** : l'événement est écrit dans la même transaction que l'effet métier, puis relayé
  (ADR 007). Livraison **au moins une fois**, dans l'ordre d'écriture, clé de partition =
  l'événement (le spectacle) pour garder l'ordre d'une vente.
- **Enveloppe commune** des événements (`packages/contrats`) : `id` (clé d'idempotence des
  consommateurs), `type`, `versionSchema`, `survenuLe`, `evenementId` (clé de partition),
  `organisationId`, `donnees`. Les événements du catalogue portent l'**état complet** et un
  `versionEvenement` : un consommateur ignore une version plus ancienne que celle qu'il connaît
  (doublons, désordre, rejeu).
- **Évolution compatible** des contrats : ajouter un champ optionnel, jamais en retirer ni en
  rendre un obligatoire. Vérifié par la fonction de fitness n° 2 (ADR 021).

## 8.4 Idempotence de bout en bout

| Étape                            | Mécanisme                                                                       | ADR      |
| -------------------------------- | ------------------------------------------------------------------------------- | -------- |
| Entrée dans la file              | `ZADD NX` : une position par compte, la même pour tous ses onglets              | 008, 012 |
| Paiement depuis le navigateur    | En-tête `Idempotency-Key` gardé sur 503, renouvelé sur 402                      | 005      |
| Cœur → prestataire               | Clé `réservation:clé du navigateur`, la même pour chaque nouvelle tentative     | 005      |
| Réservation déjà payée           | Renvoie le billet déjà émis au lieu de payer de nouveau                         | 003      |
| Émission du billet               | `UNIQUE (evenement_id, siege_id)` et un billet par réservation                  | 003      |
| Consommateurs d'événements       | Identifiant ou version de l'événement mémorisé avec le traitement               | 007, 019 |

## 8.5 Résilience et gestion des erreurs

- **Délai maximal sur tout appel réseau** ; **nouvelles tentatives** avec attente croissante et
  aléatoire **uniquement** sur des opérations idempotentes ; **disjoncteur** vers le prestataire de
  paiement (ADR 005).
- **Échouer vite et honnêtement** : 409 place prise, 402 paiement refusé, 503 paiement
  indisponible, 429 débit dépassé ; routes de secours Traefik qui répondent 503 quand un service est
  arrêté, au lieu d'un 404 trompeur (ADR 013).
- **Dégradation explicite** : Redis tombe → les fiches sont lues dans PostgreSQL ; Meilisearch tombe
  → la recherche répond 503, la vente continue ; le broker tombe → les événements attendent dans
  l'Outbox ; l'observabilité tombe → la télémétrie est abandonnée (ADR 015, 007, 017).
- **Erreurs du domaine typées** (`PlaceIndisponible`, `PaiementIndisponible`…), traduites en codes
  HTTP à un seul endroit par contrôleur. Toute autre erreur reste une 500 et consomme le budget
  d'erreur (ADR 018).
- **Instances sans état** : tout état de vente est dans PostgreSQL ou Redis ; les tâches de fond se
  partagent le travail par `SKIP LOCKED`. Une instance peut être arrêtée à tout moment (D-5, D-8).

## 8.6 Sécurité

- **Zéro confiance entre services** : chaque service vérifie lui-même les jetons ; un appel interne
  n'est jamais accepté parce qu'il vient du réseau Docker (ADR 010).
- **Jetons vérifiés localement** : Keycloak (RS256, JWKS en cache) pour l'identité ; jeton
  d'admission de la File (ES256, durée 10 min, lié à l'acheteur et à la vente) pour l'accès à la
  vente. Moindre privilège : le Cœur vérifie mais ne peut pas signer (ADR 011).
- **Isolation multi-tenant par la base** : RLS `ENABLE` + `FORCE`, organisation fixée par
  `set_config(…, true)` à partir du jeton, rôle sans privilège ; échec sûr si l'organisation n'est
  pas fixée (ADR 016).
- **Audit en ajout seul**, dans la même transaction que la modification (ADR 016).
- **Défense en profondeur contre les robots** : limite de débit, preuve de travail, compte
  obligatoire, une position par compte (ADR 012).
- **Données personnelles minimales** : les événements publiés ne portent que des identifiants
  techniques, jamais de nom ni d'adresse e-mail (RGPD).
- **Secrets** jamais versionnés : `.env.example` versionné, secrets de développement générés
  localement (ADR 022).

## 8.7 Observabilité

- **OpenTelemetry dans chaque service**, chargé avant l'application
  (`node --import @ticketrush/observabilite/demarrer`) : traces HTTP, NestJS, PostgreSQL, Redis,
  KafkaJS ; journaux JSON avec `trace_id` ; Collector → Prometheus, Tempo, Loki, Grafana (ADR 017).
- **Métriques RED** de chaque route, mesurées à Traefik pour les SLO (ADR 018) ; **métriques
  métier** dans la couche infrastructure (jamais dans le domaine) :

| Métrique                                    | Service | Sert à                                                        |
| ------------------------------------------- | ------- | ------------------------------------------------------------- |
| `ticketrush_file_longueur`, `_admissions_total` | File    | P-1, P-6 : file et débit d'admission                          |
| `ticketrush_paiement_demandes_total`        | Faux prestataire | D-1 : demandes reçues par résultat                    |
| `ticketrush_reservation_blocages_total{resultat}` | Cœur | P-2 : places obtenues, déjà prises, jetons refusés            |
| `ticketrush_reservation_paiements_total{resultat}` | Cœur | D-1 : billets, refus, prestataire indisponible               |
| `ticketrush_reservation_places{statut}`     | Cœur    | Remplissage de la vente : libres, bloquées, vendues           |
| `ticketrush_reservation_violations_stock{regle}` | Cœur | C-1 : invariant zéro survente, toujours 0 (alerte critique sinon) |
| `ticketrush_catalogue_projection_decalage_seconds` | Cœur | Fraîcheur du modèle de lecture (CQRS) : délai événement → projection |

- **Tableaux de bord et règles en code**, versionnés dans `infra/observabilite/` (ADR 017, 018).
- Limite connue : la trace s'arrête à l'Outbox (dette D-031).

## 8.8 Configuration et déploiement

- **Configuration par variables d'environnement**, lue en un seul endroit par service
  (`commun/config.ts` pour le Cœur), avec des valeurs par défaut pour le développement local ; le
  Compose fournit les valeurs réelles. Les variables OpenTelemetry sont les variables standard.
- **Migrations par module**, rejouées au démarrage du Cœur (journal par schéma) ; données de
  démonstration chargées une seule fois (vente de 5 000 places).
- **Contrôles de santé** sur chaque conteneur ; démarrage ordonné par `depends_on: service_healthy`
  (ADR 022, M-2).

## 8.9 Tests et gouvernance

| Niveau                       | Outil                                   | Exemple                                                         |
| ---------------------------- | --------------------------------------- | --------------------------------------------------------------- |
| Domaine et cas d'usage       | Vitest, doublures des ports             | Règles du blocage, du paiement, des rôles                       |
| Intégration                  | Vitest + Testcontainers (vrais PostgreSQL, Redis, Meilisearch) | 50 acheteurs → 1 gagnant ; RLS (S-3) ; contrôle du stock |
| Contrats                     | oasdiff, comparateur AsyncAPI, test des routes | Fitness n° 2                                             |
| Architecture                 | dependency-cruiser                      | Fitness n° 1 (M-3)                                              |
| Charge et cohérence          | k6 + contrôle SQL                       | Fitness n° 3 (réduit en CI) ; test complet avant chaque jalon (C-1) |

Une dette volontaire est inscrite au [registre](../dette-technique.md) dans le même commit que la
décision ou le code qui la crée.
