# tests/charge — Tests de charge k6

Partagé :

- **P2** : entrée dans la file, interrogation de la position, récupération du jeton.
- **P1** : réservation, paiement, et requêtes SQL de contrôle de survente.

Objectif : 50 000 acheteurs virtuels pour 5 000 places, zéro survente (scénario C-1, ADR 003). Une version réduite tourne en CI (ADR 021).

## Lancer

```
node tests/charge/identite-de-test/generer.mjs 2000          # jetons d'acheteur (un compte chacun)
docker compose -f docker-compose.yml -f docker-compose.charge.yml up -d --wait
ACHETEURS=2000 tests/charge/lancer.sh      # k6 run mise-en-vente.js, puis le contrôle de survente
tests/charge/verifier-survente.sh          # le contrôle seul, sur la vente de démonstration
```

`lancer.sh` enregistre toute sa sortie (résumé k6, contrôle de survente, verdict) en UTF-8 dans
`tests/charge/resultats/AAAA-MM-JJ_HHhMM_<N>-acheteurs.txt`, dossier ignoré par git (variable
`RESULTAT` pour un autre fichier). C'est bash qui écrit le fichier : il reste lisible même lancé
depuis PowerShell (`& "C:\Program Files\Git\bin\bash.exe" tests/charge/lancer.sh`), sans `tee`.
Les résultats retenus pour le rendu sont recopiés dans `docs/rapports/`.

Le test utilise la **surcouche de charge** `docker-compose.charge.yml` : les acheteurs virtuels ont
des jetons pré-générés, signés par une identité de test au lieu de Keycloak (au pic, Keycloak n'est
pas appelé, ADR 010 ; dette D-023), et les défis ALTCHA sont désactivés (dette D-010). Générer
autant de jetons que d'acheteurs (`ACHETEURS`) : un acheteur = un compte, une position.

La vente de démonstration de 5 000 places (`7e1d5c2a-3b4f-4c6d-8e9f-0a1b2c3d4e50`) est chargée
par le Cœur au démarrage ; le test l'ouvre dans la File (`setup()`). Les acheteurs arrivent à débit
constant pendant une minute (P-1).

**La File tourne en plusieurs instances** (`FILE_INSTANCES`, 4 par défaut) derrière Traefik : une
instance Node n'utilise qu'un cœur et sature vers 200 entrées/s, alors que 50 000 acheteurs en 60 s
en font ~830/s, plus les consultations de position (16/12/2026 : File à 96 % CPU, entrées en échec
au bout de 60 s). Les instances partagent Redis, et le verrou d'admission n'en laisse admettre
qu'une par tour (ADR 008). Le port direct 3001 n'existe donc pas en charge : k6 appelle la File
**par Traefik** (`BASE_FILE`, `http://localhost:8000/api/file` par défaut), dont la surcouche relève
les limites de débit par adresse IP (dette D-024). Le Cœur reste appelé en direct par défaut
(`BASE_COEUR=http://localhost:3002`). Pour que tout le trafic du test compte dans les SLO et les
alertes (`docs/exploitation/slo.md`), passer aussi le Cœur par Traefik :

```
BASE_COEUR=http://localhost:8000/api ACHETEURS=2000 tests/charge/lancer.sh
```

La surcouche fournit aussi à la File des secrets fixes (dette D-015) : elle peut redémarrer pendant le test sans invalider les jetons d'admission déjà remis. Choisir l'un ou l'autre accès par défaut, et en CI, reste à décider avec P1.

**En CI** (ADR 021, fonction de fitness n° 3) : job « performance » de `.github/workflows/ci.yml`,
2 000 acheteurs à chaque poussée, seuils k6 puis contrôle de survente.

## Fichiers

| Fichier                 | Rôle                                                                                       | Piste |
| ----------------------- | ------------------------------------------------------------------------------------------ | ----- |
| `mise-en-vente.js`      | Scénario : chaque acheteur entre dans la file, puis réserve et paie ; seuils P-1, P-2, D-3 | P1+P2 |
| `lib/file-attente.js`   | Ouverture de la vente, entrée dans la file, suivi de la position jusqu'à l'admission       | P2    |
| `identite-de-test/`     | Génère les jetons des acheteurs et la clé publique servie par `docker-compose.charge.yml`  | P2    |
| `lib/reservation.js`    | Blocage (3 essais si la place est prise), paiement (même `Idempotency-Key` sur un 503)     | P1    |
| `controle-survente.sql` | Preuve de zéro survente, sur la base                                                       | P1    |
| `verifier-survente.sh`  | Lance le contrôle dans le conteneur PostgreSQL ; code de sortie ≠ 0 en cas de survente     | P1    |
| `lancer.sh`             | Le test puis le contrôle, en une commande ; sortie enregistrée dans `resultats/`           | P1    |

## Un acheteur n'est pas un acheteur virtuel k6

Un acheteur passe l'essentiel de son temps à attendre dans la file. Le garder dans un acheteur
virtuel k6 endormi coûtait un moteur JavaScript par personne en attente : k6 manquait de mémoire dès
10 000 acheteurs (15/12/2026). `mise-en-vente.js` utilise donc un nombre **fixe** d'acheteurs
virtuels (`VUS`, 2 000 par défaut), et chacun gère plusieurs acheteurs à tour de rôle : il fait
entrer chacun à son heure d'arrivée (uniforme sur `DUREE_ARRIVEES_SEC`, 60 s), consulte sa position
au rythme fixé par le serveur (ADR 009), puis le fait réserver et payer dès qu'il est admis. Vu du
serveur, rien ne change. Mesuré à 10 000 acheteurs : **1,6 Go** pour k6 au plus haut.

- `retard_ordonnanceur` : retard des actions sur leur heure prévue. S'il grandit, les acheteurs
  virtuels ne suivent plus : augmenter `VUS`, ou lancer k6 depuis une autre machine.
- `acheteurs_vente_complete` : acheteurs repartis quand la File annonce la vente complète (comme
  devant « complet »), au lieu d'attendre jusqu'à `ATTENTE_MAX_SEC`. Le test se termine donc peu
  après la dernière vente.

## Interface entre les deux moitiés

`lib/file-attente.js` doit exporter, comme un contrat :

- `entrer(evenementId, jeton)` et `consulterPosition(evenementId, jeton)` → l'état renvoyé par la
  File (`en_attente` avec `prochainAppelDansSec` et `venteComplete`, `admis` avec `jetonAcces`,
  `absent`), ou `null` si la requête échoue. **Une requête chacune, sans attendre** :
  c'est `mise-en-vente.js` qui les enchaîne ;
- `nombreDeComptes()` et `jetonAcheteur(n)` → les comptes générés, un par acheteur ;
- les mesures `acheteurs_admis`, `acheteurs_non_admis`, `attente_admission`, et `ATTENTE_MAX_MS` ;
- `jetonPourSetup()` → un jeton Keycloak d'acheteur, pour lire le plan de salle une fois au début ;
- `configurerVente(evenementId)` → ouvre la vente maintenant, au débit `DEBIT` (200 par défaut),
  dans `setup()`. La File ouvre déjà la vente de démo d'elle-même (`EvenementPublie`) ; cet appel
  fixe l'ouverture et le débit du test. Le jeton d'organisateur porte l'organisation de la vente de
  démo, seule autorisée à la régler (S-3).

## La preuve de zéro survente

Elle n'est pas dans k6, mais dans la base, après le test (`controle-survente.sql`) :

1. aucune place n'a plus d'un billet (requête de l'ADR 003) ;
2. pas plus de billets que de places en vente (requête de l'ADR 003) ;
3. tout billet correspond à une réservation payée ;
4. toute place vendue a son billet, émis pour la réservation qui l'a achetée.

Le script affiche aussi l'état final du stock (vendues, bloquées, libres) et les paiements à
rembourser. Si une règle est violée, il se termine en erreur : `lancer.sh` échoue même si les
seuils k6 sont respectés.
