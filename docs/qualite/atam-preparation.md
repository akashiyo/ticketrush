# Revue ATAM allégée — préparation (jalon 3)

> **Statut** : préparation par P1 le 09/12/2026, à compléter avec P2 puis avec l'enseignant.
> Méthode du cours : on présente les objectifs et l'architecture, on part de l'arbre d'utilité, on
> analyse les scénarios prioritaires un par un, et on en tire **risques, non-risques, points de
> sensibilité et compromis**. Les conclusions retenues seront reportées en
> [arc42 §11](../arc42/11-risques-dette.md) et au [registre de dette](../dette-technique.md).

## 1. Objectifs métier (5 minutes)

- Vendre quelques milliers de places à des centaines de milliers d'acheteurs connectés en même
  temps, **sans jamais vendre deux fois la même place**.
- Rester **équitable** (ni robots, ni doublons, ordre d'arrivée respecté) et **disponible** malgré
  la panne d'un composant ou du prestataire de paiement.
- Donner aux organisateurs un back-office **isolé** et un suivi des ventes.
- Contrainte d'équipe : un binôme qui doit pouvoir **expliquer tout le système**.

Détail : [arc42 §1 et §2](../arc42/01-introduction-objectifs.md).

## 2. Architecture (10 minutes)

Supports : vues C4 `Contexte`, `Conteneurs`, `Composants-Coeur`
([workspace.dsl](../architecture/workspace.dsl)), [stratégie de solution](../arc42/04-strategie-solution.md),
[scénarios d'exécution](../arc42/06-vues-execution.md).

En une phrase : une **file d'attente** séparée absorbe la foule et admet au débit que le **Cœur**
(monolithe modulaire) supporte ; le Cœur décide de chaque vente par **une écriture atomique dans
PostgreSQL** ; tout le reste (recherche, analytique, e-mails) est alimenté **en asynchrone** par une
Outbox.

## 3. Approches architecturales

| Approche                                     | ADR           | Scénarios servis       |
| -------------------------------------------- | ------------- | ---------------------- |
| Monolithe modulaire + services là où un scénario l'exige | 001, 002 | C-1, P-1, D-2      |
| Écriture conditionnelle + contrainte d'unicité | 003         | C-1                    |
| File d'attente Redis, admission à débit réglé, jeton signé | 008, 009, 011 | P-1, P-5, P-6, E-1, S-2 |
| Outbox + événements, consommateurs idempotents | 005, 006, 007 | D-2, M-1              |
| CQRS + cache-aside                           | 014, 015, 023 | P-3                    |
| Délai, tentatives, disjoncteur, expiration   | 003, 005      | D-1                    |
| RLS + audit en ajout seul                    | 016           | S-3, S-4               |
| Défense en profondeur anti-robots            | 012, 013      | S-1, S-5, S-6          |
| SLO et alertes par vitesse de consommation   | 017, 018      | D-3, O-1, O-2          |

## 4. Arbre d'utilité

Voir [arc42 §10.1](../arc42/10-exigences-qualite.md) : 29 scénarios, dont **4 en (H, H)** —
C-1, P-1, D-1, D-6 — analysés ci-dessous en priorité, puis deux (H, M) qui conditionnent les
premiers : P-2 et D-8.

## 5. Analyse des scénarios

### C-1 — Zéro survente (H, H)

| Élément          | Contenu                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Approche         | `UPDATE … WHERE statut = 'libre' … RETURNING` (ligne verrouillée, condition réévaluée) ; `UNIQUE (événement, place)` sur les billets ; billet et place vendue dans la même transaction ; contrôle continu (jauge à 0) |
| Non-risques      | Deux `UPDATE` concurrents ne peuvent pas réussir tous les deux (garantie de PostgreSQL, testée : 50 acheteurs → 1 gagnant) ; un bug applicatif bute sur la contrainte d'unicité ; le cache et les projections ne décident jamais |
| Risques          | **Contention** sur les places les plus demandées : les transactions s'attendent sur la même ligne (R-2) ; **une seule base** : sa panne arrête la vente (R-1) |
| Sensibilité      | Débit d'admission (combien d'acheteurs se disputent les lignes en même temps) ; taille du pool de connexions par instance du Cœur |
| Compromis        | Cohérence forte au prix de la disponibilité de la vente si PostgreSQL tombe (PACELC) ; écriture conditionnelle plutôt que `SELECT … FOR UPDATE` (pas de verrou tenu pendant un aller-retour applicatif) |
| À mesurer        | Test complet 50 000 / 5 000 : 0 doublon, ≤ 5 000 billets ; p99 du blocage dans les dernières places |

### P-1 — Entrée dans la file à l'ouverture (H, H)

| Élément          | Contenu                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Approche         | Service File séparé et sans état ; sorted set Redis (`ZADD NX`, `ZRANK` en O(log n)) ; Keycloak hors du chemin (jetons vérifiés localement) ; polling au rythme fixé par le serveur |
| Non-risques      | La foule n'atteint jamais PostgreSQL ; la File monte en charge seule (instances sans état)      |
| Risques          | **Le test de charge contourne Traefik** : P-1 n'est pas mesuré au point d'entrée (R-3, Q5) ; Redis, point unique (R-7) |
| Sensibilité      | Intervalle de polling (charge ≈ acheteurs ÷ intervalle : 50 000 ÷ 15 s ≈ 3 300 req/s) ; difficulté ALTCHA (coût côté client) |
| Compromis        | Polling plutôt que SSE / WebSocket : un peu de latence d'information contre des connexions courtes et testables avec k6 |

### D-1 — Le prestataire de paiement tombe (H, H)

| Élément          | Contenu                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Approche         | Délai 2 s, 3 tentatives avec attente aléatoire, clé d'idempotence, disjoncteur ; billet émis seulement après « accepté » ; place libérée à l'expiration |
| Non-risques      | Aucun billet sans paiement (ordre des étapes) ; pas de double débit (clé d'idempotence)         |
| Risques          | Prestataire **lent** pas encore simulable (R-4, P2) ; « paiement accepté, place perdue » si l'expiration tombe pendant le paiement (atténué par la marge de 15 s, compensé à la main : D-018) |
| Sensibilité      | Délai et nombre de tentatives ; seuil et durée d'ouverture du disjoncteur ; marge avant expiration |
| Compromis        | Disjoncteur par instance (simple) plutôt que partagé : chaque instance apprend la panne séparément |

### D-6 — Redis redémarré (H, H)

| Élément          | Contenu                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Approche         | AOF chaque seconde ; la File répond vite par une erreur ; côté Cœur, cache des fiches avec repli sur PostgreSQL ; anti-rejeu en échec sûr (503) |
| Non-risques      | La décision de vente ne lit jamais Redis : aucun risque de survente                             |
| Risques          | Admissions et blocages arrêtés pendant la coupure (anti-rejeu indisponible → 503) ; ≤ 1 s d'entrées perdues |
| Sensibilité      | Politique `appendfsync` ; choix « échec sûr » de l'anti-rejeu                                    |
| Compromis        | **Point à débattre** : l'anti-rejeu en échec sûr protège S-2 mais fait de Redis une dépendance du blocage. L'alternative (laisser passer sans vérifier le rejeu pendant la coupure) garde la vente ouverte mais rouvre le rejeu pendant 10 minutes au plus |

### P-2 — Réservation au pic (H, M)

| Élément     | Contenu                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Approche    | Vérification locale du jeton (< 1 ms), un appel Redis (anti-rejeu), un seul `UPDATE` ; plan de salle en cache 2 s |
| Risques     | Lecture du plan sur la base qui protège le stock (D-016) ; contention (R-2)                      |
| Sensibilité | Débit d'admission (P-6) : c'est le levier qui protège P-2                                       |

### D-8 — Une instance du Cœur arrêtée (H, M)

| Élément     | Contenu                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Approche    | Instances sans état ; tâches partagées par `SKIP LOCKED` ; paiement idempotent                   |
| Non-risques | Aucun blocage ni billet perdu (tout est dans PostgreSQL)                                         |
| Risques     | Requêtes en cours sur l'instance arrêtée : erreurs pendant la bascule de Traefik (à mesurer)     |

## 6. Synthèse provisoire (à valider pendant la revue)

**Thèmes de risque**

1. **Une seule base PostgreSQL** porte la cohérence *et* la disponibilité de la vente (R-1, R-2).
2. **Redis** est sur le chemin de l'entrée (File) et du blocage (anti-rejeu) (R-7, D-6).
3. **Les preuves manquent encore** : test complet, test via Traefik, prestataire lent (R-3, R-4).

**Questions à poser à l'enseignant**

- L'échec sûr de l'anti-rejeu (Redis coupé → 503 au blocage) est-il le bon compromis pour D-6 ?
- La perte de PostgreSQL arrêtant la vente est-elle acceptable si elle est assumée et documentée
  (pas de scénario de disponibilité dessus) ?
- Le débit d'admission réglé à la main (puis abaissé automatiquement) suffit-il comme contrôle
  d'admission, ou faut-il le calculer depuis le p99 mesuré du blocage ?

## 7. Conclusions de la revue

_(À remplir pendant la revue : risques confirmés, actions décidées, ADR à écrire ou à remplacer.)_
