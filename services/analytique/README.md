# Analytique temps réel (P2)

Service NestJS du module **Analytique temps réel et fiabilité** (niveau 3). Il traite en flux les faits de vente publiés par le Cœur sur Redpanda et sert à chaque organisateur le **tableau de bord en direct** de ses ventes, mis à jour chaque seconde par SSE. Décisions : ADR 019 (analytique en flux), 006 (Redpanda), 007 (Outbox, livraison au moins une fois), 010 (authentification), 018 (SLO de fraîcheur).

- **Adresse publique, via Traefik : `http://localhost:8000/api/analytique`**. C'est celle qu'utilise l'application web (page `/organisateur/direct`).
- Accès direct, pour le développement uniquement : `http://localhost:3004` · depuis un conteneur : `http://analytique:3000`
- Contrat : [`packages/contrats/openapi/analytique.yaml`](../../packages/contrats/openapi/analytique.yaml). Un test vérifie qu'il décrit exactement les routes du code.
- Entrées : topics `reservation.ventes` et `catalogue.evenements` ([contrat AsyncAPI du Cœur](../../packages/contrats/asyncapi/evenements-coeur.yaml)), et `file.admissions` ([contrat de la File](../../packages/contrats/asyncapi/evenements-file.yaml)), groupe de consommateurs `ticketrush-analytique`.

## Règles

| Règle                            | Comment                                                                                                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Exactement une fois**          | Un script Lua exécuté dans Redis fait, en une seule opération : « si l'identifiant du message est inconnu, l'enregistrer **et** mettre à jour les agrégats ; sinon ne rien faire ». Un doublon de l'Outbox ou un rejeu est ignoré                                   |
| **Position validée après Redis** | KafkaJS ne valide la position qu'une fois le message traité. Une erreur Redis relance le message, sans en sauter aucun                                                                                                                                              |
| **Reprise après panne (D-2)**    | Arrêtée, l'Analytique ne touche pas la vente. Au redémarrage, elle relit depuis sa dernière position validée                                                                                                                                                        |
| **Fenêtres de temps**            | Fenêtres fixes d'une seconde et d'une minute, horodatées par `survenuLe`. Un fait arrivé plus de 10 s après la fin de sa fenêtre est ajouté au cumul seulement, et compté comme **retardataire**                                                                    |
| **Isolation (S-3)**              | L'organisation est lue dans le jeton (`organisation_id`). Un événement d'une autre organisation répond **404**, comme un événement inconnu                                                                                                                          |
| **Versions d'événement**         | `EvenementPublie` / `EvenementModifie` ne remplacent l'état connu que si `versionEvenement` est plus récente                                                                                                                                                        |
| **Longueur de la file**          | `FileMesuree` est une **jauge** : la mesure la plus récente (`survenuLe`) remplace les autres ; une mesure plus ancienne ou rejouée est ignorée. Affichée dans le tableau de bord (acheteurs en attente, admissions par seconde), `null` si la File n'a rien publié |
| **Message illisible**            | Ignoré et journalisé : il ne bloque pas la partition                                                                                                                                                                                                                |

## Stockage (Redis, données recalculables)

| Clé                                            | Contenu                                  | Durée de vie |
| ---------------------------------------------- | ---------------------------------------- | ------------ |
| `analytique:vu:{message}`                      | messages déjà comptés                    | 7 jours      |
| `analytique:evenement:{id}`                    | organisation, titre, catégories, version | 30 jours     |
| `analytique:evenement:{id}:cumul`              | compteurs cumulés                        | 30 jours     |
| `analytique:evenement:{id}:s:{début}` / `:m:…` | fenêtres d'une seconde / d'une minute    | 2 h / 2 j    |
| `analytique:organisation:{id}:evenements`      | événements de l'organisation             | 30 jours     |
| `analytique:evenement:{id}:file`               | dernière mesure de la file               | 2 jours      |

## API

Toutes les routes, sauf `/sante`, exigent `Authorization: Bearer <jeton Keycloak>` avec un rôle `organisateur-admin`, `organisateur-gestionnaire` ou `organisateur-lecteur`, et un compte rattaché à une organisation.

| Route                       | Réponse                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `GET /evenements`           | Événements de l'organisation pour lesquels l'Analytique a des données                 |
| `GET /evenements/{id}`      | Instantané du tableau de bord : totaux, catégories, 60 dernières secondes, 30 minutes |
| `GET /evenements/{id}/flux` | Flux SSE `text/event-stream`, un message `tableau` par seconde                        |
| `GET /sante`                | Contrôle de santé du Compose                                                          |

Le navigateur lit le flux avec `fetch` et non `EventSource`, qui ne permet pas d'envoyer l'en-tête `Authorization` (mettre le jeton dans l'adresse l'écrirait dans les journaux de Traefik).

## Métriques (OpenTelemetry → Prometheus)

- `ticketrush_analytique_fraicheur_seconds` : délai entre un fait (`survenuLe`) et sa prise en compte. SLI du SLO de fraîcheur, **95 % en moins de 5 s** (P-4, ADR 018). Panneau « Fraîcheur analytique » du tableau de bord Grafana de la vente.
- `ticketrush_analytique_messages_total{type, issue}` : messages lus, par issue (`compte`, `doublon`, `catalogue`, `ignore`).

## Limites

- Une seule instance (ADR 019, dette D-005).
- Chiffres indicatifs : les ventes qui font foi sont dans le back-office (PostgreSQL, ADR 016).

## Développement

```
pnpm --filter @ticketrush/analytique test     # Vitest + Redis (Testcontainers)
docker compose up -d --build analytique
docker compose stop analytique                # démonstration de panne D-2 : la vente continue
```
