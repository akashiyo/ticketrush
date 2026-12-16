# Rapport de résilience — 2026-12-15

> Tests de résilience des scénarios **D-1, D-2, D-4 et D-6** (`docs/arc42/10-exigences-qualite.md`) : un test de charge k6 réduit, pendant lequel une panne est injectée à un moment précis, puis la mesure du scénario. Rédigé par P2. Résultats bruts (sorties k6, contrôles SQL, chronologies) gardés hors du dépôt. Ce rapport en reprend les chiffres.

## 1. Résumé

| Scénario | Panne injectée | Résultat | En une phrase |
|---|---|---|---|
| **D-1** Prestataire de paiement en panne | `docker compose stop faux-paiement` pendant 62 s | ✅ **Réussi** (1 mesure non instrumentée) | La vente continue, 0 billet sans paiement, 0 erreur sur l'entrée dans la file, places libérées à l'expiration |
| **D-2** Analytique arrêtée | `docker compose stop analytique` pendant 122 s | ✅ **Réussi** | 0 erreur d'achat, 0 événement perdu, **rattrapage complet en 25 s** (objectif < 5 min) |
| **D-4** Keycloak arrêté | `docker compose stop keycloak` (40 s, puis 60 s) | ⚠️ **Partiel** | Entrée, position et blocage tiennent. **Le paiement échoue si le Cœur n'a pas encore de jeton de service en cache** |
| **D-6** Redis redémarré | `docker compose restart redis` (2 s) | ⚠️ **Partiel** | Admissions reprises en ~4 s (objectif ≤ 30 s), 0 survente, mais **0,45 % d'erreurs** sur l'entrée et la position |
| **C-1** Zéro survente (contrôlé après chaque test) | — | ✅ **Tenu dans 100 % des tests**, y compris en saturation | 0 place avec deux billets, 0 billet sans paiement accepté |

**Constats hors scénario, à traiter avant la soutenance** (voir la partie 6) :
1. **Traefik est tué par manque de mémoire** (limite de 256 Mo) à 10 000 acheteurs passant par le point d'entrée.
2. **À 10 000 acheteurs, la plateforme sature sur la machine de test**, même sans panne. Même à 2 000 acheteurs, le blocage dépasse P-2 (p99 de 2,66 s pour 500 ms).

## 2. Conditions

| Paramètre | Valeur |
|---|---|
| Commit testé | `498659b` (`main`) |
| Machine | Intel Core Ultra 7 268V, 32 Go, Windows 11, Docker Desktop 29.9.2 |
| Outil | k6 v2.4.0, `tests/charge/mise-en-vente.js` |
| Mode | Surcouche de charge (`docker-compose.charge.yml`) pour D-1, D-2 et D-6 ; mode normal (vrai Keycloak) pour D-4 |
| Accès | **Direct** (File sur `:3001`, Cœur sur `:3002`, dette D-024), après l'échec de Traefik décrit en 6.1 |
| Acheteurs | **2 000** par test, arrivée constante sur 60 s, débit d'admission 200 par seconde. À 10 000, la plateforme sature déjà sans panne (6.2), ce qui empêcherait d'isoler l'effet de la panne |
| Vente | Démonstration, 5 000 places. Plateforme remise à zéro (`docker compose down -v`) avant chaque test |
| Panne | Injectée **25 s** après le début de la charge, par script |

## 3. Témoin (2 000 acheteurs, sans panne)

| Mesure | Valeur |
|---|---|
| Acheteurs admis / billets émis | 2 007 / 2 007 |
| Erreurs (entrée, position, blocage, paiement) | 0 % |
| Entrée p99 / position p99 | 109 ms / 75 ms (objectif P-1 : < 2 s) ✅ |
| **Blocage p99** | **2,66 s** (objectif P-2 : < 500 ms) ❌. Médiane de 18 ms, p95 de 705 ms |
| Contrôle de survente | Zéro survente ✅ |

## 4. Résultats par scénario

### D-1 — Le prestataire de paiement tombe

Chronologie : charge à 18:01:46 · **arrêt du prestataire à 18:02:11** · relance à 18:03:13 · fin à 18:03:18.

| Mesure du scénario | Objectif | Mesuré | Résultat |
|---|---|---|---|
| Billets émis sans paiement accepté | 0 | **0** (règle 3 du contrôle SQL) | ✅ |
| Erreurs 5xx sur l'entrée dans la file | 0 | **0 %** (2 007 entrées) | ✅ |
| Places bloquées non payées de nouveau réservables | ≤ 10 min | 1 224 places bloquées ; dernière expiration à **18:13:14**, soit 10 min après le dernier blocage | ✅ |
| Réponse « paiement indisponible » quand le disjoncteur est ouvert | < 100 ms | **Non mesuré** : k6 n'a pas de métrique de durée propre au paiement | — |

Autres observations : 3 672 réponses « paiement indisponible », et 781 billets émis (avant la panne et après la relance). Le paiement n'a eu **aucune erreur HTTP non gérée** (0 %). Il n'y a eu aucun paiement à rembourser.

### D-2 — L'Analytique est arrêtée

Chronologie : charge à 18:19:07 · **arrêt de l'Analytique à 18:19:32** · relance à 18:21:34 · fin à 18:21:36.

| Mesure du scénario | Objectif | Mesuré | Résultat |
|---|---|---|---|
| Erreurs côté achat | 0 | **0 %** sur l'entrée, la position, le blocage et le paiement | ✅ |
| Événements perdus | 0 | Cumul `ventes` de l'Analytique dans Redis = **2 003** = billets en base (**2 003**) | ✅ |
| Rattrapage après le redémarrage | < 5 min | **25 s** (773 ventes comptées à 18:21:40, puis 2 003 à 18:21:59) | ✅ |

Méthode : on lit le cumul `analytique:evenement:{id}:cumul` → `ventes` dans Redis toutes les 5 s, et on le compare à `SELECT count(*) FROM reservation.billet`. Une première mesure, faite avec le compteur Prometheus `ticketrush_analytique_messages_total`, donnait un écart (1 858 pour 2 002). Cet écart venait de la méthode (compteur remis à zéro au redémarrage, lu une seconde avant l'arrêt), pas du service : elle est écartée.

### D-4 — Keycloak est arrêté pendant la vente

Mode normal (vrai Keycloak), navigateur avec le compte `acheteur1`, puis k6 pour le cas « à chaud ».

| Étape | Keycloak | Résultat |
|---|---|---|
| Connexion de `acheteur1`, entrée dans la file, admission | en marche | ✅ |
| **Arrêt de Keycloak** (18:24:02) | arrêté | — |
| Blocage d'une place par `acheteur1`, déjà connecté | arrêté | ✅ blocage accepté (jeton vérifié en local) |
| **Paiement** de cette place | arrêté | ❌ « Le paiement est momentanément indisponible ». C'est le **premier paiement depuis le démarrage du Cœur** : il n'a pas encore de jeton de service en cache, et il ne peut pas en obtenir un sans Keycloak |
| Nouvelle connexion (`/auth/…`) | arrêté | 503 (route de secours), comme attendu |
| Relance de Keycloak (18:24:42) → connexion de nouveau possible | — | **20 s** (objectif ≤ 1 min) ✅ |
| Nouvel essai de paiement | en marche | ✅ billet émis, la place était restée bloquée |
| Réutilisation du jeton d'accès déjà utilisé (S-2) | arrêté | ✅ refusé (« accès plus valable ») |
| **Cas « à chaud »** : k6, Keycloak arrêté après un premier paiement | arrêté (18:29:08 → 18:30:08) | ✅ **102 billets émis, 0 échec de paiement, 0 erreur sur l'entrée** |

**Bilan D-4 :** l'objectif « 0 erreur pour les acheteurs connectés » est tenu pour l'entrée, la position et le blocage. **Il ne l'est pas pour le paiement** si Keycloak tombe avant que le Cœur ait obtenu son jeton de service, ou plus longtemps que la durée de vie de ce jeton. Le scénario D-4 le signalait déjà (« le paiement est aussi concerné »). Le test montre que ce n'est pas qu'une hypothèse. La coupure a duré 40 s et 60 s, et non les 5 minutes du scénario.

### D-6 — Redis redémarré pendant la vente

Chronologie : charge à 18:15:53 · **`docker compose restart redis` à 18:16:18** (Redis de nouveau en marche 2 s plus tard) · fin à 18:16:55.

| Mesure du scénario | Objectif | Mesuré | Résultat |
|---|---|---|---|
| Admissions reprises | ≤ 30 s | Attente d'admission au maximum de **5,8 s** (contre 2 s en temps normal), donc une reprise en ~4 s | ✅ |
| Entrées perdues | ≤ 1 s d'entrées | 9 entrées (0,45 %) et 9 suivis de position en **erreur** pendant le redémarrage, soit environ 0,3 s d'arrivées. Ces acheteurs ont reçu une erreur ; ils n'ont pas été perdus en silence. 1 989 admis sur 2 007 | ✅ en volume, mais voir ci-dessous |
| Zéro survente | 0 | **0** ; cumul de l'Analytique (1 988) = billets (1 988), les agrégats ont donc survécu grâce à l'AOF | ✅ |
| Seuils k6 de la CI | P-1 et D-3 | Entrée p99 de **2,29 s** (> 2 s), 0,45 % d'erreurs sur l'entrée et la position (> 0,1 %) | ❌ |

**Bilan D-6 :** la reprise est rapide et rien n'est corrompu, mais **le redémarrage de Redis se voit chez les acheteurs** (erreurs et p99 au-delà de P-1 pendant quelques secondes). Le budget d'erreur de D-3 (0,1 %) est dépassé sur la durée de ce test court. Sur une vente entière, l'effet serait dilué.

## 5. Ce qui a été vérifié dans tous les tests

- `tests/charge/verifier-survente.sh` : **ZÉRO SURVENTE** à la fin des 8 exécutions (témoins, D-1, D-2, D-6, D-4), y compris pendant la saturation à 10 000 acheteurs et pendant la panne de paiement.
- **0 paiement à rembourser** dans tous les tests.

## 6. Constats hors scénario

### 6.1 Traefik tué par manque de mémoire (critique pour la démo)

Premier essai de D-1 à **10 000 acheteurs en passant par Traefik** (`BASE_FILE=http://localhost:8000/api/file`) : Docker signale `oom` et `die 137` pour `ticketrush-traefik-1`, qui **redémarre 2 fois** pendant le test. Sa limite mémoire est de **256 Mo** (`deploy.resources.limits`, ADR 022). Résultat : 49 % d'échecs à l'entrée dans la file, et des requêtes coupées (`EOF`).

→ **La démo de soutenance par Traefik à 50 000 acheteurs plantera dans l'état actuel.** À décider : relever la limite de Traefik (et la mesurer), ou faire la démo en accès direct, en assumant la dette D-024.

### 6.2 Saturation à 10 000 acheteurs sur la machine de test

Témoin à **10 000 acheteurs, sans panne, en accès direct** : 17 % d'échecs au blocage (1 716 timeouts de 60 s et 976 `EOF` côté Cœur), un blocage avec une médiane de 13 s et un p99 de 60 s, et une entrée p99 de 3,44 s. 4 625 « paiement indisponible » sans aucune panne : le disjoncteur s'est ouvert, ce qui suggère que les appels au prestataire dépassaient le délai de 2 s sous la charge. **Zéro survente malgré tout** (3 640 billets).

→ Le test complet à 50 000 (C-1, P-1, P-2) **ne passera pas les seuils sur cette machine**. Il faut identifier le goulot (CPU du Cœur limité à son quota Docker, pool PostgreSQL, limites de ressources de l'ADR 022) avant le rapport de charge final.

### 6.3 Seuil P-2 dépassé même à 2 000 acheteurs

Blocage p99 de 2,66 s dans le témoin à 2 000 (D-007 : la CI tourne avec 2 000 acheteurs). [À comparer avec les derniers runs du job « performance » de la CI : si la CI passe, l'écart vient de la machine.]

## 7. Actions proposées (registre de dette, à valider à deux)

| Constat | Action proposée | Scénario |
|---|---|---|
| Traefik OOM à 10 000 acheteurs | Mesurer la mémoire de Traefik sous charge, relever sa limite, et l'inscrire dans l'ADR 022 | P-1, D-3 |
| Paiement dépendant de Keycloak au démarrage | Obtenir le jeton de service **au démarrage** du Cœur (préchauffage), et le renouveler en avance avec une marge plus large que la durée d'une panne | D-4 |
| Durée réelle de la coupure de D-4 (5 min) non testée | Refaire D-4 avec 5 min de coupure, après le préchauffage | D-4 |
| Saturation à 10 000 | Profilage CPU et mémoire pendant la charge (Grafana « Services (RED) »), puis ajuster les limites ou ajouter une instance du Cœur | C-1, P-1, P-2 |
| Durée du paiement non mesurée | Ajouter un seuil k6 `http_req_duration{nom:paiement}`, pour mesurer la réponse rapide quand le disjoncteur est ouvert (< 100 ms) | D-1 |
| Erreurs visibles au redémarrage de Redis | Nouvelle tentative côté client sur 503 pour l'entrée et la position (opérations idempotentes) | D-6, D-3 |
