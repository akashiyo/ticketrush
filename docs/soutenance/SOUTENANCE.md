# Soutenance TicketRush — texte et déroulé

> **Format imposé (sujet, § Soutenance) :** devant un comité d'architecture, on défend d'abord **les ADR et les scénarios de qualité**, puis on fait la **démonstration d'une mise en vente sous charge**, pendant laquelle le comité injecte une panne (service arrêté, prestataire de paiement indisponible). Ensuite, le comité donne une **exigence nouvelle** : nous avons **20 minutes pour rédiger l'ADR** et présenter son impact.
> **Règle :** chaque membre doit pouvoir défendre **toutes** les décisions et expliquer **tout** le code. Ce document doit donc être connu par les deux membres du binôme, P1 comme P2.
> **Comment le lire :**
> - le texte en citation (« … ») est **à dire** ;
> - ce qui est entre **[crochets]** est **à faire** ou **à compléter** (chiffre à mesurer, document à montrer) ;
> - la démo est détaillée dans [`DEMO.md`](DEMO.md).
> **Durée :** le sujet n'en fixe aucune. Les temps indiqués (≈ 20 min avant la démo) sont des repères.

---

## Sommaire

1. [Introduction](#1-introduction-1-min)
2. [Le problème et les exigences de qualité](#2-le-problème-et-les-exigences-de-qualité-2-min)
3. [Vue d'ensemble de l'architecture](#3-vue-densemble-de-larchitecture-2-min)
4. [Les ADR, chacun relié à un scénario d'utilisation](#4-les-adr-chacun-relié-à-un-scénario-dutilisation-12-min)
5. [Compromis, risques et dette](#5-compromis-risques-et-dette-2-min)
6. [Transition vers la démo](#6-transition-vers-la-démo-30-s)
7. [Exercice « nouvelle exigence → ADR en 20 min »](#7-exercice--nouvelle-exigence--adr-en-20-min-)
8. [Questions probables du comité](#8-questions-probables-du-comité)
9. [Checklist avant la soutenance](#9-checklist-avant-la-soutenance)

---

## 1. Introduction (≈ 1 min)

> « Bonjour. Nous sommes [P1 — prénom] et [P2 — Bastien], et nous allons défendre l'architecture de **TicketRush**, une billetterie pour concerts et événements sportifs. »

> « Le sujet tient en quatre exigences : au moment d'une mise en vente très attendue, la plateforme doit **absorber le pic**, rester **équitable** entre les acheteurs, **résister aux pannes**, et surtout **ne jamais vendre deux fois la même place**. »

> « Nous sommes un binôme, mais nous avons pris la charge d'un trinôme : la partie commune et **quatre modules**, à savoir **Catalogue et recherche**, **Organisateurs multi-tenants**, **File d'attente virtuelle** et **Analytique temps réel et fiabilité**, ce dernier étant de niveau 3. La réservation et le paiement existent au niveau du squelette : on peut réserver une place, la payer auprès d'un prestataire simulé et recevoir son billet. »

> « Nous nous sommes répartis le travail en deux pistes. P1 porte **le Cœur** : le domaine, la cohérence, la documentation. P2 porte **tout ce qui entoure le Cœur** : l'entrée dans la vente, la plateforme et l'exploitation. Nous avons tout écrit en TypeScript, précisément pour que chacun puisse lire et défendre tout le code. »

---

## 2. Le problème et les exigences de qualité (≈ 2 min)

> « Nous sommes partis de la qualité, pas de la technique. Nous avons écrit **30 scénarios de qualité** au format en six parties (source, stimulus, artefact, environnement, réponse, mesure) et nous les avons classés dans un **arbre d'utilité**. »

[Montrer : `docs/arc42/10-exigences-qualite.md`, § 10.1, l'arbre d'utilité]

> « Quatre scénarios sont à la fois **très importants pour le métier et difficiles techniquement**. Ce sont eux qui ont piloté l'architecture : »

| Scénario | En une phrase | Mesure |
|---|---|---|
| **C-1** Zéro survente | 50 000 acheteurs virtuels se disputent 5 000 places | **0** place vendue deux fois, **≤ 5 000** billets |
| **P-1** Entrée dans la file | 50 000 arrivées dans la première minute | position reçue en **< 2 s au p99**, 0 erreur 5xx |
| **D-1** Prestataire de paiement en panne | Il tombe en pleine vente | **0** billet sans paiement accepté, places libérées en **≤ 10 min**, la file continue |
| **D-6** Redis redémarré | Redis porte la file d'attente | **≤ 1 s** d'entrées perdues, admissions reprises en **≤ 30 s** |

> « Chaque ADR que nous allons présenter cite les scénarios qui le justifient. C'est la règle du sujet : **aucun choix sans scénario de qualité**. »

---

## 3. Vue d'ensemble de l'architecture (≈ 2 min)

[Montrer : le diagramme de conteneurs C4, écrit en code dans `docs/architecture/workspace.dsl` (Structurizr), ou la vue en blocs `docs/arc42/05-vues-blocs.md`]

```
Acheteur / Organisateur (navigateur)
        │ HTTPS
        ▼
   Traefik (point d'entrée : routage, limitation de débit, routes de secours 503)
   ├── /            → Nginx : application web React + Vite
   ├── /api/file/…  → File d'attente (NestJS) ─── Redis (sorted set, jetons, anti-rejeu)
   ├── /api/…       → Cœur (NestJS, monolithe modulaire : Catalogue · Réservation · Organisateurs)
   │                    ├── PostgreSQL (source de vérité, un schéma par module, RLS)
   │                    ├── Meilisearch (recherche, modèle de lecture CQRS)
   │                    ├── Redis (cache des fiches d'événement)
   │                    ├── Outbox ──► Redpanda (Kafka) ──► Analytique (NestJS) ─► SSE vers l'organisateur
   │                    └── appel synchrone protégé ──► Faux prestataire de paiement (instable)
   └── /auth/…      → Keycloak (OIDC, hors du chemin critique au pic)
OpenTelemetry Collector → Prometheus · Tempo · Loki · Grafana (tableau de bord de la vente, SLO)
```

> « **Quatre unités déployables** : le Cœur, la File d'attente, l'Analytique et le faux prestataire de paiement. Autour, l'infrastructure : Traefik, Keycloak, PostgreSQL, Redis, Redpanda, Meilisearch et la pile d'observabilité. **Tout démarre en une commande**, `docker compose up`. »

### 3.1 Pourquoi ces technologies (en une phrase chacune)

À garder en tête pour en parler simplement, ou pour répondre au comité. Chaque choix vient d'un ADR.

| Technologie | Pourquoi on l'a choisie | Avantage principal | Écartée à sa place | ADR |
|---|---|---|---|---|
| **TypeScript** (partout) | Un seul langage du navigateur aux services et aux tests | Chacun peut lire et défendre **tout** le code ; types partagés entre front et back | Java/Spring, Go (deux langages à maîtriser) | 020 |
| **NestJS** | Il impose des modules et l'injection de dépendances | L'architecture hexagonale s'y écrit directement ; Kafka et tâches planifiées intégrés | Express seul (aucune structure) | 020 |
| **React + Vite** | Une application statique, rapide à construire | Servie par Nginx et mise en cache facilement au pic | — | 020 |
| **PostgreSQL** | Transactions fiables et contraintes `UNIQUE` | Garantit le **zéro survente** par la base elle-même, et isole les organisateurs (RLS) | MongoDB (pas de contrainte d'unicité aussi directe) | 003, 004 |
| **Drizzle** | Un ORM léger qui laisse écrire le SQL | L'`UPDATE` atomique de l'ADR 003 s'écrit tel quel | Prisma (trop abstrait pour ce SQL) | 020 |
| **Redis** | Base en mémoire, avec des structures toutes faites | Le **sorted set** donne la position dans la file en une opération, très vite | Table PostgreSQL (chargerait la base du stock), RabbitMQ (pas de position) | 008 |
| **Redpanda** | Compatible Kafka, mais en un seul binaire léger | Mêmes garanties que Kafka, sans Java, démarrage rapide, registre de schémas intégré | Apache Kafka (lourd), RabbitMQ (pas de rejeu) | 006 |
| **Keycloak** | Fournisseur d'identité standard (OIDC + PKCE), auto-hébergé | Sécurité éprouvée sans rien coder ; jetons vérifiés en local, donc **hors du pic** | Authentification maison (risqué), Auth0 (service externe) | 010 |
| **Traefik** | Point d'entrée qui découvre les services tout seul | Routage, limitation de débit, traces ; routes de secours en 503 | Nginx seul (configuration figée), Kong (plus lourd) | 013 |
| **Meilisearch** | Moteur de recherche léger et rapide | Recherche tolérante aux fautes, **sans charger la base** de la vente | Recherche PostgreSQL (même instance que la vente), Elasticsearch (1 à 2 Go de RAM) | 014 |
| **ALTCHA** | Preuve de travail auto-hébergée contre les robots | Invisible pour l'humain, coûteuse pour un robot, sans service tiers | reCAPTCHA (tiers, données personnelles) | 012 |
| **OpenTelemetry + Grafana** | Standard ouvert pour traces, métriques et journaux | Les services ne dépendent d'aucun outil : on peut en changer sans toucher au code | Datadog (payant), ELK (lourd) | 017 |
| **Docker Compose** | Toute la plateforme décrite dans un fichier | **Une seule commande** pour tout lancer, avec contrôles de santé et limites | Kubernetes d'emblée (trop lourd pour le projet) | 022 |
| **k6** | Tests de charge écrits en JavaScript | Même langage que le reste, et des **seuils** qui font échouer la CI | — | 021 |

---

## 4. Les ADR, chacun relié à un scénario d'utilisation (≈ 12 min)

> Nous avons **24 ADR** (le sujet en demande au moins 12), dans `docs/adr/`. Les présenter tous à l'oral prendrait trop de temps. On présente donc les **5 thèmes imposés par le sujet** (style, découpage, communication, cohérence du stock, sécurité), puis les décisions de nos modules. Chaque ADR est relié à **un scénario d'utilisation du site** et au **scénario de qualité** qui le mesure.
> Le tableau complet est en [annexe A](#annexe-a--les-24-adr-et-leurs-scénarios). Si le comité demande un ADR qui n'est pas présenté ici, on ouvre le fichier et on le présente au même format.

**Format de chaque ADR à l'oral (≈ 1 min chacun) :**
1. **Ce qu'un utilisateur fait sur le site** (scénario d'utilisation) ;
2. **la décision** ;
3. **l'alternative écartée, et pourquoi** ;
4. **le scénario de qualité et sa mesure** ;
5. **le prix à payer** (conséquence négative).

---

### 4.1 Thème imposé « style » — ADR 001 : monolithe modulaire + services séparés seulement si un scénario l'exige

- **Scénario d'utilisation :** à 20 h, la vente des Électrons Libres ouvre. 50 000 personnes arrivent dans la salle d'attente, pendant qu'un organisateur suit ses ventes en direct.
- **Décision :** un **Cœur** en monolithe modulaire (Catalogue, Réservation, Organisateurs), et un service séparé **uniquement quand un scénario l'exige** : la File (P-1, elle doit monter en charge seule), l'Analytique (D-2, sa panne ne doit pas toucher la vente) et le faux paiement (D-1, c'est un système externe qu'on doit pouvoir couper).
- **Alternative écartée :** six microservices. Le coût du distribué est trop élevé pour deux personnes, avec le risque d'un « monolithe distribué ». Le monolithe unique a aussi été écarté : la file et l'analytique ne pourraient ni monter en charge ni tomber séparément.
- **Scénarios de qualité :** P-1, D-2, M-1, et **M-3** : un import interdit entre deux modules du Cœur fait échouer la CI dans **100 %** des cas (dependency-cruiser).
- **Prix à payer :** le Cœur reste une seule unité. Un module qui devient trop gros devra être extrait plus tard, ce qui est la démarche « monolith first ».

> « Nous avons séparé un service seulement quand un scénario de qualité le demandait. Le Cœur reste un seul bloc, parce que Catalogue, Réservation et Organisateurs partagent des transactions. »

### 4.2 Thème imposé « découpage » — ADR 002 : contextes délimités et 4 unités déployables

- **Scénario d'utilisation :** un organisateur publie un concert (Organisateurs), l'acheteur le trouve par la recherche (Catalogue), entre dans la file (File d'attente), réserve et paie (Réservation, Paiement).
- **Décision :** les contextes sont issus de l'Event Storming. **Sous-domaines cœur** : File d'attente et Réservation. **Support** : Catalogue, Organisateurs, Analytique. **Générique** : Paiement et Identité, qu'on achète au lieu de les construire.
- **Alternatives écartées :** un découpage technique en couches, qui ne suit pas le domaine ; un service par contexte, qui obligerait à des transactions distribuées entre Catalogue et Réservation.
- **Scénarios de qualité :** P-1, D-1, D-2.
- **Prix à payer :** le découpage a été posé avant l'Event Storming ; le mur final (`docs/domaine/event-storming.md`) l'a confirmé sans code à déplacer (D-012 remboursée). Le Cœur reste une seule unité pour trois contextes.

[Montrer : `docs/domaine/carte-de-contexte.md`]

### 4.3 Thème imposé « cohérence du stock » — ADR 003 : zéro survente garanti par PostgreSQL

- **Scénario d'utilisation :** deux acheteurs cliquent **à la même milliseconde** sur la place F-12.
- **Décision :** **PostgreSQL est la seule source de vérité du stock**, avec **deux protections indépendantes** :
  1. le blocage se fait par **un seul `UPDATE` conditionnel atomique** : `UPDATE … SET statut = 'bloque' … WHERE statut = 'libre' (ou blocage expiré) RETURNING`. Si aucune ligne n'est renvoyée, la place est déjà prise, et l'API répond **409** immédiatement ;
  2. une **contrainte d'unicité (événement, place)** sur les billets : même en cas de bug applicatif, la base refuse un deuxième billet.
  Un blocage expire **au bout de 10 minutes**, et la place redevient libre.
- **Alternatives écartées :**
  - un compteur Redis `DECR` : on aurait deux sources de vérité ;
  - `SELECT … FOR UPDATE` : verrous plus longs et débit plus faible ;
  - un verrou optimiste par version : des rejeux en masse au moment du pic.
- **Scénario de qualité : C-1.** **0** couple (événement, place) avec plus d'un billet, **≤ 5 000** billets. C'est vérifié par SQL **à la fin du test de charge** (`tests/charge/controle-survente.sql`), et **en continu** dans Grafana : le panneau « Invariant : zéro survente » doit toujours rester à 0.
- **Prix à payer :** une seule place par réservation (D-017), et toute la vente dépend d'une seule instance PostgreSQL (D-003, risque assumé).

> « Le zéro survente ne dépend pas de notre code applicatif, mais de deux garanties de la base. Et nous ne nous contentons pas de l'affirmer : nous le **prouvons** par une requête SQL après chaque test de charge, y compris celui de la CI. »

### 4.4 Thème imposé « communication » — ADR 005 (+ ADR 006 et 007) : synchrone seulement quand l'utilisateur attend

- **Scénario d'utilisation :** l'acheteur paie sa place. Au même moment, l'organisateur voit la vente apparaître dans son tableau de bord en direct.
- **Décision :**
  - **REST + OpenAPI** seulement quand l'utilisateur attend la réponse (position, réservation, paiement) ;
  - **des événements asynchrones** pour tout le reste (`BilletEmis`, `PlaceBloquee`, `EvenementPublie`…), sur **Redpanda** (ADR 006) ;
  - l'appel au prestataire de paiement, **seul appel synchrone entre deux unités**, est protégé par un **délai de 2 s**, des **nouvelles tentatives** avec un délai croissant et une part d'aléatoire, une **clé d'idempotence**, et un **disjoncteur**. Le disjoncteur s'ouvre au-delà de **50 % d'échecs**, refuse tout appel pendant **30 s**, puis laisse passer un seul appel d'essai ;
  - les événements sont publiés de façon fiable grâce au **pattern Outbox** (ADR 007) : ils sont écrits dans la même transaction que la vente, puis relayés vers Redpanda. Les consommateurs sont idempotents.
- **Alternatives écartées :** tout en synchrone (l'analytique bloquerait la vente) ; gRPC (peu utile depuis un navigateur) ; une double écriture dans la base puis le broker (on perd l'événement si le service plante entre les deux).
- **Scénarios de qualité :** **D-1** (le paiement tombe : 0 billet sans paiement), **D-2** (l'Analytique est coupée : 0 erreur d'achat, rattrapage en **< 5 min**), **M-1** (un nouveau consommateur ne demande **aucune** modification du producteur).
- **Prix à payer :** l'analytique est cohérente « à terme », avec quelques secondes de retard. La table Outbox n'est jamais purgée (dette D-020).

### 4.5 Thème imposé « sécurité » — ADR 010, 011 et 012 : identité, jetons d'accès, robots

- **Scénario d'utilisation :** l'acheteur se connecte une heure avant l'ouverture. À 20 h, il entre dans la file, est admis, puis réserve. Pendant ce temps, un robot tente d'entrer 10 000 fois, et un petit malin réutilise le jeton d'un ami.
- **Décisions :**
  - **ADR 010, l'identité.** Keycloak, avec OIDC et le flux code d'autorisation + PKCE. L'acheteur **se connecte avant l'ouverture**. Au pic, les services **ne contactent plus Keycloak** : ils vérifient la signature des jetons localement, avec les clés publiques (JWKS) gardées en cache. **Keycloak sort donc du chemin critique.**
  - **ADR 011, les jetons d'accès à la vente.** À l'admission, la File émet un **JWT signé en ES256** (asymétrique), valable **10 minutes**, avec un `jti` unique. La File signe avec sa clé privée, et le Cœur vérifie avec la clé publique, **en local et sans appel réseau** : il ne peut pas fabriquer de jetons, c'est le principe du moindre privilège.
  - **ADR 012, l'anti-robots.** Quatre couches indépendantes : la **limitation de débit Traefik** par adresse IP, une **preuve de travail ALTCHA** (auto-hébergée, invisible pour l'humain), le **compte obligatoire**, et **une seule position par compte** (`ZADD NX`).
- **Alternatives écartées :** l'authentification maison (sous-domaine générique, risque de sécurité) ; Auth0 (dépendance externe) ; reCAPTCHA (service tiers, données personnelles) ; des sessions serveur (état partagé, qui ne monte pas en charge).
- **Scénarios de qualité :** **S-1** (100 % des clients sans preuve de travail refusés), **S-2** (100 % des jetons falsifiés, expirés ou rejoués refusés, signature vérifiée en **< 5 ms**), **S-5** (0 compte avec deux positions), **S-6** (100 % des requêtes sans jeton refusées en 401), **D-4** (Keycloak arrêté 5 minutes : 0 erreur pour les acheteurs déjà connectés).
- **Prix à payer :** l'anti-rejeu du `jti` dépend de Redis : si Redis est coupé, le blocage répond 503 (échec sûr). Les clés de Keycloak sont gardées en cache 10 minutes (D-029).

> « La sécurité ne coûte presque rien au moment du pic : la vérification d'un jeton, c'est une signature contrôlée en local, en moins d'une milliseconde. »

### 4.6 Module File d'attente — ADR 008 et 009 : équité et tenue du pic

- **Scénario d'utilisation :** Léa arrive deux heures avant l'ouverture, Hugo cinq minutes avant. À l'ouverture, aucun des deux n'est avantagé. Ensuite, chacun voit sa position et son temps d'attente baisser.
- **Décisions :**
  - **ADR 008.** Une file par vente dans un **sorted set Redis**. Les acheteurs arrivés **avant** l'ouverture reçoivent une position **tirée au hasard**, et ceux arrivés **après** passent dans l'ordre d'arrivée. Un **worker d'admission** fait entrer les acheteurs à un **débit fixé**, pour protéger la base qui garde le stock.
  - **ADR 009.** Le navigateur **interroge** sa position au rythme que **décide le serveur** : toutes les 20 à 30 s quand on est loin, toutes les 2 à 5 s quand on approche. On n'utilise pas de WebSocket : 50 000 connexions ouvertes en permanence seraient difficiles à tenir et à tester.
- **Alternatives écartées :** une table PostgreSQL, qui chargerait la base qui protège le stock ; RabbitMQ, où l'on ne peut pas consulter sa position ; un service comme Queue-it, externe et payant.
- **Scénarios de qualité :** **P-1** (position en **< 2 s au p99**), **P-5** (suivi de la position pour 50 000 acheteurs, ≤ 3 500 requêtes par seconde), **P-6** (débit d'admission à ± 10 % du réglage), **E-1** (100 % des admissions dans l'ordre), **C-2** (0 acheteur perdu ni admis deux fois).
- **Prix à payer :** **Redis est un point unique** pour la file (D-001). C'est le scénario **D-6**, couvert par la persistance AOF. Le worker d'admission est unique, protégé par un verrou (D-002).

### 4.7 Point d'entrée — ADR 013 : Traefik

- **Scénario d'utilisation :** toutes les requêtes du site, de la page d'accueil au paiement, passent par une seule adresse : http://localhost:8000.
- **Décision :** **Traefik** fait le routage par chemin, la limitation de débit et la propagation des traces. Il découvre les services grâce aux étiquettes Docker. Il porte aussi des **routes de secours** : quand un service est arrêté, ses routes répondent **503** au lieu d'un 404 trompeur.
- **Alternatives écartées :** Nginx seul (configuration statique) ; Kong (plus lourd, base de données dédiée) ; Envoy (configuration trop complexe).
- **Scénarios de qualité :** P-1, S-1, **D-3** (99,9 % du parcours d'achat sans 5xx).
- **Prix à payer :** la limitation de débit est comptée par instance de Traefik (D-006), et les routes de secours sont écrites deux fois (D-030).

### 4.8 Module Catalogue — ADR 014 et 015 : CQRS avec Meilisearch, et cache

- **Scénario d'utilisation :** pendant le pic de la vente, des milliers de visiteurs cherchent « jazz Nantes » sur la page d'accueil.
- **Décisions :**
  - **ADR 014.** La recherche publique lit **uniquement Meilisearch**, alimenté par une **projection** des événements (`EvenementPublie`, `TarifModifie`…). L'écriture et le back-office restent sur PostgreSQL. Chaque document porte un numéro de version, ce qui gère le désordre et les doublons.
  - **ADR 015.** Trois niveaux de cache :
    - le cache HTTP des fichiers de l'application (1 an, noms à empreinte) ;
    - un **cache-aside Redis** pour les fiches d'événement, invalidé par les événements, avec protection contre l'avalanche (un seul rechargement à la fois) ;
    - les disponibilités affichées comme indicatives.
  - **Ce qui n'est jamais mis en cache :** le statut d'une place, les réservations et les billets.
- **Alternatives écartées :** la recherche plein texte de PostgreSQL, qui ferait concurrence à la réservation au pic ; Elasticsearch, sur-dimensionné (1 à 2 Go de RAM).
- **Scénario de qualité : P-3.** La recherche répond en **< 300 ms au p99**, et le p99 de la réservation est dégradé de **moins de 10 %**.
- **Prix à payer :** la recherche est cohérente à terme, avec quelques secondes de retard après une publication.

### 4.9 Module Organisateurs — ADR 016, 023 et 024 : isolation multi-tenant

- **Scénario d'utilisation :** Alpha Productions et Beta Live gèrent chacune leurs concerts dans l'espace organisateur (`/organisateur`). Un gestionnaire d'Alpha **ne doit jamais** voir les ventes de Beta, même en bricolant une URL.
- **Décisions :**
  - **ADR 016.** L'isolation est garantie par **PostgreSQL lui-même**, grâce à la **Row-Level Security**. L'organisation vient **du jeton vérifié, jamais d'un paramètre**. Il y a des rôles (admin, gestionnaire, lecteur) et un **journal d'audit** de chaque modification.
  - **ADR 023.** Le module Organisateurs **écrit** les événements, et le Catalogue ne fait que **lire** sa projection.
  - **ADR 024.** Un organisateur peut s'inscrire en libre-service, en deux étapes : son compte Keycloak, puis son organisation. Le Cœur fixe le rôle par l'API d'administration de Keycloak, avec un compte de service aux droits réduits.
- **Alternatives écartées :** une base par organisateur (coût d'exploitation) ; un schéma par organisateur (migrations multipliées) ; **un filtre applicatif seul, où un seul bug suffit pour une fuite**.
- **Scénarios de qualité :** **S-3** (l'organisateur A qui interroge B obtient **0 ligne**, **testé en CI**), **S-4** (100 % des modifications auditées), **S-7** (0 accès à une organisation existante par l'inscription).
- **Prix à payer :** l'inscription n'a pas de vérification (D-036), et le compte de service peut modifier les utilisateurs (D-035).

### 4.10 Module Analytique et fiabilité — ADR 017, 018 et 019 : voir, mesurer, alerter

- **Scénario d'utilisation :** pendant la vente, l'organisateur voit ses billets vendus seconde par seconde (`/organisateur/direct`). L'équipe, elle, voit dans Grafana si les SLO tiennent. Quand une panne arrive, une alerte se déclenche en moins de 2 minutes.
- **Décisions :**
  - **ADR 017, l'observabilité.** OpenTelemetry dans chaque service (traces, métriques, journaux JSON avec l'identifiant de trace), puis un Collector, puis Prometheus, Tempo, Loki et Grafana.
  - **ADR 018, les SLO.** **Cinq SLO mesurés au point d'entrée** (Traefik), avec des budgets d'erreur et des **alertes sur la vitesse de consommation du budget** (6 pour l'avertissement, 14 pour le critique). **Le zéro survente n'est pas un SLO, c'est un invariant** : il n'a pas de budget, et une seule survente déclenche une alerte critique.
  - **ADR 019, l'analytique en flux.** Un consommateur KafkaJS calcule des agrégats par fenêtres de 1 s et de 1 min dans Redis, de façon **idempotente** (un script Lua atomique). La position de lecture n'est validée qu'après l'écriture. Les données sont poussées en **SSE** vers le tableau de bord.
- **Alternatives écartées :** Datadog (payant, dépendance au fournisseur) ; ELK (lourd, pas de traces natives) ; Flink ou Kafka Streams (Java, hors des compétences de l'équipe) ; des alertes sur des seuils bruts (bruyantes).
- **Scénarios de qualité :** **P-4** (95 % des ventes visibles en **< 5 s**), **O-1** (la trace d'une réservation lente est retrouvée en **< 1 min**), **O-2** (alerte critique **≤ 2 min** après le début d'une panne), **D-2**.
- **Preuve déjà obtenue :** le post-mortem `docs/postmortems/2026-12-13-file-arretee.md`. La File a été arrêtée 2 minutes sous trafic : l'alerte critique s'est déclenchée **en 90 s**, et **aucune position n'a été perdue**.
- **Prix à payer :** la trace est interrompue au niveau de l'Outbox (D-031), et l'image d'observabilité tout-en-un n'est pas faite pour la production (D-008).

### 4.11 Gouvernance et déploiement — ADR 020, 021 et 022

- **Scénario d'utilisation :** un développeur importe par erreur un fichier interne du module Réservation depuis le module Catalogue, ou renomme un champ d'un événement, puis pousse son code.
- **Décisions :**
  - **ADR 020.** **TypeScript partout** (React + Vite, NestJS, Drizzle pour garder la main sur le SQL de l'ADR 003), avec une architecture hexagonale.
  - **ADR 021.** La CI GitHub Actions et **trois fonctions de fitness** :
    1. les **règles de dépendances** (dependency-cruiser) ;
    2. la **compatibilité des contrats** (oasdiff + comparateur AsyncAPI) ;
    3. le **seuil de performance** (seuils k6 sur 2 000 acheteurs, puis le contrôle SQL de survente).
  - **ADR 022.** **Docker Compose**, lancé en une commande, avec contrôles de santé et limites de ressources.
- **Alternatives écartées :** Java/Spring (deux langages à maîtriser pour défendre tout le code) ; Prisma (le SQL atomique serait trop abstrait) ; une revue manuelle seule ; Kubernetes d'emblée.
- **Scénarios de qualité :** **M-2** (plateforme complète **en une commande, en < 5 min**), **M-3** (CI rouge à **100 %** sur un import interdit), M-1.
- **Prix à payer :** le test de charge de la CI est réduit à 2 000 acheteurs (D-007), et tout tourne sur une seule machine (D-009).

[Montrer : un run vert de la CI sur GitHub, onglet Actions]

---

## 5. Compromis, risques et dette (≈ 2 min)

> « Un comité d'architecture juge aussi ce qu'on **assume**. Voici nos principaux compromis, tous inscrits dans le registre de dette (`docs/dette-technique.md`) et dans la préparation ATAM (`docs/qualite/atam-preparation.md`). »

| Risque ou compromis | Pourquoi on l'assume | Ce qui le limite |
|---|---|---|
| **PostgreSQL en instance unique** (D-003) : s'il tombe, la réservation s'arrête | La cohérence passe avant la disponibilité : mieux vaut ne pas vendre que vendre deux fois | Compromis CAP explicite, réplique prévue en évolution |
| **Redis en instance unique** (D-001) : il porte la file | Simplicité dans le Compose | Persistance AOF, scénario D-6 (≤ 1 s d'entrées perdues) |
| **Worker d'admission unique** (D-002) | Un verrou garantit l'ordre | Reprise par une autre instance en ≤ 10 s (D-5) |
| **Anti-rejeu `jti` dans Redis** (D-019, remboursée le 09/12) | Un jeton ne sert qu'une fois, vérifié par un seul appel Redis | Si Redis est coupé, le blocage échoue de façon sûre (503) |
| **Le test de charge utilise une identité de test** (D-023) | Créer 50 000 comptes Keycloak ne mesure rien d'utile, et Keycloak est hors du pic | [Test avec quelques centaines de vrais comptes avant la soutenance] |
| **Une seule machine** (D-009) | Périmètre du projet | Kubernetes multi-zones en bonus |

---

## 6. Transition vers la démo (≈ 30 s)

> « Nous allons maintenant vous montrer tout cela en conditions réelles : une mise en vente de **5 000 places** face à **[50 000] acheteurs virtuels**. Pendant le test, vous pouvez **arrêter le service de votre choix**, ou **couper le prestataire de paiement**. À la fin, nous prouverons par une requête SQL qu'**aucune place n'a été vendue deux fois**. »

→ Déroulé complet, commandes et texte : **[`DEMO.md`](DEMO.md)**.

---

## 7. Exercice « nouvelle exigence → ADR en 20 min »

### 7.1 Méthode (minutée, à deux)

| Temps | P1 | P2 |
|---|---|---|
| 0 – 3 min | Reformuler l'exigence ensemble, puis **écrire le scénario de qualité en 6 parties, avec une mesure chiffrée** | idem |
| 3 – 8 min | Lister **2 ou 3 options** : impact sur le Cœur et la cohérence | Impact sur l'entrée, l'infrastructure et l'exploitation |
| 8 – 14 min | Rédiger l'ADR dans `docs/adr/gabarit.md` : contexte, décision, alternatives | Conséquences + / −, scénarios touchés |
| 14 – 18 min | **Impact sur l'architecture :** quels conteneurs C4 changent, quels ADR sont **modifiés ou remplacés** (un ADR accepté ne se modifie pas : on en écrit un nouveau qui le remplace) | Nouvelles dettes, nouveaux SLO ou alertes, ce que la CI devra vérifier |
| 18 – 20 min | Préparer l'oral : la décision en 1 phrase, le compromis en 1 phrase, l'impact en 1 phrase | idem |

**Gabarit :** `docs/adr/gabarit.md`. Le numéro suivant est **ADR 025**. Ne pas oublier `docs/adr/liste-adr.md`.

### 7.2 Exigences probables, avec une réponse déjà réfléchie

| Exigence possible | Piste de décision | Impact |
|---|---|---|
| **« Un acheteur peut prendre jusqu'à 4 places »** (lève D-017) | Bloquer N places dans **une seule transaction** : soit toutes, soit aucune (`UPDATE … WHERE siege_id = ANY(…) AND statut = 'libre'`, avec vérification que le nombre de lignes = N) ; limite par compte et par vente portée dans le jeton d'accès | ADR 003 complété (nouvel ADR), C-1 inchangé, P-2 à remesurer |
| **« Remboursement automatique si la place est perdue »** (D-018) | Saga avec compensation : `PaiementAccepte` + place perdue → commande `Rembourser`, idempotente, via l'Outbox | Nouveau flux d'événements, ADR 005/007 réutilisés, nouveau scénario D-x |
| **« Revente encadrée entre particuliers »** (module N3 non retenu) | Contexte « Revente » séparé, billets en event sourcing, prix plafonné, QR code signé | Nouveau contexte dans la carte, nouveau topic Redpanda, ADR 002 remplacé |
| **« Haute disponibilité de Redis »** (D-001, D-6) | Redis Sentinel ou cluster ; la file reste un sorted set par vente (une clé = un slot) | ADR 008 remplacé, D-6 remesuré, dette D-001 remboursée |
| **« Multi-région active-passive »** (bonus) | Réplication PostgreSQL asynchrone vers une région passive ; une vente n'est ouverte que dans une région à la fois (cohérence) ; RTO et RPO chiffrés | ADR 004 et 022 remplacés, nouveaux scénarios RTO et RPO |
| **« Notifier l'acheteur par e-mail quand son billet est émis »** | Nouveau consommateur de `BilletEmis` : **aucune modification du producteur** (M-1), envoi asynchrone, et la vente ne dépend pas de l'e-mail | Nouveau service ou module, ADR 005 inchangé |

---

## 8. Questions probables du comité

| Question | Réponse courte | Où le montrer |
|---|---|---|
| Comment garantissez-vous le zéro survente si deux instances du Cœur tournent ? | La garantie est dans PostgreSQL (`UPDATE` atomique + contrainte d'unicité), pas dans l'instance : le nombre d'instances ne change rien | ADR 003, `controle-survente.sql` |
| Pourquoi pas un compteur Redis, plus rapide ? | Il y aurait deux sources de vérité, et une perte de Redis donnerait une survente | ADR 003 |
| Que se passe-t-il si le paiement tombe ? | Le disjoncteur s'ouvre, le Cœur répond « paiement indisponible » en < 100 ms, la file continue, les places non payées se libèrent en ≤ 10 min, et aucun billet n'est émis sans paiement | ADR 005, D-1, démo |
| Et si le paiement a réussi mais que la réponse s'est perdue ? | La nouvelle tentative utilise **la même `Idempotency-Key`** : le prestataire renvoie le même paiement, sans double débit | README du faux paiement |
| Pourquoi du polling et pas des WebSockets pour la file ? | 50 000 connexions ouvertes en permanence, contre un `ZRANK` toutes les 15 s environ (≈ 3 300 req/s) dont le serveur règle le rythme | ADR 009 |
| Un robot peut-il passer devant tout le monde ? | Avant l'ouverture, la position est tirée au hasard ; il faut une preuve de travail, un compte, et on n'a qu'une position par compte | ADR 008, 012 |
| Si Keycloak tombe pendant la vente ? | Les acheteurs déjà connectés continuent, car les jetons sont vérifiés localement ; seules les nouvelles connexions échouent | ADR 010, D-4 |
| Pourquoi un monolithe pour le Cœur ? | Catalogue, Réservation et Organisateurs partagent des transactions, et les frontières sont vérifiées en CI | ADR 001, fitness 1 |
| Comment savez-vous que vos SLO sont tenus ? | Ils sont mesurés au point d'entrée (Traefik), parce qu'un service arrêté n'envoie plus de métriques | `docs/exploitation/slo.md`, Grafana |
| Pourquoi PostgreSQL unique, sans réplique ? | Pour une vente, on choisit la cohérence plutôt que la disponibilité. Le risque est assumé et documenté (D-003) | Dette, ATAM |
| Qu'est-ce qui empêche un organisateur de voir les données d'un autre ? | La RLS de PostgreSQL, avec l'organisation lue dans le jeton, et un test en CI | ADR 016, S-3 |

---

## 9. Checklist avant la soutenance

- [ ] **Faire le test complet de 50 000 acheteurs** et remplir un rapport dans `docs/rapports/`, à partir de `modele-rapport-charge.md`. Ce rapport n'existe pas encore (dette D-007). Les chiffres de la démo doivent en venir.
- [x] **ADR acceptés** : les 24 ADR sont « Accepté » depuis le 15/12/2026, après une relecture qui a aligné chaque texte sur le code livré (`docs/adr/liste-adr.md`).
- [ ] Faire le test avec de **vrais comptes Keycloak** (D-023), comme prévu par le registre de dette.
- [ ] **Répéter la démo** de [`DEMO.md`](DEMO.md), avec chaque panne, sur la machine de la soutenance.
- [ ] Vérifier que la **CI est verte** sur `main`.
- [ ] Remplir la partie « Conclusions de la revue » de `docs/qualite/atam-preparation.md`, si la revue ATAM du jalon 3 a eu lieu.
- [ ] Chacun relit **les ADR de l'autre** : P1 doit pouvoir défendre 006, 008 à 013, 017 à 019, 021 et 022 ; P2 doit pouvoir défendre 001 à 005, 007, 014 à 016, 020, 023 et 024.

---

## Annexe A — Les 24 ADR et leurs scénarios

| ADR | Décision | Scénario d'utilisation | Scénarios de qualité | Resp. |
|---|---|---|---|---|
| 001 | Monolithe modulaire + services séparés si un scénario l'exige | 50 000 acheteurs à l'ouverture, un organisateur qui suit ses ventes | P-1, D-2, M-1, M-3 | P1 |
| 002 | 4 unités déployables, contextes issus du domaine | Publier, chercher, attendre, réserver, payer | P-1, D-1, D-2 | P1 |
| 003 | `UPDATE` atomique + unicité (événement, place) | Deux clics sur la même place à la même milliseconde | **C-1** | P1 |
| 004 | PostgreSQL, un schéma par module | Toute réservation | C-1, S-3 | P1 |
| 005 | REST si l'utilisateur attend, sinon événements ; paiement protégé | Payer sa place | D-1, D-2, P-2 | P1 |
| 006 | Redpanda (Kafka) | Une vente qui apparaît dans le tableau de bord | D-2, M-1 | P2 |
| 007 | Outbox + relais par polling | Un billet émis qui n'est jamais « perdu » pour l'analytique | D-2, C-1 | P1 |
| 008 | File dans un sorted set Redis + worker d'admission | Arriver 2 h avant, sans être avantagé | P-1, P-6, E-1, C-2, D-6 | P2 |
| 009 | Polling au rythme décidé par le serveur | Voir sa position baisser | P-1, P-5 | P2 |
| 010 | Keycloak OIDC + PKCE, hors du chemin critique | Se connecter avant l'ouverture | S-6, D-4, P-1 | P2 |
| 011 | Jeton d'accès JWT ES256, 10 min, `jti` | Passer de la file à la réservation | S-2, P-2 | P2 |
| 012 | Débit Traefik + ALTCHA + compte + une position | Un robot qui tente 10 000 entrées | S-1, S-5, E-1 | P2 |
| 013 | Traefik comme point d'entrée, routes de secours | Toute requête sur localhost:8000 | P-1, S-1, D-3 | P2 |
| 014 | CQRS avec Meilisearch | Chercher « jazz Nantes » pendant le pic | P-3 | P1 |
| 015 | Cache HTTP + cache-aside Redis invalidé par événements | Ouvrir une fiche d'événement | P-3 | P1 |
| 016 | RLS PostgreSQL + rôles + audit | Alpha ne voit jamais Beta | S-3, S-4 | P1 |
| 017 | OpenTelemetry + Grafana | Retrouver une réservation lente | O-1 | P2 |
| 018 | 5 SLO, budgets d'erreur, alertes sur la vitesse de consommation | Être alerté d'une panne | P-1 à P-4, D-3, O-2 | P2 |
| 019 | Analytique en flux, idempotente, SSE | L'organisateur voit ses ventes en direct | P-4, D-2 | P2 |
| 020 | TypeScript partout, NestJS, Drizzle | Chacun lit tout le code | M-1 | P1 |
| 021 | CI + 3 fonctions de fitness | Un import interdit ou un contrat cassé | M-1, M-2, M-3 | P2 |
| 022 | Docker Compose en une commande | Un membre clone et lance tout | M-2 | P2 |
| 023 | Organisateurs écrit, Catalogue lit | Publier un concert | P-3, S-3 | P1 |
| 024 | Inscription des organisateurs en libre-service | Une nouvelle salle crée son compte | S-7 | P1 |
