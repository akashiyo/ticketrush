# 4. Stratégie de solution

> Les décisions fondamentales, en une page, et le scénario de qualité qui justifie chacune. Le
> détail est dans les ADR ([section 9](../adr/liste-adr.md)) ; les scénarios dans la
> [section 10](10-exigences-qualite.md).

## 4.1 Les quatre problèmes à résoudre

| Problème                                   | Qualité            | Scénarios pilotes            | Idée directrice                                                                                     |
| ------------------------------------------ | ------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------- |
| 50 000 acheteurs arrivent dans la même minute | Performance au pic | P-1, P-5, P-6                | **Ne jamais laisser la foule toucher la base du stock** : une file d'attente à part, qui admet au débit que la réservation supporte |
| Plusieurs acheteurs veulent la même place  | Cohérence          | C-1                          | **Une seule source de vérité, qui tranche atomiquement** : PostgreSQL, un `UPDATE` conditionnel et une contrainte d'unicité |
| Un composant tombe pendant la vente        | Disponibilité      | D-1 à D-8                    | **Isoler ce qui peut tomber** : un seul appel synchrone externe (le paiement), protégé ; tout le reste en asynchrone |
| Robots, doublons, organisateurs concurrents | Équité, sécurité  | E-1, S-1 à S-6               | **Défense en profondeur** : plusieurs couches indépendantes, chacune vérifiée localement sans appel réseau |

## 4.2 Décisions structurantes

| Décision                                                                                                                                       | Pourquoi (scénario)                                                                                                         | ADR           |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **Monolithe modulaire** pour le Cœur (Catalogue, Réservation, Organisateurs) ; un service séparé seulement quand un scénario l'exige          | C-1 : la réservation et l'émission du billet tiennent dans une transaction locale. Pas de saga distribuée, pas de « monolithe distribué » à deux personnes | 001           |
| **4 unités déployables** : Cœur, File d'attente, Analytique, faux prestataire de paiement                                                     | P-1 : la File monte en charge seule. D-2 : l'Analytique tombe sans toucher la vente. D-1 : le prestataire se coupe pour la démo | 002           |
| **PostgreSQL seule source de vérité** du stock ; blocage par `UPDATE … WHERE statut = 'libre'` et `UNIQUE (événement, place)` sur les billets | C-1 : deux protections indépendantes. Le cache et les projections ne décident jamais d'une vente                             | 003, 004      |
| **File d'attente** dans un sorted set Redis, admission au débit réglé, **jeton d'admission signé** (ES256) vérifié localement par le Cœur      | P-1, P-6 : la foule reste dans Redis ; P-2 : le Cœur ne reçoit que le débit admis. S-2 : jeton infalsifiable, sans appel réseau | 008, 009, 011 |
| **Synchrone seulement quand l'utilisateur attend** (REST + OpenAPI) ; **événements** entre contextes (Redpanda) publiés par une **Outbox**     | D-2 : l'Analytique arrêtée ne bloque rien ; M-1 : un consommateur s'ajoute sans toucher le producteur ; 0 événement perdu      | 005, 006, 007 |
| **CQRS pour le catalogue public** : projection vers Meilisearch ; **cache-aside** Redis des fiches                                             | P-3 : la recherche au pic ne charge pas la base qui protège le stock                                                         | 014, 015, 023 |
| **Row-Level Security** pour l'isolation des organisateurs, organisation tirée du jeton, audit en ajout seul                                    | S-3, S-4 : un bug applicatif ne suffit pas à fuiter les données d'un autre organisateur                                     | 016           |
| **Keycloak hors du chemin critique** : connexion avant l'ouverture, jetons vérifiés localement (JWKS en cache)                                 | P-1, D-4 : l'ouverture ne déclenche aucun appel à Keycloak                                                                  | 010           |
| **Défense anti-robots en 4 couches** : limite de débit Traefik, preuve de travail ALTCHA, compte obligatoire, une position par compte          | S-1, S-5, S-6 : aucune couche ne suffit seule                                                                                | 012, 013      |
| **OpenTelemetry** partout, SLO calculés dans Prometheus, alertes par vitesse de consommation du budget                                         | O-1, O-2, D-3 : on voit la panne avant l'acheteur, on la mesure en budget d'erreur                                          | 017, 018      |
| **Analytique en flux** : consommateur KafkaJS, fenêtres de temps, agrégats Redis, SSE                                                          | P-4 : la vente visible en moins de 5 s ; D-2 : rattrapage après un arrêt                                                    | 019           |
| **TypeScript partout** (React, NestJS, Drizzle), architecture hexagonale par module                                                            | Deux personnes doivent pouvoir expliquer tout le code (contrainte de la soutenance) ; Drizzle garde la main sur le SQL de C-1 | 020           |
| **Fonctions de fitness en CI** : règles de dépendances, compatibilité des contrats, seuil de performance avec contrôle de survente             | M-3 : les décisions d'architecture ne divergent pas du code                                                                 | 021           |
| **Docker Compose** lancé en une commande ; Kubernetes en cible documentée                                                                      | M-2 : le comité relance tout lui-même et injecte ses pannes                                                                 | 022           |

## 4.3 Compromis assumés

- **Cohérence avant disponibilité pour la décision de vente** (PACELC, vu en cours). Si
  PostgreSQL ne peut pas confirmer un blocage, la place n'est pas vendue. En échange, tout ce qui
  est affiché (disponibilités, recherche, analytique) tolère quelques secondes de retard.
- **Une seule base PostgreSQL** pour tout le Cœur : c'est le point qui tient C-1, et aussi le
  principal point de défaillance (dette D-003). Sa panne arrête la vente par construction ; on ne la
  maquille pas en disponibilité.
- **Livraison au moins une fois** des événements : simple et sans perte, au prix de consommateurs
  idempotents (ADR 007).
- **Un monolithe modulaire plutôt que des microservices** : moins de pannes partielles à gérer,
  mais une instance du Cœur porte trois modules. D-8 montre qu'on peut la remplacer à chaud.
- **Peu de technologies, toutes justifiées** : chaque brique ajoutée l'a été par un scénario (table
  ci-dessus). Les briques écartées sont dans la section « Alternatives écartées » de chaque ADR.

## 4.4 Organisation de l'équipe

Deux pistes qui ne communiquent que par les contrats de `packages/contrats` (OpenAPI, AsyncAPI,
jeton d'admission) : **P1** porte le Cœur (cohérence, domaine, documentation), **P2** l'entrée, la
plateforme et l'exploitation. Le découpage du travail suit le découpage du système (loi de Conway,
vue en cours) : chaque piste possède des unités déployables entières.
