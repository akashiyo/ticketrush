# 10. Exigences de qualité

> Chaque scénario suit le format en six parties du cours (source, stimulus, artefact, environnement,
> réponse, mesure) et devient un **critère d'acceptation** de l'architecture. Les identifiants sont
> ceux cités par les ADR.
>
> Les valeurs marquées **(proposé)** sont nouvelles par rapport à la liste provisoire de
> `docs/adr/liste-adr.md` : à valider à deux. Le résultat mesuré de chaque scénario sera ajouté
> après le test de charge complet (jalon 3), avec un lien vers le rapport.

## 10.1 Arbre d'utilité

Priorité = (importance métier, difficulté technique), H / M / L. Les scénarios **(H, H)** pilotent
l'architecture.

```
Utilité
├── Cohérence
│   ├── Stock de places ............ C-1  zéro survente, 50 000 acheteurs / 5 000 places ....... (H, H)
│   └── File d'attente ............. C-2  0 acheteur perdu ni admis deux fois ................. (H, M)
├── Performance
│   ├── Entrée dans la file ........ P-1  position reçue en < 2 s au p99 à l'ouverture .......... (H, H)
│   ├── Réservation ................ P-2  blocage confirmé ou refusé en < 500 ms au p99 ......... (H, M)
│   ├── Recherche .................. P-3  < 300 ms au p99, sans dégrader la réservation ......... (M, M)
│   ├── Dashboard en direct ........ P-4  95 % des ventes visibles en < 5 s ..................... (M, M)
│   ├── Suivi de position .......... P-5  p99 < 2 s, ≤ 3 500 req/s pour 50 000 acheteurs ........ (H, M)
│   └── Débit d'admission .......... P-6  débit mesuré à ± 10 % du débit réglé .................. (H, M)
├── Équité
│   ├── Ordre d'admission .......... E-1  100 % des admissions dans l'ordre de la file .......... (H, M)
│   └── Attente annoncée ........... E-2  90 % des attentes réelles à ± 25 % de l'estimation ..... (M, L)
├── Disponibilité
│   ├── Prestataire en panne ....... D-1  la vente continue, 0 billet sans paiement ............ (H, H)
│   ├── Service arrêté ............. D-2  Analytique coupée : 0 erreur d'achat, rattrapage < 5 min (H, M)
│   ├── Parcours d'achat ........... D-3  99,9 % des requêtes sans erreur serveur sur la vente ... (H, M)
│   ├── Identité en panne .......... D-4  Keycloak arrêté 5 min : 0 erreur pour les connectés ... (H, M)
│   ├── Instance de la File ........ D-5  admissions reprises en ≤ 10 s .......................... (H, M)
│   ├── Redis redémarré ............ D-6  ≤ 1 s d'entrées perdues, admissions reprises ≤ 30 s .... (H, H)
│   ├── Observabilité en panne ..... D-7  0 erreur d'achat, p99 dégradé de moins de 10 % ....... (M, L)
│   └── Instance du Cœur ........... D-8  ≤ 0,1 % d'erreurs à la bascule, 0 blocage perdu ....... (H, M)
├── Sécurité
│   ├── Robots ..................... S-1  100 % des clients sans preuve de travail refusés ....... (H, M)
│   ├── Jetons d'accès ............. S-2  100 % des jetons falsifiés, expirés, rejoués refusés .... (H, M)
│   ├── Isolation des organisateurs  S-3  0 ligne d'un autre organisateur, testé en CI .......... (H, M)
│   ├── Traçabilité ................ S-4  100 % des modifications du back-office auditées ....... (M, L)
│   ├── Accès en double ............ S-5  0 compte avec deux positions ou deux jetons ........... (H, M)
│   ├── Compte obligatoire ......... S-6  100 % des requêtes sans jeton valide refusées (401) .... (H, L)
│   └── Inscription organisateur ... S-7  0 accès à une organisation existante par l'inscription (H, M)
├── Observabilité
│   ├── Diagnostic ................. O-1  trace complète d'une réservation lente en < 1 min ..... (M, M)
│   └── Alerte sur SLO ............. O-2  alerte critique en ≤ 2 min après le début d'une panne . (M, M)
└── Maintenabilité
    ├── Extension .................. M-1  nouveau consommateur : 0 modification du producteur ... (M, L)
    ├── Démarrage .................. M-2  plateforme complète en 1 commande, < 5 min ............ (M, L)
    └── Frontières des modules ..... M-3  import interdit entre modules : CI rouge à 100 % ....... (M, L)
```

**29 scénarios**, dont les 4 catégories exigées par le sujet pour la mise en vente : charge
(P-1 à P-6), cohérence (C-1, C-2), disponibilité (D-1 à D-8), sécurité (S-1 à S-6).

Les **4 scénarios (H, H)** pilotent l'architecture :

| Scénario | Pourquoi il est difficile                                                      | Décisions qu'il impose            |
| -------- | ------------------------------------------------------------------------------ | --------------------------------- |
| C-1      | Concurrence massive sur les mêmes lignes ; aucune erreur tolérée               | ADR 003, 004 ; Cœur en un bloc (001) |
| P-1      | 50 000 arrivées dans la première minute, sans toucher la base du stock         | ADR 008, 009, 013 ; File à part (001) |
| D-1      | Seul appel synchrone vers l'extérieur, au milieu d'une transaction d'achat     | ADR 005 (délai, retries, disjoncteur), 003 (expiration) |
| D-6      | Redis porte la file : sa perte arrête les admissions (dette D-001)             | ADR 008 (persistance AOF)          |

Les scénarios **P-5, P-6, C-2, E-2, D-4 à D-7, S-5, S-6 et O-2** viennent de la proposition de P2
([`../qualite/scenarios-p2.md`](../qualite/scenarios-p2.md), 26/11/2026), reprise telle quelle
avec ses identifiants et ses priorités. **D-8** répond à la question Q3 pour le Cœur.

## 10.2 Scénarios de qualité

### C-1 — Cohérence : zéro survente

| Partie        | Contenu                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Source        | 50 000 acheteurs virtuels admis (test k6)                                                                |
| Stimulus      | Tentent en concurrence de bloquer puis de payer des places, souvent les mêmes                            |
| Artefact      | Cœur, module Réservation, et la base PostgreSQL                                                          |
| Environnement | Ouverture d'une vente de 5 000 places, pic de charge, plusieurs instances du Cœur                         |
| Réponse       | Chaque place est attribuée à un seul acheteur ; les autres reçoivent immédiatement « place déjà prise » (409) |
| Mesure        | **0** couple (événement, place) avec plus d'un billet ; **≤ 5 000** billets émis                          |

Vérifié par : les deux requêtes SQL de l'ADR 003 lancées automatiquement à la fin du test k6, et le
contrôle continu pendant la vente : jauge `ticketrush_reservation_violations_stock`, mêmes règles,
toujours à 0 (invariant, ADR 018). Décisions : ADR 003, 004, 008.

### C-2 — Cohérence : aucun acheteur perdu ni admis deux fois

| Partie        | Contenu                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Source        | Worker d'admission, éventuellement deux instances de la File en concurrence                               |
| Stimulus      | Admet les premiers de la file ; une instance est arrêtée au milieu d'un tour d'admission                  |
| Artefact      | File d'attente (worker, verrou), Redis (transaction d'admission)                                          |
| Environnement | Pleine vente, sous charge                                                                                 |
| Réponse       | Un acheteur n'est retiré de la file que si son admission est enregistrée dans la même transaction         |
| Mesure        | À la fin de la vente : acheteurs entrés = en attente + admis, **0** écart ; **0** acheteur avec deux jetons d'admission pour la même vente |

Vérifié par : comptage dans Redis à la fin du test de charge (positions restantes, admissions
enregistrées) comparé au nombre d'entrées réussies vu par k6. Décisions : ADR 008, 011.

### P-1 — Performance : entrée dans la file à l'ouverture

| Partie        | Contenu                                                                            |
| ------------- | ---------------------------------------------------------------------------------- |
| Source        | Acheteurs connectés                                                                |
| Stimulus      | Demandent leur entrée dans la file dans la première minute de l'ouverture          |
| Artefact      | Point d'entrée (Traefik) et service File d'attente                                 |
| Environnement | Ouverture d'une vente de 5 000 places : 50 000 acheteurs virtuels (test de charge du sujet) |
| Réponse       | Chaque acheteur reçoit sa position et un temps d'attente estimé                    |
| Mesure        | Réponse en **< 2 s au p99**, **0** erreur 5xx                                      |

Vérifié par : seuils k6 du test de charge (50 000 acheteurs virtuels, 5 000 places) ; SLO « Entrée
dans la file » (ADR 018). Décisions : ADR 001, 008, 009, 013.

### P-2 — Performance : réservation au pic

| Partie        | Contenu                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| Source        | Acheteur admis, porteur d'un jeton d'accès valide                                           |
| Stimulus      | Demande le blocage d'une place                                                              |
| Artefact      | Cœur, module Réservation                                                                    |
| Environnement | Pic de la vente, au débit d'admission réglé par la file (par exemple 200 acheteurs/s)       |
| Réponse       | Place bloquée 10 minutes pour lui, ou refus immédiat si elle est prise                      |
| Mesure        | Réponse (obtenue ou refusée) en **< 500 ms au p99**, **0** erreur 5xx                       |

Vérifié par : seuils k6 ; SLO « Réservation » (ADR 018). Décisions : ADR 003, 008.

### P-3 — Performance : recherche pendant la vente

| Partie        | Contenu                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| Source        | Acheteurs                                                                                   |
| Stimulus      | Recherchent leur événement par date, lieu ou artiste, avant d'entrer dans la file           |
| Artefact      | Catalogue : modèle de lecture (Meilisearch) et cache                                        |
| Environnement | Test de charge du sujet (50 000 acheteurs virtuels, 5 000 places) : chaque acheteur fait au moins une recherche avant d'entrer dans la file, pendant que les acheteurs déjà admis réservent |
| Réponse       | Résultats renvoyés sans solliciter la base qui protège le stock                             |
| Mesure        | Recherche en **< 300 ms au p99** ; p99 de la réservation dégradé de **moins de 10 %**        |

Vérifié par : test k6 avec et sans trafic de recherche ; SLO « Recherche » (ADR 018).
Décisions : ADR 014, 015.

### P-4 — Performance : fraîcheur du dashboard en direct (proposé)

| Partie        | Contenu                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| Source        | Organisateur qui suit sa vente                                                              |
| Stimulus      | Un billet est émis (événement `BilletEmis`)                                                 |
| Artefact      | Outbox du Cœur, Redpanda, Analytique, dashboard en direct (SSE)                             |
| Environnement | Pic de la vente, fonctionnement normal (l'Analytique n'est pas arrêtée)                     |
| Réponse       | La vente apparaît dans le dashboard de l'organisateur                                       |
| Mesure        | **95 %** des ventes visibles dans le dashboard en **< 5 s**                                  |

Ne pas confondre avec D-2 : D-2 mesure le **rattrapage** après un arrêt de l'Analytique (< 5 min),
P-4 la **fraîcheur** en fonctionnement normal (< 5 s).

Vérifié par : SLO « Fraîcheur de l'analytique » (ADR 018), écart entre l'heure d'émission du billet et
son arrivée dans les agrégats. Décisions : ADR 006, 007, 019.

### P-5 — Charge : suivi de position par les acheteurs en attente

| Partie        | Contenu                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| Source        | 50 000 acheteurs virtuels connectés, déjà dans la file                                                       |
| Stimulus      | Interrogent leur position à l'intervalle fixé par le serveur (20 à 30 s loin de l'admission, 2 à 5 s près)   |
| Artefact      | Point d'entrée (Traefik), File d'attente, Redis                                                              |
| Environnement | Vente ouverte, 50 000 acheteurs en attente, admissions en cours (test de charge du sujet)                     |
| Réponse       | Chaque acheteur reçoit sa position, son attente estimée et le délai avant son prochain appel                  |
| Mesure        | Réponse en **< 2 s au p99** ; **0** erreur 5xx ; charge totale **≤ 3 500 requêtes/s**, soit en moyenne au plus un appel toutes les 15 s par acheteur |

Vérifié par : seuils k6 et métrique `http_server_request_duration_seconds` de la route
`/files/:evenementId/position` (Grafana). La charge totale vérifie l'estimation de l'ADR 009.
Décisions : ADR 008, 009, 013.

### P-6 — Charge : admission au débit réglé

| Partie        | Contenu                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Source        | Worker d'admission de la File d'attente                                                         |
| Stimulus      | Admet les premiers de la file chaque seconde ; l'exploitant change le débit pendant la vente    |
| Artefact      | File d'attente (worker d'admission), Redis                                                      |
| Environnement | File de 50 000 acheteurs, débit réglé à 200 acheteurs/s (valeur d'exemple de l'ADR 008)         |
| Réponse       | Le Cœur reçoit un flux d'acheteurs admis lissé au débit réglé, jamais la foule entière          |
| Mesure        | Débit mesuré à **± 10 %** du débit réglé, sur chaque minute ; nouveau débit appliqué en **≤ 2 s** |

Ce scénario conditionne P-2 : la réservation tient son p99 parce que la file ne lui envoie jamais
plus que le débit réglé.

Vérifié par : métrique `ticketrush_file_admissions_total` (taux par minute, Grafana) pendant le test
de charge, avec un changement de débit en cours de test. Décisions : ADR 008.

### E-1 — Équité : ordre d'admission

| Partie        | Contenu                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Source        | Acheteurs arrivés avant l'ouverture (salle d'attente) et après                                                   |
| Stimulus      | La vente ouvre                                                                                                   |
| Artefact      | Service File d'attente (worker d'admission)                                                                      |
| Environnement | Ouverture de la vente                                                                                            |
| Réponse       | Ordre tiré au sort pour ceux arrivés avant l'ouverture, ordre d'arrivée ensuite                                  |
| Mesure        | **100 %** des admissions dans l'ordre de la file                                                                 |

L'accès en double (« une seule position par compte ») est désormais mesuré par S-5.

Vérifié par : comparaison du journal des admissions avec les scores de la file à la fin du test.
Décisions : ADR 008, 012.

### E-2 — Équité : temps d'attente annoncé fiable

| Partie        | Contenu                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------- |
| Source        | Acheteur en attente                                                                                 |
| Stimulus      | Lit le temps d'attente estimé affiché par la salle d'attente                                        |
| Artefact      | File d'attente (estimation = position ÷ débit d'admission)                                          |
| Environnement | Débit d'admission constant, test de charge                                                          |
| Réponse       | L'estimation affichée correspond à l'attente réelle                                                 |
| Mesure        | Pour **90 %** des acheteurs, attente réelle à **± 25 %** de l'estimation lue à l'entrée (proposé)   |

L'ADR 008 présente l'attente comme une **estimation** : elle devient fausse si le débit change. La
mesure ne vaut donc qu'à débit constant.

Vérifié par : k6 enregistre l'estimation reçue à l'entrée et l'heure réelle de l'admission.
Décisions : ADR 008, 009.

### D-1 — Disponibilité : le prestataire de paiement tombe

| Partie        | Contenu                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Source        | Le comité (panne injectée)                                                                                                               |
| Stimulus      | Le prestataire de paiement ne répond plus, ou répond au-delà de 2 s                                                                     |
| Artefact      | Cœur (adaptateur de paiement) et prestataire                                                                                             |
| Environnement | Pleine vente, sous charge                                                                                                                |
| Réponse       | Le disjoncteur s'ouvre : le Cœur répond « paiement indisponible » ; la file et la réservation continuent ; les places non payées sont libérées à l'expiration du blocage |
| Mesure        | **0** billet émis sans paiement accepté ; **100 %** des places bloquées non payées de nouveau réservables **≤ 10 min** ; **0** erreur 5xx sur l'entrée dans la file ; disjoncteur ouvert : réponse en **< 100 ms** **(proposé)** |

Vérifié par : test de résilience (prestataire coupé pendant le test k6) et requête SQL billets / paiements
acceptés. Décisions : ADR 003, 005.

### D-2 — Disponibilité : un service est arrêté

| Partie        | Contenu                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Source        | Le comité                                                                                                |
| Stimulus      | Arrête le service Analytique en pleine vente, puis le relance                                            |
| Artefact      | Analytique, Outbox du Cœur, Redpanda                                                                     |
| Environnement | Pleine vente, sous charge                                                                                |
| Réponse       | La vente continue ; les événements attendent dans Redpanda ; l'Analytique les rattrape à son redémarrage |
| Mesure        | **0** erreur côté achat ; **0** événement perdu ; rattrapage **< 5 min** après le redémarrage             |

Vérifié par : comparaison du nombre de `BilletEmis` dans l'Outbox et dans les agrégats de l'Analytique.
Décisions : ADR 001, 005, 006, 007, 019.

### D-3 — Disponibilité : parcours d'achat pendant toute une vente (proposé)

| Partie        | Contenu                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| Source        | Acheteurs                                                                                                 |
| Stimulus      | Utilisent le parcours d'achat : entrée et position dans la file, réservation, paiement                     |
| Artefact      | Point d'entrée (Traefik), File d'attente, Cœur                                                            |
| Environnement | Toute la durée d'une mise en vente, de l'ouverture à la fin des admissions, pannes comprises              |
| Réponse       | Les requêtes aboutissent, ou sont refusées proprement (place prise, débit dépassé, paiement indisponible)  |
| Mesure        | **99,9 %** des requêtes du parcours d'achat sans erreur serveur (5xx)                                     |

D-1 et D-2 fixent **0 erreur** pendant une panne précise, injectée et vérifiée par le test de
résilience. D-3 fixe l'objectif sur **toute** la vente : c'est lui que mesure le SLO « Parcours
d'achat disponible » de l'ADR 018, avec son budget d'erreur de 0,1 %.

Vérifié par : SLO « Parcours d'achat disponible » (ADR 018) ; taux de 5xx du rapport de charge.
Décisions : ADR 001, 005, 013, 018.

### D-4 — Disponibilité : Keycloak arrêté pendant la vente

| Partie        | Contenu                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| Source        | Le comité (panne injectée)                                                                                  |
| Stimulus      | Arrête Keycloak pendant **5 minutes** en pleine vente (`docker compose stop keycloak`), puis le relance     |
| Artefact      | File d'attente et Cœur (vérification locale des jetons), Keycloak                                           |
| Environnement | Pleine vente ; les acheteurs se sont connectés avant l'ouverture (ADR 010)                                  |
| Réponse       | Les acheteurs déjà connectés continuent : entrée, position, réservation. Seules les nouvelles connexions échouent, avec un message clair |
| Mesure        | **0** erreur 5xx et **0** refus 401 injustifié pour les acheteurs connectés pendant la coupure ; nouvelles connexions de nouveau possibles **≤ 1 min** après la relance |

Durée limitée à 5 minutes : les clés publiques de Keycloak sont gardées en cache 10 minutes par
défaut (dette D-029). Le paiement est aussi concerné : le Cœur obtient un jeton de service auprès
de Keycloak pour appeler le prestataire (ADR 010), gardé en cache jusqu'à son expiration.

Vérifié par : test de résilience pendant le test k6, avec des jetons obtenus avant la coupure.
Décisions : ADR 010, 011.

### D-5 — Disponibilité : une instance de la File d'attente arrêtée

| Partie        | Contenu                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Source        | Le comité (panne injectée)                                                                           |
| Stimulus      | Arrête l'une des instances de la File, dont celle qui détient le verrou d'admission                  |
| Artefact      | File d'attente (instances sans état, verrou du worker), Traefik                                      |
| Environnement | Pleine vente, File lancée en **2 instances** ou plus (`--scale file-attente=2`, secrets fournis : dette D-015) |
| Réponse       | Traefik envoie les requêtes à l'instance restante ; elle reprend le verrou et les admissions          |
| Mesure        | Admissions reprises en **≤ 10 s** ; **0** position perdue ; **≤ 0,1 %** de requêtes en erreur pendant la bascule (budget de D-3) |

Vérifié par : test de résilience (`docker compose stop` d'une instance) et métrique
`ticketrush_file_admissions_total`. Le seuil de 10 s est celui de la dette D-002. Décisions : ADR
008, 009, 013.

### D-6 — Disponibilité : Redis redémarré pendant la vente

| Partie        | Contenu                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| Source        | Le comité (panne injectée)                                                                                  |
| Stimulus      | Redémarre Redis en pleine vente (`docker compose restart redis`)                                            |
| Artefact      | Redis (persistance AOF), File d'attente                                                                     |
| Environnement | Pleine vente, file non vide                                                                                 |
| Réponse       | Pendant la coupure, la File répond vite par une erreur claire au lieu de bloquer ; au retour, la file est restaurée depuis l'AOF et les admissions reprennent |
| Mesure        | Entrées perdues limitées à **≤ 1 s** avant la coupure (AOF chaque seconde) ; **100 %** des positions plus anciennes conservées, dans le même ordre ; réponse d'erreur en **< 1 s** pendant la coupure ; admissions reprises **≤ 30 s** après le retour de Redis |

Redis est un point de défaillance unique en local (dette D-001) : ce scénario mesure ce que la
persistance protège, pas une haute disponibilité. Côté Cœur, le cache des fiches se replie sur
PostgreSQL (ADR 015) ; la décision de vente ne lit jamais Redis (ADR 003).

Vérifié par : test de résilience, positions relevées avant et après le redémarrage. Décisions : ADR
008.

### D-7 — Disponibilité : observabilité arrêtée pendant la vente

| Partie        | Contenu                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Source        | Panne de l'outillage d'exploitation                                                              |
| Stimulus      | Le conteneur d'observabilité (Collector, Prometheus, Tempo, Loki, Grafana) s'arrête              |
| Artefact      | Tous les services instrumentés (SDK OpenTelemetry)                                               |
| Environnement | Pleine vente, sous charge                                                                        |
| Réponse       | La vente continue ; la télémétrie de la période est abandonnée, jamais mise en attente           |
| Mesure        | **0** erreur côté achat ; p99 de l'entrée dans la file dégradé de **moins de 10 %**              |

Déjà observé hors charge le 25/11/2026 : observabilité arrêtée, 10 requêtes sur 10 servies, aucune
erreur des SDK. Reste à le mesurer sous charge.

Vérifié par : test de résilience (`docker compose stop observabilite`) et seuils k6. Décisions :
ADR 017.

### D-8 — Disponibilité : une instance du Cœur arrêtée **(proposé)**

| Partie        | Contenu                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| Source        | Le comité (panne injectée)                                                                                   |
| Stimulus      | Arrête l'une des instances du Cœur en pleine vente (`docker compose stop` d'une instance, ou `kill`)          |
| Artefact      | Cœur (instances sans état), PostgreSQL, Traefik                                                              |
| Environnement | Pleine vente, sous charge, Cœur lancé en **2 instances** (`--scale coeur=2`)                                 |
| Réponse       | Traefik envoie les requêtes à l'instance restante. Les blocages et réservations, écrits dans PostgreSQL, restent valables ; l'instance restante reprend le relais de l'Outbox et la libération des places expirées (SKIP LOCKED) |
| Mesure        | **≤ 0,1 %** de requêtes du parcours d'achat en erreur pendant la bascule (budget de D-3) ; **0** blocage ni billet perdu ; **0** survente ; événements de l'Outbox publiés de nouveau en **≤ 5 s** |

Ce qui rend le Cœur remplaçable à chaud : aucun état de vente en mémoire (ADR 003 : PostgreSQL seule
source de vérité), tâches de fond partagées par `FOR UPDATE SKIP LOCKED` (ADR 007), paiement
idempotent (une nouvelle tentative du navigateur sur l'autre instance ne débite pas deux fois,
ADR 005). Ce qui est perdu : le disjoncteur et les caches en mémoire de l'instance arrêtée, qui se
reconstruisent.

Vérifié par : test de résilience pendant le test k6, puis contrôle SQL de survente ; métrique
`ticketrush_reservation_violations_stock` à 0 tout au long. Décisions : ADR 001, 003, 005, 007.

### S-1 — Sécurité : robots

| Partie        | Contenu                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| Source        | Client automatisé                                                                 |
| Stimulus      | Demande l'entrée dans la file sans preuve de travail valide, ou au-delà du débit  |
| Artefact      | Point d'entrée (Traefik) et service File d'attente                                |
| Environnement | Avant et pendant l'ouverture                                                      |
| Réponse       | Requête refusée avant toute création de position                                  |
| Mesure        | **100 %** des requêtes refusées ; **0** position créée ; au-delà de **2 requêtes/s par adresse IP** (rafale de 5) sur l'entrée et le défi, **100 %** des requêtes excédentaires reçoivent **429** avant d'atteindre la File |

Vérifié par : test automatisé avec défi absent, invalide ou réutilisé. Décisions : ADR 012, 013.

### S-2 — Sécurité : jetons d'accès à la vente

| Partie        | Contenu                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Source        | Attaquant ou acheteur malhonnête                                                                     |
| Stimulus      | Présente au Cœur un jeton falsifié, expiré, déjà utilisé, émis pour un autre acheteur (`sub`) ou pour une autre vente (`evt`) |
| Artefact      | Cœur (vérification du jeton d'admission)                                                             |
| Environnement | Pic de la vente                                                                                      |
| Réponse       | Réservation refusée                                                                                  |
| Mesure        | **100 %** des jetons refusés ; signature vérifiée en **< 5 ms** sans appel réseau ; rejeu détecté par **un seul** appel Redis |

Vérifié par : tests unitaires et d'intégration sur chaque cas — signature, émetteur, audience,
acheteur, vente, expiration (vérificateur du Cœur) ; rejeu refusé et jeton rendu sur 409 (cas
d'usage) ; 50 consommations simultanées d'un même jeton sur un vrai Redis → une seule réussit.
Décisions : ADR 011.

### S-3 — Sécurité : isolation des organisateurs

| Partie        | Contenu                                                                               |
| ------------- | ------------------------------------------------------------------------------------- |
| Source        | Organisateur A, authentifié                                                           |
| Stimulus      | Tente de lire, modifier ou supprimer des événements, tarifs ou ventes de l'organisateur B |
| Artefact      | Cœur, module Organisateurs, et PostgreSQL (Row-Level Security)                        |
| Environnement | Fonctionnement normal                                                                 |
| Réponse       | Aucune donnée de B n'est lue ni modifiée                                              |
| Mesure        | **0** ligne lue, **0** ligne modifiée                                                 |

Vérifié par : test automatique en CI. Décisions : ADR 010, 016.

### S-4 — Sécurité : traçabilité du back-office **(proposé)**

| Partie        | Contenu                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------ |
| Source        | Gestionnaire d'un organisateur                                                             |
| Stimulus      | Modifie un tarif ou un événement                                                           |
| Artefact      | Cœur, module Organisateurs (journal d'audit)                                               |
| Environnement | Fonctionnement normal                                                                      |
| Réponse       | La modification est enregistrée dans le journal, dans la même transaction                   |
| Mesure        | **100 %** des modifications ont leur ligne d'audit (qui, quoi, quand, avant, après) ; **0** modification ou suppression possible du journal par le rôle applicatif |

Vérifié par : test automatique en CI. Décisions : ADR 016.

### S-5 — Sécurité : accès en double avec le même compte

| Partie        | Contenu                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Source        | Acheteur, ou script qui partage un compte                                                                        |
| Stimulus      | Entre dans la file depuis **10 onglets ou appareils en même temps**, puis redemande l'entrée une fois admis      |
| Artefact      | File d'attente (entrée idempotente, admission), Redis                                                            |
| Environnement | Avant et pendant l'ouverture                                                                                     |
| Réponse       | Une seule position par compte ; toutes les sessions voient la même position, puis le même jeton d'admission      |
| Mesure        | **0** compte avec deux positions dans une même file ; **0** compte avec deux jetons d'admission actifs pour une même vente ; **100 %** des entrées simultanées renvoient la même position |

Le sujet cite les **accès en double** comme une exigence du module File d'attente, d'où un scénario
à part. Le rejeu d'un jeton **déjà utilisé** pour réserver reste dans S-2.

Vérifié par : test d'intégration (entrées concurrentes, même compte) et requête Redis à la fin du
test de charge. Décisions : ADR 008, 011, 012.

### S-6 — Sécurité : compte obligatoire pour entrer dans la file

| Partie        | Contenu                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Source        | Client sans compte, ou avec un jeton invalide                                                                     |
| Stimulus      | Demande un défi, l'entrée ou sa position sans jeton Keycloak, avec un jeton expiré, d'une autre audience, ou signé par une autre clé |
| Artefact      | File d'attente (vérification locale du jeton Keycloak)                                                            |
| Environnement | Avant et pendant l'ouverture                                                                                      |
| Réponse       | Requête refusée avant tout accès à Redis                                                                          |
| Mesure        | **100 %** des requêtes refusées en **401** ; **0** position créée ; vérification locale en **< 5 ms**, sans appel à Keycloak |

C'est la troisième couche anti-robots de l'ADR 012 (« compte obligatoire »). Déjà observé le
25/11/2026 : `defi` et `position` sans jeton renvoient 401.

Vérifié par : tests d'intégration de la File (un cas par type de jeton invalide). Décisions : ADR
010, 012.

### S-7 — Sécurité : inscription d'un organisateur **(proposé)**

| Partie        | Contenu                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Source        | Personne qui crée un compte, honnête ou malveillante                                                     |
| Stimulus      | Crée son organisation, en essayant d'imposer un identifiant d'organisation, de s'inscrire deux fois ou de rejouer la demande pendant une panne de Keycloak |
| Artefact      | Cœur (module Organisateurs), Keycloak (API d'administration), PostgreSQL (RLS)                           |
| Environnement | Fonctionnement normal, puis Keycloak indisponible                                                        |
| Réponse       | Le compte devient administrateur d'une organisation **nouvelle**, la sienne ; jamais membre d'une organisation existante. Une demande rejouée aboutit à la même organisation |
| Mesure        | **0** rattachement à une organisation existante ; **0** organisation orpheline après une panne et une nouvelle tentative ; un compte déjà organisateur refusé à **100 %** (409) ; Keycloak indisponible : **503** en **≤ 2 s** par appel, sans effet sur la vente |

Vérifié par : tests du cas d'usage et de l'API (annuaire de comptes simulé, panne comprise), et
parcours réel dans le navigateur. Décision : ADR 024.

### O-1 — Observabilité : diagnostiquer une réservation lente

| Partie        | Contenu                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Source        | Exploitant                                                                                      |
| Stimulus      | Une réservation lente apparaît sur le tableau de bord de la vente                               |
| Artefact      | Toute la chaîne : point d'entrée, Cœur, PostgreSQL, prestataire de paiement, Outbox, Redpanda   |
| Environnement | Pic de la vente                                                                                 |
| Réponse       | L'exploitant retrouve la trace complète et l'étape qui ralentit                                 |
| Mesure        | Trace retrouvée dans Grafana en **< 1 min**                                                     |

Outillage en place : tableau de bord versionné « TicketRush — Services (RED) », trace Traefik → File
d'attente et Traefik → Cœur → PostgreSQL. Limite connue : la trace s'arrête à l'Outbox, la suite
asynchrone (projection, Analytique) ouvre une nouvelle trace (dette D-031).

Vérifié par : démonstration chronométrée pendant le test de charge. Décisions : ADR 017.

### O-2 — Exploitation : alerte sur le SLO pendant une panne

| Partie        | Contenu                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Source        | Le comité (panne injectée)                                                                               |
| Stimulus      | Une panne fait échouer les requêtes du parcours d'achat (par exemple la File d'attente arrêtée)          |
| Artefact      | Prometheus (règles SLO), Grafana Alerting                                                                |
| Environnement | Pleine vente                                                                                             |
| Réponse       | L'alerte critique de vitesse de consommation du budget se déclenche, puis se résout après le retour      |
| Mesure        | Alerte déclenchée en **≤ 2 min** après le début de la panne ; résolue en **≤ 5 min** après le retour ; **0** alerte critique pendant une vente sans panne |

Les fenêtres viennent de l'ADR 018 (critique : consommation 14 fois trop rapide sur 5 min **et**
sur 1 min). « 0 alerte sans panne » mesure l'absence de fausses alertes.

Vérifié par : démonstration chronométrée (panne injectée pendant le test k6). Décisions : ADR 017,
018.

### M-1 — Évolutivité : nouveau consommateur d'événements

| Partie        | Contenu                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| Source        | Développeur                                                                 |
| Stimulus      | Ajoute un consommateur des événements de vente (par exemple, un envoi d'e-mail) |
| Artefact      | Producteurs d'événements (Cœur)                                             |
| Environnement | Développement                                                               |
| Réponse       | Le consommateur s'abonne au topic existant                                  |
| Mesure        | **0** ligne modifiée dans le producteur                                     |

Vérifié par : le diff de la pull request. Décisions : ADR 005, 006.

### M-2 — Maintenabilité : démarrage en une commande

| Partie        | Contenu                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| Source        | Membre de l'équipe ou comité                                             |
| Stimulus      | Clone le dépôt et lance la plateforme                                    |
| Artefact      | Dépôt, Docker Compose                                                    |
| Environnement | Machine avec Docker, sans autre préparation                              |
| Réponse       | Toute la plateforme démarre, migrations et données de démo comprises     |
| Mesure        | **1** commande ; tous les conteneurs `healthy` en **< 5 min**             |

Vérifié par : un démarrage chronométré sur une machine propre avant chaque jalon. Décisions : ADR 022.

### M-3 — Maintenabilité : frontières des modules du Cœur **(proposé)**

| Partie        | Contenu                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| Source        | Développeur                                                                                                  |
| Stimulus      | Importe une classe interne d'un autre module, ou fait dépendre le domaine de l'infrastructure                |
| Artefact      | Code du Cœur                                                                                                 |
| Environnement | Pull request                                                                                                 |
| Réponse       | La CI refuse la modification                                                                                 |
| Mesure        | **100 %** des imports interdits font échouer la CI (fonction de fitness dependency-cruiser)                   |

Vérifié par : une pull request de test avec un import interdit volontaire. Décisions : ADR 001, 002, 021.

## 10.3 Questions ouvertes

- ~~**Q1 — Volumes vérifiables.**~~ **Résolue** : P-1 et P-3 reprennent le volume exigé par le
  sujet, **au moins 50 000 acheteurs virtuels sur 5 000 places**, au lieu de 200 000. Chaque
  scénario est ainsi démontrable par le test de charge, comme le demande le sujet.
- ~~**Q2 — Objectif de P-1.**~~ **Résolue** : le SLO « Entrée dans la file » de l'ADR 018 est
  ramené à **99 %** sous 2 s, l'objectif du scénario. Règle ajoutée dans l'ADR 018 : chaque SLO
  reprend exactement l'objectif de son scénario.
- ~~**Q3 — Autres pannes en soutenance.**~~ **Résolue** : un scénario par panne que le comité peut
  injecter. Keycloak (D-4), une instance de la File (D-5), Redis (D-6), l'observabilité (D-7),
  proposés par P2 ; une instance du Cœur (D-8), proposé par P1. Le prestataire (D-1) et
  l'Analytique (D-2) étaient déjà couverts. Reste non couvert : l'arrêt de PostgreSQL, qui arrête
  la vente par construction (seule source de vérité, dette D-003) ; on l'assume et on l'explique.
- **Q5 — Test de charge et point d'entrée (dette D-024).** Les SLO sont mesurés à Traefik, mais
  k6 contourne Traefik à cause de la limitation de débit par adresse IP : P-1, P-5 et les SLO ne
  voient pas le trafic du test. **Recommandation de P1** : passer par Traefik pendant le test
  complet, avec une **limite relevée par variable d'environnement** (même logique que
  `ALTCHA_ACTIF=false`, dette D-010) ; garder la valeur réelle dans un test séparé de S-1. Répartir
  k6 sur plusieurs adresses demande plusieurs machines, pour mesurer la même chose. **À valider
  avec P2** (Compose et Traefik sont dans sa piste).
- ~~**Q4 — Remise du billet.**~~ **Résolue** : le billet est affiché dans l'application et envoyé
  par e-mail. L'envoi est **non prioritaire** : service d'e-mail externe dans le contexte C4
  (section 3), branché plus tard comme consommateur de `BilletEmis`.
- ~~**Détail de P-3.**~~ **Résolu** : chaque acheteur fait au moins une recherche avant d'entrer
  dans la file.
