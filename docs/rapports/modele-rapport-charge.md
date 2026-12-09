# Rapport de charge — AAAA-MM-JJ (modèle)

> Modèle à copier en `docs/rapports/AAAA-MM-JJ-charge-50000.md` pour chaque test complet (avant
> chaque jalon, ADR 021). Exigence du sujet : **au moins 50 000 acheteurs virtuels sur 5 000
> places**, et la démonstration de l'**absence totale de survente** (scénario C-1). Parties : P1
> (réservation, contrôle SQL, analyse de cohérence), P2 (entrée dans la file, plateforme, SLO).

## 1. Résumé

| Exigence                                 | Objectif                | Mesuré | Résultat |
| ---------------------------------------- | ----------------------- | ------ | -------- |
| C-1 — Places avec plus d'un billet       | 0                       |        |          |
| C-1 — Billets émis                       | ≤ 5 000                 |        |          |
| C-1 — Billets sans paiement accepté      | 0                       |        |          |
| C-1 — Jauge `violations_stock` pendant le test | 0 en permanence   |        |          |
| P-1 — Entrée et position, p99            | < 2 s                   |        |          |
| P-2 — Blocage (obtenu ou refusé), p99    | < 500 ms                |        |          |
| D-3 — Requêtes du parcours sans 5xx      | ≥ 99,9 %                |        |          |
| P-6 — Débit d'admission mesuré           | réglé ± 10 %            |        |          |

Conclusion en une phrase :

## 2. Conditions

| Paramètre                    | Valeur                                                                 |
| ---------------------------- | ---------------------------------------------------------------------- |
| Commit testé                 | `xxxxxxx`                                                              |
| Machine                      | CPU, mémoire, système, Docker                                          |
| Acheteurs virtuels           | 50 000, arrivée à débit constant sur N min (`constant-arrival-rate`)   |
| Vente                        | Démonstration, 5 000 places (3 000 fosse, 2 000 numérotées)            |
| Débit d'admission            | 200 acheteurs/s (ADR 008)                                              |
| Instances                    | Cœur × _, File × _                                                     |
| Passage par Traefik          | oui / non (dette D-024, question Q5)                                   |
| Écarts à la production       | Jetons pré-générés (D-023), ALTCHA désactivé (D-010), une machine (D-009) |

Commandes exactes :

```
node tests/charge/identite-de-test/generer.mjs 50000
docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d --wait
ACHETEURS=50000 tests/charge/lancer.sh
```

## 3. Résultats k6

Coller le résumé de fin de k6 (seuils, `http_req_duration` par étape, `blocages_obtenus`,
nombre de 409, de 403, de 5xx).

```
(sortie k6)
```

## 4. Preuve de zéro survente (P1)

Sortie complète de `tests/charge/verifier-survente.sh` :

```
(sortie du contrôle SQL : places, billets, vendues / bloquées / libres, 4 règles, RÉSULTAT)
```

Capture Grafana de la jauge `ticketrush_reservation_violations_stock` sur toute la durée du test.

## 5. Observations (Grafana)

- Tableau de bord « Vente » : débit d'admission, longueur de la file, résultats des blocages
  (`ticketrush_reservation_blocages_total` par résultat), places par statut.
- Une trace lente retrouvée (O-1) : temps pour la trouver, étape qui ralentit.
- Ressources : CPU et mémoire de PostgreSQL, du Cœur, de la File, de Redis.

## 6. Analyse

- **Contention** (conséquence − de l'ADR 003) : p99 du blocage dans les 500 dernières places
  comparé au début de la vente ; nombre moyen d'essais par acheteur (409).
- Goulot d'étranglement observé et marge restante.
- Écarts aux scénarios et leur cause.

## 7. Actions

| Action | Scénario | Responsable | Dette ou ADR |
| ------ | -------- | ----------- | ------------ |
|        |          |             |              |

Reporter les valeurs mesurées dans la [section 10 de l'arc42](../arc42/10-exigences-qualite.md).
