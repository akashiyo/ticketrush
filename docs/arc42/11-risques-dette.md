# 11. Risques et dette technique

> La dette technique est tenue dans un registre unique, classé selon le quadrant de Fowler :
> [`../dette-technique.md`](../dette-technique.md) (ADR 021). Cette section ne le recopie pas : elle
> liste les **risques** qui menacent un scénario de qualité ou la soutenance, et la dette qui les
> porte. Elle sera complétée par les conclusions de la revue ATAM allégée (jalon 3).

## 11.1 Risques

Probabilité et impact : H (haut), M (moyen), L (bas). État au 09/12/2026.

| Id   | Risque                                                                                                      | Scénario menacé | Proba. | Impact | Réponse                                                                                           | Dette   | Piste |
| ---- | ----------------------------------------------------------------------------------------------------------- | --------------- | ------ | ------ | ------------------------------------------------------------------------------------------------- | ------- | ----- |
| R-1  | **PostgreSQL arrêté** : la vente s'arrête (seule source de vérité)                                          | D-3             | L      | H      | Assumé (cohérence avant disponibilité, §4.3) ; réplique et bascule dans la cible de production    | D-003   | P1    |
| R-2  | **Contention sur les places les plus demandées** : les `UPDATE` sur la même ligne s'attendent, le p99 monte | P-2             | M      | M      | Le débit d'admission limite la concurrence (P-6) ; mesurer au test complet, baisser le débit si besoin | —   | P1    |
| R-3  | **Le test de charge ne passe pas par Traefik** : P-1, P-5 et les SLO ne sont pas mesurés sous charge        | P-1, P-5, D-3   | H      | M      | Question Q5 (§10.3) : limite de débit relevée par variable pendant le test                       | D-024   | P1 + P2 |
| R-4  | **Prestataire pas encore instable** : seule la coupure franche est démontrable, pas la lenteur (délai, disjoncteur) | D-1     | H      | M      | Jetons de test qui provoquent un délai ou un 503, taux d'échec réglable                           | D-027   | P2    |
| R-5  | **Anti-rejeu du jeton d'accès absent** : un jeton peut servir plusieurs blocages pendant 10 minutes         | S-2             | H      | M      | `SET jti NX EX` dans Redis au premier blocage réussi (ADR 011)                                    | D-019   | P1    |
| R-6  | **Événement publié sans places** : seule la vente de démonstration est achetable                            | —               | H      | L      | La Réservation consomme `EvenementPublie` et crée les places                                     | D-022   | P1    |
| R-7  | **Redis redémarré** : file perdue au-delà de la dernière seconde, admissions arrêtées pendant la coupure    | D-6, P-1        | M      | H      | Persistance AOF chaque seconde ; Sentinel en production                                          | D-001   | P2    |
| R-8  | **Keycloak arrêté plus de 10 minutes** : les clés publiques en cache expirent                               | D-4             | L      | M      | Régler `cacheMaxAge`, garder les dernières clés connues                                          | D-029   | P2    |
| R-9  | **Analytique pas encore livrée** : P-4 et D-2 ne sont pas démontrables                                      | P-4, D-2        | M      | H      | Module de niveau 3 obligatoire : priorité de P2 pour le rendu final                              | —       | P2    |
| R-10 | **Validation locale incomplète côté P1** : pas de Docker sur sa machine ; tests d'intégration, Compose et vues C4 ne sont exécutés qu'en CI ou chez P2 | M-2, C-1 | M | M | Vérifications sur PGlite avant chaque poussée ; premier `docker compose up` et rendu des vues Structurizr à faire ensemble | — | P1 |
| R-11 | **Trace interrompue à l'Outbox** : un incident sur la projection ou l'Analytique ne se relie pas à l'achat | O-1             | M      | L      | Propager `traceparent` (deux options décrites dans le registre)                                  | D-031   | P1 + P2 |

## 11.2 Points de sensibilité et compromis (préparation de l'ATAM)

| Paramètre                          | Valeur actuelle | Sensible pour      | Compromis                                                                                    |
| ---------------------------------- | --------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| Durée d'un blocage                 | 10 min          | C-1, D-1, équité   | Plus long : l'acheteur a le temps de payer, mais les places non payées reviennent tard       |
| Débit d'admission                  | 200 acheteurs/s (exemple) | P-1, P-2, P-6 | Plus haut : la file avance vite, mais la réservation et PostgreSQL saturent (R-2)       |
| Délai et tentatives vers le prestataire | 2 s, 3 essais | D-1, P-2         | Plus de tentatives : plus de paiements aboutis, mais plus de charge sur un prestataire déjà en difficulté |
| Seuil du disjoncteur               | > 50 % d'échecs, 30 s | D-1          | Plus sensible : moins d'attente pour l'acheteur, mais des refus pendant un incident bref     |
| Marge avant expiration pour payer  | 15 s            | C-1, D-1           | Plus grande : moins de « paiement accepté, place perdue », mais une fenêtre de paiement plus courte |
| Durée de vie du cache des fiches   | 10 min ± 10 %   | P-3                | Plus longue : moins de lectures en base, mais l'invalidation par événement devient indispensable |

Ces paramètres sont à confirmer par le test de charge complet (jalon 3) ; leurs valeurs mesurées
seront reportées en section 10.
