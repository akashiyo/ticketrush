# Guide de la démo — Mise en vente sous charge et injection de panne

> **Comment lire ce guide :**
> - le texte en citation (« … ») est **à dire** ;
> - ce qui est entre **[crochets]** est **à faire** : URL à ouvrir et à montrer, commande à taper, identifiants à saisir ;
> - ⚠️ signale un point à vérifier pendant la répétition.
>
> **Le chiffre du sujet :** **50 000 acheteurs virtuels pour 5 000 places**, avec zéro survente (scénario C-1). La vente de démonstration, « Les Électrons Libres — Tournée 2027 », a 5 000 places.
> **Qui fait quoi :** une personne au clavier (terminaux), une personne au navigateur et à l'oral. On échange les rôles à mi-parcours pour montrer que chacun maîtrise tout.

---

## 0. Préparation (la veille, puis 20 min avant l'arrivée du comité)

### 0.1 Une seule fois, la veille

**[Installer k6 — PowerShell]**

```powershell
winget install k6 --source winget
```

**[Générer les 50 000 jetons d'acheteurs virtuels — à la racine de `C:\Users\Bastien\ticketrush`]**

```powershell
node tests/charge/identite-de-test/generer.mjs 50000
```

**[Faire une répétition complète]** et noter les chiffres dans `docs/rapports/` : latence p99 de l'entrée et de la réservation, taux d'erreurs, résultat du contrôle de survente.

> ⚠️ **50 000 acheteurs virtuels demandent beaucoup de mémoire** à k6, car le script en prépare 50 000 à l'avance. Si l'ordinateur de la soutenance ne tient pas, faites la démo à **10 000** (variable `ACHETEURS`) et dites-le : « Le test complet à 50 000 a été fait la veille, voici le rapport. » [Lien vers le rapport]

### 0.2 Repartir d'une vente neuve (20 min avant)

Les places vendues pendant la répétition restent vendues. Il faut donc remettre la plateforme à zéro.

**[PowerShell, dans `C:\Users\Bastien\ticketrush`]**

```powershell
docker compose down -v
```

```powershell
docker compose up -d --wait
```

- `down -v` efface toutes les données : ventes, comptes créés, index de recherche. Les données de démonstration et les comptes de test sont recréés au démarrage.
- `--wait` attend que tous les services soient en bonne santé (scénario **M-2** : une commande, moins de 5 minutes). [Chronométrer et le dire au comité si on le montre.]
- ⚠️ Sur ce PC, le fichier `.env` règle `POSTGRES_PORT=5433`, parce que le port 5432 est pris par une autre base. Si le site du portfolio tourne aussi, **arrêtez-le** : Grafana a besoin du port 3000.

**[Vérifier]**

```powershell
docker compose ps
```

Tous les services doivent être `healthy`. Seuls `keycloak-db-init` et `lecture-grafana-init` doivent être arrêtés (`Exited (0)`), et c'est normal.

### 0.3 Onglets à ouvrir dans le navigateur, dans cet ordre

| # | URL | Ce que c'est |
|---|---|---|
| 1 | http://localhost:8000 | Catalogue et recherche |
| 2 | http://localhost:8000/evenements/7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50 | Fiche de la vente de démonstration (5 000 places) |
| 3 | http://localhost:8000/vente/7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50 | Salle d'attente |
| 4 | http://localhost:8000/organisateur/direct/7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50 | Tableau de bord en direct de l'organisateur (**fenêtre de navigation privée**, pour avoir une deuxième session) |
| 5 | http://localhost:3000/d/ticketrush-vente | Grafana **« TicketRush — Mise en vente »** : SLO, zéro survente, paiements, file. Régler « Last 15 minutes » et rafraîchissement 5 s |
| 6 | http://localhost:3000/d/ticketrush-services | Grafana **« TicketRush — Services (RED) »** : débit, erreurs, durée par service, et **journaux avec lien vers la trace** |
| 7 | http://localhost:3000/alerting/list | Grafana **Alertes** : règles de consommation du budget d'erreur et invariant zéro survente (ADR 018, O-2) |
| 8 | http://localhost:8000/organisateur | Back-office organisateur (dans la **même fenêtre privée** que l'onglet 4) : événements, tarifs, ventes, journal d'audit |

> Les autres adresses (traces, journaux, Meilisearch, Keycloak, API, documents) ne sont ouvertes que si le comité pose la question : voir l'**antisèche de la partie 5**.

### 0.4 Identifiants (comptes de test, valeurs de développement)

| Où | Identifiant | Mot de passe |
|---|---|---|
| Site, **acheteur** (onglet 3) | `acheteur1` | `ticketrush-dev` |
| Site, **organisateur** (onglet 4, navigation privée) | `alpha.admin` (la vente de démo appartient à Alpha Productions) | `ticketrush-dev` |
| Grafana (si une connexion est demandée) | `admin` | `admin` |
| Console Keycloak (seulement si on veut la montrer) http://localhost:8000/auth | `admin` | `admin_dev` |

> Ces mots de passe sont des valeurs de développement, et ils sont déjà dans le dépôt (`infra/keycloak/README.md`). On peut les taper devant le comité.

### 0.5 Terminaux à ouvrir

| Terminal | Type | Rôle |
|---|---|---|
| **T1** | PowerShell | Commandes Docker (arrêter et relancer des services) |
| **T2** | **Git Bash** (le script de charge est en bash) | Test de charge k6 et contrôle de survente |

Les deux terminaux sont dans `C:\Users\Bastien\ticketrush`. **Agrandir la police**, pour que le comité puisse lire.

---

## 1. Partie A : le parcours d'achat, à la main (≈ 3 min)

> « Avant la charge, voici le parcours d'un acheteur réel, de bout en bout : catalogue, salle d'attente, réservation, paiement simulé, billet. »

**A.1 — Recherche (ADR 014, scénario P-3)**
[Onglet 1 : taper « électrons » dans la recherche → cliquer sur Rechercher]

> « La recherche interroge Meilisearch, un modèle de lecture séparé alimenté par les événements. Elle ne touche jamais la base qui garde le stock. »

**A.2 — Fiche de l'événement (ADR 015)**
[Cliquer sur « Les Électrons Libres — Tournée 2027 » → c'est l'onglet 2]

> « La fiche vient du cache Redis, qui est invalidé dès qu'un tarif change. »

**A.3 — Connexion (ADR 010)**
[Cliquer sur l'accès à la vente, ou ouvrir l'onglet 3 → « Se connecter » → page Keycloak → taper `acheteur1` / `ticketrush-dev` → Se connecter]

> « La connexion passe par Keycloak, avec le flux code + PKCE : notre application ne voit jamais le mot de passe. Et l'acheteur se connecte **avant** l'ouverture : au pic, Keycloak n'est plus sollicité. »

**A.4 — Salle d'attente (ADR 008, 009 et 012)**
[Onglet 3 : montrer la position, le temps d'attente estimé, puis l'admission]

> « Le navigateur a résolu une preuve de travail ALTCHA, sans rien demander à l'acheteur. Il a ensuite reçu sa position, et il l'interroge au rythme décidé par le serveur. Une fois admis, il reçoit un jeton d'accès signé, valable 10 minutes. »

**A.5 — Réservation et paiement (ADR 003 et 005)**
[Choisir une place sur le plan → la bloquer → payer avec le moyen de paiement accepté → le billet s'affiche]

> « Le blocage, c'est un seul `UPDATE` conditionnel dans PostgreSQL. Si la place était déjà prise, on aurait reçu un 409 immédiat. Le paiement passe par le prestataire simulé, avec un délai maximal, une clé d'idempotence et un disjoncteur. »

**A.6 — L'organisateur voit la vente (ADR 019, scénario P-4)**
[Onglet 4, navigation privée : se connecter en `alpha.admin` / `ticketrush-dev` → le billet vendu apparaît dans le tableau de bord en direct]

> « La vente est arrivée par l'Outbox, puis Redpanda, puis l'Analytique, et le navigateur la reçoit en SSE. Objectif : 95 % des ventes visibles en moins de 5 secondes. »

**A.7 — (si le temps le permet) Suivre l'achat dans une trace (ADR 017)**
[Onglet 6 : Grafana « Services (RED) » → panneau « Journaux » → cliquer sur le `trace_id` d'une ligne `coeur` → la trace s'ouvre dans Tempo]

> « Une seule trace, de Traefik jusqu'à PostgreSQL et au prestataire de paiement : chaque étape et sa durée. Les journaux sont en JSON et portent l'identifiant de trace. »

---

## 2. Partie B : la mise en vente sous charge (≈ 5 min)

### B.1 Passer en mode « test de charge »

**[T1 — PowerShell]**

```powershell
docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d --wait
```

> « Pour le test de charge, les acheteurs virtuels utilisent des jetons pré-générés et signés par une identité de test, au lieu de Keycloak. Au pic, Keycloak n'est de toute façon jamais appelé, et créer 50 000 comptes ne mesurerait rien. C'est un écart que nous assumons et qui est inscrit au registre de dette (D-023). Les défis ALTCHA sont aussi désactivés, parce que k6 ne sait pas les résoudre (D-010). »

> ⚠️ Cette commande recrée la File et le Cœur (≈ 30 s). La session `acheteur1` de la partie A ne fonctionne plus ensuite : c'est normal.

### B.2 Lancer la vente

**[Onglet 5 : Grafana, tableau de bord « TicketRush — Mise en vente » (http://localhost:3000/d/ticketrush-vente), période « Last 15 minutes », rafraîchissement 5 s]**

**[T2 — Git Bash]**

```bash
BASE_FILE=http://localhost:8000/api/file BASE_COEUR=http://localhost:8000/api ACHETEURS=50000 tests/charge/lancer.sh
```

- `ACHETEURS=50000` : 50 000 acheteurs virtuels, qui arrivent à débit constant pendant **une minute** (≈ 834 par seconde) ;
- `BASE_FILE` et `BASE_COEUR` : le trafic passe **par Traefik**, comme celui d'un vrai acheteur. Il compte donc dans les SLO de Grafana ;
- le script lance k6, puis **le contrôle SQL de survente**, même si un seuil k6 échoue.

> « 50 000 acheteurs arrivent en une minute pour 5 000 places. Chacun entre dans la file, attend son admission, tente de bloquer une place (avec 3 essais si elle est prise), puis paie. »

**[Pendant le test, commenter Grafana, de haut en bas]**

| Panneau Grafana | Ce qu'on dit |
|---|---|
| **Acheteurs en attente** et **Admissions / s** | « La file monte d'un coup, puis se vide au débit d'admission réglé : c'est ce débit qui protège la base. » (P-6) |
| **Entrée file · 99 % < 2 s** | « Le SLO d'entrée dans la file tient. » (P-1) |
| **Blocages par réponse** | « Beaucoup de 409 "place déjà prise" : c'est **normal et voulu**, c'est le refus propre de l'`UPDATE` atomique. » (C-1) |
| **Réservation · 99 % < 500 ms** | (P-2) |
| **Places par statut** et **Billets émis / minute** | « Les places passent de libres à bloquées, puis à vendues. » |
| **Survente (doublons)** et **Billets > capacité** | « **Ces deux compteurs restent à 0 en permanence.** C'est un contrôle continu dans PostgreSQL, pas une estimation. » |
| **Budget d'erreur restant (vente)** et **Consommation du budget (5 min)** | « Ce qu'il reste de notre droit à l'erreur pendant la vente ; au-delà de 14 fois le rythme normal, l'alerte critique part. » (O-2) |

**[Si le comité demande « et le tableau de bord des organisateurs ? » → onglet 4]** : les compteurs de ventes montent en direct (SSE). Objectif P-4 : 95 % en moins de 5 s, mesuré par le panneau **« Fraîcheur analytique »** de l'onglet 5.

> « **C'est le moment où vous pouvez nous demander d'arrêter un service, ou de couper le prestataire de paiement.** »

→ Voir la **partie 3** pour chaque panne.

### B.3 Lire le résultat de k6 (à la fin du test)

| Ligne k6 | Ce qu'on dit |
|---|---|
| `✓` ou `✗` devant chaque **threshold** | « Les seuils correspondent à nos scénarios : entrée < 2 s au p99 (P-1), blocage < 500 ms au p99 (P-2), erreurs serveur (D-3). » |
| `http_req_duration ... p(99)=` | « 99 % des requêtes ont répondu en moins de [X] ms. » |
| `http_req_failed` | « [Y] % d'échecs, et pendant la panne, les erreurs se limitent à [ce qui est attendu]. » |

> ⚠️ Si une panne a été injectée, certains seuils k6 peuvent être **en rouge**. C'est attendu, et il faut l'expliquer : « Le seuil mesure l'expérience pendant la panne ; ce qui ne doit **jamais** échouer, c'est le contrôle de survente qui suit. »

### B.4 La preuve de zéro survente (la fin du script)

Le script affiche le résultat de `tests/charge/controle-survente.sql` :

1. aucune place n'a plus d'un billet ;
2. pas plus de billets que de places en vente ;
3. tout billet correspond à une réservation payée ;
4. toute place vendue a son billet ;

et l'état final du stock : vendues, bloquées, libres.

> « Voici la preuve : **0 place vendue deux fois, [N] billets pour 5 000 places**, et chaque billet correspond à un paiement accepté. Si une seule règle était violée, le script se terminerait en erreur, et la CI serait rouge. »

**[Pour relancer le contrôle seul — T2, Git Bash]**

```bash
tests/charge/verifier-survente.sh
```

---

## 3. Injection de panne : comment arrêter un service

### 3.1 La règle générale

Pour **arrêter un service** du Compose :

```powershell
docker compose stop <nom-du-service>
```

Pour **le relancer**, avec la même configuration, sans rien recréer :

```powershell
docker compose start <nom-du-service>
```

**Noms des services :** `coeur`, `file-attente`, `analytique`, `faux-paiement`, `keycloak`, `postgres`, `redis`, `redpanda`, `meilisearch`, `traefik`, `web`, `observabilite`.

**Exemple : arrêter l'Analytique**

```powershell
docker compose stop analytique
```

→ Le conteneur `ticketrush-analytique-1` s'arrête. Pour vérifier :

```powershell
docker compose ps analytique
```

Le statut affiché doit être `Exited`. On le relance ensuite avec :

```powershell
docker compose start analytique
```

> Le comité peut aussi taper `docker stop ticketrush-analytique-1` : c'est équivalent.

### 3.2 Ce qu'il faut faire selon la panne demandée

#### 🔴 « Coupez le prestataire de paiement » (scénario D-1, ADR 005 et 003)

**[T1]**

```powershell
docker compose stop faux-paiement
```

**[Montrer dans Grafana]**
- « **Paiements par résultat** » : les paiements passent en échec, puis en refus immédiat quand le disjoncteur s'ouvre ;
- « **Billets émis / minute** » : tombe à 0 ;
- « **Entrée file** » et « **Acheteurs en attente** » : **continuent normalement** ;
- « **Survente** » : **toujours 0**.

> « Le prestataire ne répond plus. Le Cœur attend 2 secondes au maximum, réessaie avec un délai croissant, puis le **disjoncteur s'ouvre** au-delà de 50 % d'échecs. À partir de là, le Cœur répond tout de suite "paiement indisponible", sans même appeler le prestataire. La file et la réservation continuent. **Aucun billet n'est émis sans paiement accepté.** Les places bloquées mais non payées se libéreront d'elles-mêmes **au bout de 10 minutes**. »

**[Après environ 30 s — T1]**

```powershell
docker compose start faux-paiement
```

> « Le prestataire revient. Au bout de 30 s, le disjoncteur laisse passer **un seul appel d'essai**. S'il réussit, il se referme, et les billets repartent. Les acheteurs virtuels réessaient avec **la même clé d'idempotence** : impossible d'être débité deux fois. »

**Variante, si le comité veut un prestataire « instable » plutôt qu'arrêté** (50 % de réponses 503) :

```powershell
$env:PAIEMENT_TAUX_INDISPONIBILITE="0.5"; docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d faux-paiement
```

Pour revenir à la normale :

```powershell
$env:PAIEMENT_TAUX_INDISPONIBILITE="0"; docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d faux-paiement
```

> ⚠️ Le faux prestataire garde ses paiements **en mémoire** (dette D-013) : un arrêt les efface, comme un prestataire externe qu'on aurait redémarré. Le contrôle de fin de test signale les éventuels **paiements à rembourser** (paiement accepté mais place perdue, dette D-018). Il faut savoir l'expliquer.

#### 🟠 « Arrêtez l'Analytique » (scénario D-2)

```powershell
docker compose stop analytique
```

> « Le tableau de bord en direct de l'organisateur se fige [onglet 4], mais **la vente continue sans aucune erreur** [Grafana]. Les événements s'accumulent dans Redpanda. »

**[Montrer]** onglet 4 (figé) · onglet 5 : « Parcours · 99,9 % sans 5xx » reste vert, « Fraîcheur analytique » se dégrade · onglet 7 : l'alerte « Fraîcheur de l'analytique » passe en attente (*Pending*) puis se déclenche si la panne dure.

```powershell
docker compose start analytique
```

> « Au redémarrage, l'Analytique reprend à sa dernière position validée et **rattrape** les événements, sans compter deux fois, grâce à l'idempotence. Objectif : moins de 5 minutes. »

#### 🟠 « Arrêtez la File d'attente » (scénarios D-5 et O-2, déjà vécu dans le post-mortem du 13/12)

```powershell
docker compose stop file-attente
```

> « Les nouveaux acheteurs reçoivent un **503 propre**, grâce aux routes de secours de Traefik, et pas un 404 trompeur. Le SLO d'entrée consomme son budget, et l'**alerte critique** se déclenche en moins de 2 minutes (O-2). Les acheteurs **déjà admis** continuent de réserver : le Cœur vérifie leur jeton en local. »

**[Montrer]** onglet 3 (salle d'attente) : message d'indisponibilité au lieu d'une page cassée · onglet 5 : « Entrée file » passe au rouge, « Acheteurs en attente » se fige · onglet 7 : alerte **« Entrée dans la file : budget consommé 14 fois trop vite (critique) »** → *Pending* puis *Firing*. Preuve écrite du même cas : `docs/postmortems/2026-12-13-file-arretee.md`.

```powershell
docker compose start file-attente
```

> « **Aucune position n'est perdue** : la file est dans Redis, pas dans le service. Et en mode test de charge, les clés de signature sont fixes : les jetons déjà remis restent valides. »

> ⚠️ Avec une seule instance, les admissions s'arrêtent pendant la panne. Le scénario D-5 suppose **2 instances**. Pour le montrer, avant le test : `docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d --scale file-attente=2`. [À répéter avant de le proposer.]

#### 🟠 « Arrêtez Keycloak » (scénario D-4)

```powershell
docker compose stop keycloak
```

> « Les acheteurs déjà connectés continuent, car les jetons sont vérifiés localement avec les clés en cache. Seules les **nouvelles connexions** échouent. Le Cœur garde aussi en cache son jeton de service pour le paiement. »

```powershell
docker compose start keycloak
```

> ⚠️ En mode test de charge, les acheteurs virtuels n'utilisent pas Keycloak : la démonstration convaincante se fait plutôt **en partie A** (navigateur, `acheteur1` déjà connecté, puis Keycloak arrêté → la salle d'attente fonctionne toujours, mais une nouvelle connexion échoue).
>
> **[Montrer]** onglet 3 (`acheteur1`, déjà connecté) : la salle d'attente et la réservation marchent · une **nouvelle fenêtre privée** sur http://localhost:8000/vente/7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50 → « Se connecter » échoue.

#### 🔴 « Arrêtez PostgreSQL »

```powershell
docker compose stop postgres
```

> « Là, **la vente s'arrête**, et c'est un choix : pour une billetterie, on préfère ne plus vendre que vendre deux fois. C'est notre compromis entre cohérence et disponibilité, assumé dans la dette D-003. Les acheteurs restent dans la file, sans perdre leur position, puisqu'elle est dans Redis. La recherche continue, car elle passe par Meilisearch. Au redémarrage, aucune place n'a été vendue deux fois. »

**[Montrer]** onglet 1 : une recherche « électrons » **répond toujours** · onglet 5 : « Réservation » et « Parcours » passent au rouge ; les panneaux de survente affichent « No data » (ils lisent PostgreSQL, c'est normal) puis **0** au redémarrage · T2 : `tests/charge/verifier-survente.sh` après le redémarrage.

```powershell
docker compose start postgres
```

#### 🔴 « Redémarrez Redis » (scénario D-6, l'un des 4 scénarios les plus critiques)

```powershell
docker compose restart redis
```

> « Redis porte la file. Grâce à sa persistance AOF, au plus 1 seconde d'entrées est perdue, et les admissions reprennent en moins de 30 s. Pendant la coupure, le contrôle anti-rejeu **échoue de façon sûre** : le blocage répond 503 plutôt que d'accepter un jeton sans vérification. »

**[Montrer]** onglet 5 : « Acheteurs en attente » chute un instant puis **revient au même niveau** (positions conservées), « Admissions / s » repart en moins de 30 s, « Blocages par réponse » montre quelques 503 pendant la coupure.

#### 🔴 « Arrêtez le Cœur »

```powershell
docker compose stop coeur
```

> « Avec une seule instance, la réservation s'arrête : les routes de secours répondent 503. La file continue de faire attendre les acheteurs. Le scénario D-8 prévoit plusieurs instances du Cœur. Le zéro survente ne dépend pas de l'instance, puisqu'il est garanti dans PostgreSQL. »

**[Montrer]** onglet 5 : « Acheteurs en attente » continue (la File tourne), « Réservation » au rouge · onglet 7 : alertes « Réservation » et « Parcours d'achat disponible » · onglet 6 : la ligne `coeur` disparaît du débit par service.

```powershell
docker compose start coeur
```

### 3.3 Si quelque chose ne redémarre pas

```powershell
docker compose ps
```

```powershell
docker compose logs --tail 50 <nom-du-service>
```

En dernier recours, repartir de l'état d'origine (mode test de charge) :

```powershell
docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d --wait
```

> « Pendant que ça redémarre : c'est exactement ce qu'on fait en exploitation. On regarde l'état de santé, puis les journaux, et la trace correspondante est dans Grafana. »
>
> [Onglet 6 : panneau « Avertissements et erreurs » → cliquer sur un `trace_id` pour ouvrir la trace en échec.]

---

## 4. Retour au mode normal (après la démo)

```powershell
docker compose up -d --wait
```

Cette commande remet la File et le Cœur sur Keycloak, au lieu de l'identité de test.

---

## 5. Antisèche : quoi ouvrir selon la question du comité

### 5.1 Dans le navigateur

| Question du comité | URL / onglet | Quoi cliquer, quoi dire |
|---|---|---|
| « Montrez-nous une trace distribuée » (ADR 017) | Onglet 6 http://localhost:3000/d/ticketrush-services | Panneau « Journaux » → cliquer un `trace_id`. Ou http://localhost:3000/explore → source **Tempo** → *Search* → *Service name* = `coeur` → ouvrir une trace `POST /evenements/:id/blocages`. |
| « Et les journaux ? » | http://localhost:3000/explore → source **Loki** | Requête `{service_name="coeur"}` : logs JSON avec `trace_id`. |
| « Et les métriques brutes ? » | http://localhost:3000/explore → source **Prometheus** | Les métriques RED de chaque service et de Traefik (par routeur). |
| « Où sont vos SLO et budgets d'erreur ? » (ADR 018) | Onglet 5, rangée « SLO de la vente » | Définition écrite : `docs/exploitation/slo.md`. |
| « Quelles alertes ? » (O-2) | Onglet 7 http://localhost:3000/alerting/list | Deux niveaux par SLO (14× critique, 6× avertissement) + l'alerte « Invariant zéro survente ». Doc : `docs/exploitation/alertes.md`. |
| « Prouvez l'isolation entre organisateurs » (ADR 016, Row-Level Security) | Onglet 8 http://localhost:8000/organisateur | Connecté en `alpha.admin` : on voit la vente des Électrons Libres. Se déconnecter → `beta.admin` / `ticketrush-dev` : **la vente d'Alpha n'apparaît pas**, ni dans « Vos événements », ni dans le journal d'audit. |
| « Et les rôles ? » | Onglet 8, en `beta.lecteur` ou `alpha.gestion` | Le lecteur consulte seulement : créer un événement lui est refusé (403) ; le gestionnaire gère événements et tarifs (ADR 016). |
| « Le journal d'audit ? » | Onglet 8, section « Journal d'audit » | Chaque création, publication et changement de prix, avec son auteur. |
| « La recherche ne touche pas la base ? » (CQRS, ADR 014) | http://localhost:8000/api/catalogue/recherche?q=electrons | JSON servi par Meilisearch. Index visible sur http://localhost:7700 (clé `ticketrush_dev_meili_cle_maitre`). |
| « Le Cœur est-il en bonne santé ? » | http://localhost:8000/api/sante | Point de santé utilisé par le Compose (`--wait`). |
| « Montrez Keycloak » (ADR 010) | http://localhost:8000/auth/admin/ → `admin` / `admin_dev` → royaume **ticketrush** | *Clients* : `ticketrush-web` (PKCE), `ticketrush-coeur` (compte de service) ; *Realm roles* : les rôles organisateurs. |

> ⚠️ À vérifier pendant la répétition : le mini-tableau de bord de Meilisearch (port 7700) et le chemin exact de la console Keycloak.

### 5.2 Dans le dépôt (VS Code ou GitHub)

| Question du comité | Fichier |
|---|---|
| Rapport du test de charge | `docs/rapports/` (rapport du jour de la répétition, et `2026-12-15-charge-2000.md`) |
| Contrôle SQL de survente | `tests/charge/controle-survente.sql` |
| Post-mortem d'un incident | `docs/postmortems/2026-12-13-file-arretee.md` |
| Liste des ADR | `docs/adr/liste-adr.md` |
| Scénarios de qualité et arbre d'utilité | `docs/arc42/10-exigences-qualite.md` |
| Event Storming, carte de contexte | `docs/domaine/event-storming.md`, `docs/domaine/carte-de-contexte.md` |
| Diagrammes C4 « en code » | `docs/architecture/workspace.dsl` |
| Registre de la dette | `docs/dette-technique.md` |
| Contrats entre services | `packages/contrats/openapi/`, `packages/contrats/asyncapi/` |
| Fonctions de fitness et CI | `.github/workflows/ci.yml`, `.dependency-cruiser.cjs`, seuils k6 dans `tests/charge/` |
| Dashboards et alertes « en code » | `infra/observabilite/grafana/` |

---

## 6. Checklist de répétition

- [ ] k6 installé, jetons générés (`generer.mjs 50000`).
- [ ] Test complet à 50 000 fait au moins une fois, sur **cet** ordinateur, avec un rapport écrit dans `docs/rapports/`.
- [ ] Chaque panne de la partie 3 répétée au moins une fois, en notant ce qui s'affiche **vraiment** dans Grafana.
- [ ] Vérifié le **moyen de paiement** à choisir dans la page de réservation (partie A.5).
- [ ] `docker compose down -v` puis `up -d --wait` fait **juste avant** la soutenance, pour avoir une vente neuve.
- [ ] Portfolio arrêté (port 3000 libre pour Grafana).
- [ ] Les 8 onglets du §0.3 ouverts et testés ; chaque URL de l'antisèche (§5.1) ouverte une fois.
- [ ] Isolation vérifiée en `beta.admin` : la vente d'Alpha n'apparaît pas.
- [ ] Les deux membres savent lancer **toutes** les commandes, pas seulement celles de leur piste.
