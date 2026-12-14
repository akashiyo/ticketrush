# Post-mortem — File d'attente arrêtée deux minutes pendant la vente

> Incident **simulé** (exigence du module Analytique et fiabilité ; scénarios D-5 et O-2), rédigé
> avec le [modèle](modele-post-mortem.md). Sans recherche de coupable.

|                            |                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| **Date de l'incident**     | 2026-12-13, de 17:08:56 à 17:10:57 (heure de Paris)                                                |
| **Incident réel ou simulé** | Simulé : `docker stop ticketrush-file-attente-1` sous trafic, puis `docker start` 2 min après     |
| **Gravité**                | Critique (le parcours d'achat est interrompu à son entrée)                                         |
| **Rédigé par**             | P2                                                                                                 |
| **Relu par**               | P1 (à faire)                                                                                       |
| **Statut des actions**     | En cours                                                                                           |

## 1. Résumé

Pendant une vente simulée, la File d'attente s'est arrêtée pendant 2 minutes. Les acheteurs qui
voulaient entrer ou suivre leur position ont reçu des **503** (routes de secours de Traefik) au lieu
d'une réponse trompeuse. L'alerte **critique** de consommation du budget s'est déclenchée **90 s**
après l'arrêt et s'est résolue **70 s** après le redémarrage. Aucune position n'a été perdue : la file
est dans Redis, et le redémarrage n'a demandé aucune action.

## 2. Impact mesuré

Trafic du test : un client interroge `GET /api/file/files/{vente}/position` toutes les 150 ms, à
travers Traefik, pendant 10 minutes (réponses 401 attendues : le client n'est pas connecté, ce qui
compte comme une réponse correcte pour les SLO ; ce qui compte ici est l'absence de 5xx).

| SLO (ADR 018)               | Objectif         | Valeur pendant l'incident                                                     | Budget d'erreur consommé                         |
| --------------------------- | ---------------- | ----------------------------------------------------------------------------- | ------------------------------------------------ |
| Entrée dans la file         | 99 % en < 2 s    | 0 % pendant l'arrêt ; **65 %** sur les 9 minutes du test (1 072 bonnes, 575 en 503) | Épuisé (35 % d'échecs pour 1 % autorisé)          |
| Réservation                 | 99 % en < 500 ms | Pas de trafic de réservation dans ce test                                      | —                                                |
| Parcours d'achat disponible | 99,9 % sans 5xx  | Même trafic que l'entrée : 65 %                                               | Épuisé                                           |
| Fraîcheur de l'analytique   | 95 % en < 5 s    | Non touchée (pas de vente pendant le test)                                     | —                                                |
| Recherche                   | 99 % en < 300 ms | Non touchée                                                                    | —                                                |

- **Zéro survente respecté ?** Oui : l'alerte « Invariant zéro survente » est restée inactive (contrôle
  continu dans PostgreSQL).
- **Acheteurs touchés :** tous ceux qui entraient ou suivaient leur position pendant 2 minutes.
- **Places, blocages ou paiements touchés :** aucun. Le Cœur est resté en marche ; les acheteurs déjà
  admis gardaient leur jeton d'accès (10 min, vérifié par le Cœur avec la clé déjà en cache).
- **Données perdues ?** Non : positions et admissions sont dans Redis (ADR 008), pas dans la File.

## 3. Chronologie

Relevée par le script de l'incident (état des règles lu dans Grafana toutes les 10 s) ; l'heure
exacte à ± 10 s près.

| Heure    | Depuis l'arrêt | Événement                                                                                           |
| -------- | -------------- | --------------------------------------------------------------------------------------------------- |
| 17:07:23 | −1 min 33 s    | Début du trafic ; toutes les règles au repos (aucune fausse alerte)                                 |
| 17:08:56 | 0              | **File arrêtée.** Traefik retire ses routes : `file-secours` et `file-entree-secours` répondent 503 |
| 17:09:56 | + 60 s         | Alertes critique et avertissement « Entrée dans la file » et « Parcours d'achat » en attente (`pending`) : seuil dépassé sur les deux fenêtres |
| 17:10:26 | + 90 s         | **Alerte critique déclenchée** (`firing`) après 30 s au-dessus du seuil                              |
| 17:10:57 | + 2 min 01     | **File redémarrée** ; elle reprend la file là où Redis l'a gardée                                    |
| 17:10:57 | + 2 min 01     | Avertissements déclenchés (1 min au-dessus de 6×, sur 30 min et 5 min)                               |
| 17:12:07 | + 3 min 11     | **Alerte critique résolue** : la fenêtre de 1 min ne voit plus d'échec                               |
| 17:15:58 | + 7 min 02 | Avertissements résolus (17:15:58 et 17:16:08), environ 5 min après le retour : leur fenêtre courte de 5 min ne voit plus d'échec |
| 17:17:23 | + 8 min 27 | Fin de l'enregistrement ; aucune alerte active |

- **Délai de détection** (début → alerte critique) : **90 s** (scénario O-2 : ≤ 2 min ✔).
- **Délai de résolution de l'alerte** (retour → alerte résolue) : **70 s** (O-2 : ≤ 5 min ✔).
- **Durée de l'indisponibilité vue par les acheteurs** : 2 min 01 s.

## 4. Détection

- Détecté par l'**alerte critique de consommation du budget** (14× sur 5 min et 1 min), sans
  intervention humaine. Le tableau de bord « Mise en vente » montrait les 503 par route dès la
  première minute.
- Assez tôt pour le scénario O-2. Les 60 s avant `pending` viennent surtout de la fenêtre de 5 min :
  il faut qu'assez d'échecs s'y accumulent pour dépasser 14 fois le budget (14 % d'échecs pour un
  objectif à 99 %). Les 30 s de `for` évitent qu'un pic isolé déclenche l'alerte.
- Diagnostic : nom de la route en échec (`file-secours`) dans les métriques de Traefik, puis
  `docker compose ps file-attente` (conduite à tenir : [`alertes.md`](../exploitation/alertes.md)).

## 5. Cause racine

1. Pourquoi les acheteurs ont-ils reçu des 503 ? Parce que la seule instance de la File était arrêtée.
2. Pourquoi une seule instance ? Le Compose de démonstration en lance une, avec des secrets générés au
   démarrage (D-015) : deux instances signeraient avec deux clés différentes.
3. Pourquoi des secrets générés ? Pour démarrer sans configuration ; c'est une dette délibérée.
4. Pourquoi aucune bascule ? Traefik répartit entre les instances saines, mais il n'y en avait pas
   d'autre.

**Cause racine retenue :** la File n'a pas de redondance dans le déploiement de démonstration (point
unique de défaillance à l'entrée de la vente). La panne elle-même est injectée.

**Facteurs aggravants :** aucun observé. Pas d'avalanche de nouvelles tentatives : le client rappelle
au rythme fixé par le serveur (ADR 009).

## 6. Ce qui a bien fonctionné

- **Routes de secours** (ADR 013, 018) : 503 au lieu d'un 404 du Cœur ou d'une page HTML. Sans elles, la
  panne aurait laissé les SLO à 100 % (vérifié le 26/11/2026). Elles sont maintenant vérifiées par un
  test (D-030).
- **État hors du service** (ADR 008) : positions et admissions dans Redis ; le redémarrage reprend la
  file sans perte, sans réordonner les acheteurs.
- **Jetons d'admission vérifiés localement** par le Cœur (ADR 011) : les acheteurs déjà admis ont pu
  continuer pendant la panne.
- **Alertes à deux fenêtres** (ADR 018) : déclenchement en 90 s, résolution en 70 s, aucune fausse
  alerte avant la panne.

## 7. Ce qui a mal fonctionné

- **Avertissements actifs 5 min après le retour** : ils ne retombent que lorsque leur fenêtre courte
  (5 min) ne contient plus d'échec. C'est voulu par la règle, mais on peut les prendre pour une panne
  en cours : l'alerte critique, elle, était déjà résolue.
- **Une seule instance** : la panne d'un conteneur coupe l'entrée de la vente.
- Un **504** isolé au moment de l'arrêt : une requête en cours quand le conteneur s'est arrêté.

## 8. Actions

| Action                                                                                                | Type       | Responsable | Échéance  | Suivi       |
| ----------------------------------------------------------------------------------------------------- | ---------- | ----------- | --------- | ----------- |
| Secrets fixes de la File dans le Compose de démonstration, puis deux instances (`--scale file-attente=2`) | Prévention | P2          | Jalon 3   | D-015       |
| Rejouer cet incident pendant le test de charge k6 passé par Traefik                                   | Détection  | P1 + P2     | Jalon 3   | D-024       |
| Préciser dans `alertes.md` qu'un avertissement reste actif environ 5 min après le retour         | Détection  | P2          | Fait      | alertes.md  |
| Arrêt propre : laisser finir les requêtes en cours avant l'arrêt (`enableShutdownHooks`, délai Traefik) | Atténuation | P2         | Jalon 3   | D-034 |

## 9. Leçons retenues

- Une alerte n'est fiable que si la panne **produit des échecs mesurables** : ce sont les routes de
  secours qui rendent cette panne visible. Toute nouvelle route doit avoir sa jumelle (test D-030).
- Les deux fenêtres font ce que l'ADR 018 annonçait : la courte fait retomber l'alerte critique vite,
  la longue garde la trace d'une dégradation. Il faut savoir l'expliquer en soutenance.
