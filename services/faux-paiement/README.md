# Faux prestataire de paiement (P2)

Service NestJS qui simule un prestataire de paiement externe : il **accepte ou refuse** un paiement. Il sert au paiement simulé du squelette, et le comité le coupera en soutenance.

- Adresse depuis la machine : `http://localhost:3003` · depuis un conteneur : `http://faux-paiement:3000`
- Couper le paiement : `docker compose stop faux-paiement` · le relancer : `docker compose start faux-paiement`
- Les paiements sont gardés **en mémoire** : un arrêt les efface, comme pour un prestataire externe redémarré.

## Authentification (ADR 010)

Chaque appel à `/paiements` exige un **jeton de service Keycloak** destiné à ce service (audience `ticketrush-faux-paiement`). Le Cœur l'obtient avec le client `ticketrush-coeur` et le flux `client_credentials` (voir [`infra/keycloak`](../../infra/keycloak/README.md)). Sans jeton valide : `401`.

## API

### `POST /paiements` — créer un paiement

En-têtes obligatoires : `Authorization: Bearer <jeton>` et `Idempotency-Key: <clé unique par paiement>` (ADR 005).

```json
{
  "reference": "reservation-123",
  "montantCentimes": 6500,
  "devise": "EUR",
  "moyenDePaiement": { "jeton": "carte-acceptee" }
}
```

Réponse `201` :

```json
{
  "id": "3f6c…",
  "reference": "reservation-123",
  "montantCentimes": 6500,
  "devise": "EUR",
  "statut": "accepte",
  "motifRefus": null,
  "creeLe": "2026-11-25T10:00:00.000Z"
}
```

| Cas                                            | Réponse                                                                                   |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `moyenDePaiement.jeton` = `carte-refusee`      | `201`, `statut: "refuse"` avec un `motifRefus`                                            |
| `moyenDePaiement.jeton` = `carte-lente`        | Réponse après `PAIEMENT_LENTEUR_MS` (5 s par défaut) : dépasse le délai de 2 s du Cœur    |
| `moyenDePaiement.jeton` = `carte-indisponible` | `503` avec `Retry-After: 1`, **rien n'est enregistré** : le même appel peut être rejoué   |
| Tout autre jeton                               | `201`, `statut: "accepte"`                                                                |
| Même `Idempotency-Key` et même demande         | Le **même** paiement, avec l'en-tête `Idempotent-Replayed: true` : jamais de double débit |
| Même `Idempotency-Key`, demande différente     | `422`                                                                                     |
| `Idempotency-Key` absente ou demande invalide  | `400`                                                                                     |

## Instabilité simulée (dette D-027, scénario D-1)

Pour démontrer le délai, les nouvelles tentatives et le disjoncteur du Cœur sans arrêter le conteneur. Réglable sans reconstruire l'image (variables du Compose, `.env`) :

| Variable                        | Effet                                                                         | Défaut |
| ------------------------------- | ----------------------------------------------------------------------------- | ------ |
| `PAIEMENT_TAUX_INDISPONIBILITE` | Part des appels (0 à 1) qui répondent `503`, sans rien enregistrer            | `0`    |
| `PAIEMENT_TAUX_LENTEUR`         | Part des nouveaux paiements (0 à 1) qui répondent après `PAIEMENT_LENTEUR_MS` | `0`    |
| `PAIEMENT_LATENCE_MS`           | Latence ajoutée à chaque réponse                                              | `0`    |
| `PAIEMENT_LENTEUR_MS`           | Durée d'une réponse lente                                                     | `5000` |

Un rejeu avec la même `Idempotency-Key` répond **sans** la lenteur : le paiement est déjà fait, seule la réponse s'était perdue. Exemple de démonstration : `PAIEMENT_TAUX_INDISPONIBILITE=0.5 docker compose up -d faux-paiement`, puis suivre les paiements et l'état du disjoncteur dans Grafana.

### `GET /paiements/{id}` — relire un paiement

`200` avec le paiement, ou `404`.

### `GET /sante` — santé (sans authentification)

`200 {"statut":"ok"}`, utilisé par le contrôle de santé du Compose.

## Organisation du code (ADR 020)

- `src/domaine/` : la règle de décision et le port `DepotPaiements`, sans dépendance à NestJS
- `src/application/` : le cas d'usage `CreerPaiement`, avec l'idempotence
- `src/infrastructure/` : HTTP (contrôleurs, vérification du jeton), dépôt en mémoire, configuration

Tests : `pnpm --filter @ticketrush/faux-paiement test`
