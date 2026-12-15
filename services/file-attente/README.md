# File d'attente virtuelle (P2)

Service NestJS qui contrôle l'entrée dans une mise en vente : il absorbe le pic d'ouverture, affiche la position et le temps d'attente, puis admet les acheteurs au débit réglé en leur donnant un **jeton d'accès signé et limité dans le temps**. Décisions : ADR 008 (file), 009 (suivi de position), 011 (jetons), 010 (authentification).

- **Adresse publique, via Traefik : `http://localhost:8000/api/file`** (avec limitation de débit). C'est celle que doivent utiliser l'application web et les tests de charge.
- Accès direct, pour le développement uniquement (sans limitation) : `http://localhost:3001` · depuis un conteneur : `http://file-attente:3000`
- Stockage : Redis (`file:{événement}`, `admis:{événement}:{acheteur}`, `vente:{événement}`, `stock:{événement}`)
- Redpanda (facultatif, `KAFKA_BROKERS`) : lit `reservation.ventes` et `catalogue.evenements` du Cœur pour suivre le stock restant ; publie `FileMesuree` sur `file.admissions` chaque seconde (contrat [`evenements-file.yaml`](../../packages/contrats/asyncapi/evenements-file.yaml)). Redpanda arrêté, la file continue d'admettre au débit réglé.

## Règles

| Règle                             | Comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Protection contre les robots**  | Quatre couches (ADR 012) : limitation de débit par IP dans Traefik, preuve de travail **ALTCHA** à chaque entrée, compte obligatoire, une seule position par compte                                                                                                                                                                                                                                                                                                        |
| **Compte obligatoire**            | Jeton Keycloak avec le rôle `acheteur` (audience `ticketrush-api`)                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Une seule position par compte** | Entrer plusieurs fois (onglets, appareils) renvoie la même place. Un acheteur déjà admis n'est pas remis en file                                                                                                                                                                                                                                                                                                                                                           |
| **Équité**                        | Arrivés **avant** l'ouverture : ordre **tiré au sort**. Arrivés **après** : premier arrivé, premier servi. Tous ceux d'avant passent avant ceux d'après                                                                                                                                                                                                                                                                                                                    |
| **Admission**                     | Un worker admet chaque seconde les N premiers (N = débit par seconde). Un verrou Redis garantit qu'une seule instance admet à chaque tour. Rien avant l'ouverture                                                                                                                                                                                                                                                                                                          |
| **Vente complète**                | La File suit le stock restant (capacité de `EvenementPublie`, − 1 par `PlaceBloquee`, + 1 par `BlocageExpire`, chaque fait appliqué une fois). À zéro, elle **cesse d'admettre** : les acheteurs gardent leur place et voient `venteComplete: true`. Des blocages expirent : les admissions reprennent dans l'ordre. Le stock de la File est indicatif ; la garantie de zéro survente reste dans PostgreSQL (ADR 003). Capacité inconnue : admission au débit, comme avant |
| **Jeton d'accès**                 | JWT **ES256**, valable **10 minutes**, lié à l'acheteur (`sub`) et à la vente (`evt`), audience `reservation`, identifiant unique `jti`. Le Cœur le vérifie avec la clé publique publiée en JWKS                                                                                                                                                                                                                                                                           |

## API

Les appels acheteurs exigent `Authorization: Bearer <jeton Keycloak>`.

### `GET /files/{evenementId}/defi` — obtenir un défi anti-robots (rôle `acheteur`)

Renvoie un défi ALTCHA, au format attendu par le widget ALTCHA côté navigateur. Il est valable 5 minutes et ne sert qu'une fois.

### `POST /files/{evenementId}/entrer` — entrer dans la file (rôle `acheteur`)

Le corps contient la preuve de travail produite par le widget (base64 du défi et de sa solution) :

```json
{ "altcha": "eyJjaGFsbGVuZ2UiOnsi…" }
```

| Cas                                                                 | Réponse                    |
| ------------------------------------------------------------------- | -------------------------- |
| Preuve absente                                                      | `400`                      |
| Preuve fausse, signée par un autre secret, expirée ou déjà utilisée | `403`                      |
| Plus de 5 requêtes en rafale depuis une même IP (entrée et défi)    | `429`, renvoyé par Traefik |

### `GET /files/{evenementId}/position` — suivre sa position (rôle `acheteur`)

Les deux renvoient l'état de l'acheteur :

```json
{
  "statut": "en_attente",
  "position": 18342,
  "attenteEstimeeSec": 92,
  "prochainAppelDansSec": 30,
  "ouvertureLe": "2026-12-01T10:00:00.000Z",
  "venteComplete": false
}
```

```json
{ "statut": "admis", "jetonAcces": "eyJhbGciOiJFUzI1NiIs…", "expireLe": "2026-12-01T10:12:00.000Z" }
```

`{ "statut": "absent" }` si l'acheteur n'est pas dans la file. `404` si la vente n'est pas configurée.

Le client doit rappeler `GET …/position` après `prochainAppelDansSec` secondes : 2 s près de l'admission, jusqu'à 30 s loin dans la file (ADR 009).

### `PUT /files/{evenementId}/vente` — régler la vente à la main (rôle `organisateur-admin`)

```json
{ "ouvertureLe": "2026-12-01T10:00:00Z", "debitParSeconde": 200 }
```

Réponse `204`. Le débit peut être modifié pendant la vente.

La File ouvre normalement chaque vente **d'elle-même** : elle lit l'ouverture (`ouvertureVenteLe`) dans `EvenementPublie` / `EvenementModifie` du Cœur et applique le débit par défaut `DEBIT_PAR_DEFAUT` (200), sans écraser un débit déjà réglé. Cet appel sert à changer le débit pendant la vente. Il n'est accepté que pour une vente déjà annoncée par le Cœur et appartenant à l'organisation du jeton (claim `organisation_id`) ; sinon `404`, la même réponse qu'une vente inconnue (scénario S-3, dette D-014 remboursée).

### `GET /.well-known/jwks.json` — clé publique des jetons d'admission (public)

C'est l'adresse que le Cœur utilise pour vérifier les jetons : `http://file-attente:3000/.well-known/jwks.json` depuis un conteneur.

### `GET /sante` — santé (public)

## Protection contre les robots (ADR 012)

**Limitation de débit, dans Traefik, par adresse IP :**

| Routes                                            | Moyenne                 | Rafale |
| ------------------------------------------------- | ----------------------- | ------ |
| `…/defi` et `…/entrer`                            | 2 requêtes par seconde  | 5      |
| Toutes les autres (position, clé publique, santé) | 20 requêtes par seconde | 40     |

La limite est comptée par instance de Traefik (registre de dette, D-006). Des acheteurs derrière une même adresse IP partagée se partagent la limite : elle reste volontairement assez haute.

**ALTCHA**, auto-hébergé, sans service externe :

| Variable            | Rôle                                                                                                                                                | Défaut   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `ALTCHA_ACTIF`      | `false` désactive la preuve de travail. **Uniquement pour le test de charge**, à signaler dans son rapport. Un avertissement s'affiche au démarrage | `true`   |
| `ALTCHA_SECRET`     | Secret HMAC qui signe les défis. Vide : généré au démarrage (une seule instance, D-015)                                                             | vide     |
| `ALTCHA_DIFFICULTE` | Compteur maximal à essayer. Plus grand = plus long à résoudre. À calibrer sur un téléphone modeste (environ 1 s visé)                               | `100000` |

**Calibration (13/12/2026)**, 20 défis par niveau, résolus par `altcha-lib` dans Node.js sur un ordinateur portable récent (Intel Core Ultra 7) :

| `ALTCHA_DIFFICULTE` | Médiane | 90e centile | Maximum |
| ------------------- | ------- | ----------- | ------- |
| 25 000              | 52 ms   | 73 ms       | 87 ms   |
| 50 000              | 120 ms  | 159 ms      | 195 ms  |
| **100 000**         | 170 ms  | 235 ms      | 236 ms  |
| 200 000             | 294 ms  | 342 ms      | 375 ms  |

Le navigateur (WebCrypto, dans un worker) et surtout un téléphone d'entrée de gamme sont plusieurs fois plus lents : à 100 000, on reste sous l'objectif d'environ 1 s sur téléphone, même 4 fois plus lent. On **garde 100 000**. À mesurer sur un vrai téléphone avant la soutenance (dette D-010). Un robot qui veut 10 000 positions doit fournir 10 000 calculs, alors qu'un humain ne le paie qu'une fois.

## Clé de signature

Variable `FILE_JETON_CLE_PRIVEE_PEM` (`.env.example`) : clé privée EC P-256 au format PKCS#8. **Absente**, une clé est générée au démarrage, ce qui suffit avec une seule instance. Mais elle change à chaque redémarrage, et les jetons émis avant deviennent invalides (registre de dette, D-015).

Les deux secrets (`JETON_CLE_PRIVEE_PEM`, `ALTCHA_SECRET`) peuvent aussi être lus dans un fichier : `JETON_CLE_PRIVEE_PEM_FICHIER`, `ALTCHA_SECRET_FICHIER` (secrets Docker, montés sous `/run/secrets`). C'est ce que fait la surcouche du test de charge, avec des secrets écrits par `tests/charge/identite-de-test/generer.mjs` : la File peut redémarrer pendant le test, ou tourner à plusieurs instances, sans invalider les jetons émis.

## Organisation du code (ADR 020)

- `src/domaine/` : règles pures (score d'entrée, attente estimée, prochain appel) et ports
- `src/application/` : cas d'usage `FileAttente` (entrer, consulter, tour d'admission, mesures) et `SuiviStock` (stock restant)
- `src/infrastructure/` : Redis, signature des jetons, protection ALTCHA, worker d'admission, Redpanda (`kafka-file.ts`), HTTP et rôles (clés Keycloak gardées si Keycloak tombe, `cles-resilientes.ts`, D-029)

Tests : `pnpm --filter @ticketrush/file-attente test` (démarrent un vrai Redis dans Docker : Docker Desktop doit tourner).
