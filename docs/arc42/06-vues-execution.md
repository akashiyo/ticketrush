# 6. Vues d'exécution

> Les scénarios d'exécution clés, ceux que le comité peut rejouer en soutenance. Diagrammes de
> séquence écrits en code (Mermaid, rendu par GitHub). Les participants sont les conteneurs et les
> composants des [vues de blocs](05-vues-blocs.md).

| #   | Scénario                                         | Scénarios de qualité | Où le voir                                     |
| --- | ------------------------------------------------ | -------------------- | ---------------------------------------------- |
| 6.1 | Achat nominal, de la file au billet              | P-1, P-2, C-1, S-2   | Test de charge k6, trace Grafana               |
| 6.2 | Deux acheteurs pour la même place                | C-1, P-2             | Test d'intégration « 50 acheteurs, 1 gagnant » |
| 6.3 | Le prestataire de paiement tombe                 | D-1, D-3             | `docker compose stop faux-paiement`            |
| 6.4 | Un blocage expire                                | C-1, D-1             | Worker de libération, `BlocageExpire`          |
| 6.5 | Un organisateur publie un événement              | S-3, S-4, P-3        | Back-office `/organisateur`, recherche         |
| 6.6 | L'Analytique ou le broker s'arrête               | D-2, M-1             | `docker compose stop analytique` / `redpanda`  |

## 6.1 Achat nominal

```mermaid
sequenceDiagram
    autonumber
    actor A as Acheteur (navigateur)
    participant T as Traefik
    participant F as File d'attente
    participant R as Redis
    participant C as Cœur (Réservation)
    participant P as PostgreSQL
    participant PSP as Prestataire de paiement

    Note over A: Connecté avant l'ouverture (Keycloak, ADR 010)
    A->>T: POST /api/file/files/{vente}/entrer (jeton Keycloak, défi ALTCHA résolu)
    T->>F: limite de débit par IP respectée
    F->>R: ZADD NX file:{vente}
    F-->>A: position, attente estimée, prochain appel dans N s
    loop Polling au rythme fixé par le serveur (ADR 009)
        A->>F: GET /api/file/files/{vente}/position
        F-->>A: position… puis admis + jeton d'accès (JWT ES256, 10 min)
    end
    A->>T: POST /api/evenements/{vente}/blocages (Jeton-Acces, siegeId)
    T->>C: transmet (préfixe /api retiré)
    C->>C: vérifie le jeton localement (signature, aud, sub, evt, exp)
    C->>P: UPDATE siege SET statut='bloque' WHERE … statut='libre' + INSERT outbox (PlaceBloquee)
    P-->>C: 1 ligne
    C-->>A: 201 place bloquée jusqu'à HH:MM
    A->>C: POST /api/reservations/{id}/paiement (Idempotency-Key)
    C->>PSP: paiement, clé d'idempotence (délai 2 s)
    PSP-->>C: accepté
    C->>P: transaction : billet + place vendue + outbox (BilletEmis)
    C-->>A: 201 billet
```

Points d'attention :

- **Le Cœur n'appelle jamais la File** : l'admission voyage dans le jeton (ADR 005, 011). La File
  peut être arrêtée sans empêcher un acheteur déjà admis de payer.
- **Keycloak n'est pas appelé à l'ouverture** : les clés publiques sont en cache (ADR 010, D-4).
- **Une seule écriture décide** (étape 10). Tout ce qui précède lit ou vérifie, rien ne verrouille.
- **Le jeton ne sert qu'à un blocage réussi** (ADR 011, S-2) : juste avant l'étape 10, le Cœur
  exécute `SET jti:<jti> 1 NX EX <durée restante>` dans Redis. Déjà présent → 403 (rejeu). Si la
  place est prise (409), la clé est supprimée : l'acheteur peut tenter une autre place avec le même
  jeton. Redis indisponible → 503, jamais un blocage sans vérification complète.

## 6.2 Deux acheteurs pour la même place

```mermaid
sequenceDiagram
    participant C1 as Cœur (requête de A)
    participant C2 as Cœur (requête de B)
    participant P as PostgreSQL

    par En même temps
        C1->>P: UPDATE siege … WHERE id = S AND statut = 'libre'
    and
        C2->>P: UPDATE siege … WHERE id = S AND statut = 'libre'
    end
    Note over P: Le premier UPDATE verrouille la ligne S.<br/>Le second attend, puis réévalue la condition.
    P-->>C1: 1 ligne (statut devenu 'bloque')
    P-->>C2: 0 ligne (statut n'est plus 'libre')
    C1-->>C1: 201 place bloquée
    C2-->>C2: 409 place déjà prise
```

C'est le cœur de C-1 (ADR 003). Deux protections indépendantes : la condition `statut = 'libre'`
réévaluée par PostgreSQL après le verrou, puis, au paiement, la contrainte
`UNIQUE (evenement_id, siege_id)` sur les billets, qui rejetterait un second billet même si un bug
laissait passer deux blocages. En **placement libre** (fosse), `FOR UPDATE SKIP LOCKED` fait passer
chaque acheteur à la place libre suivante au lieu d'attendre : 100 acheteurs pour 20 places donnent
20 places distinctes, sans attente (test d'intégration en CI).

Pendant la vente, la jauge `ticketrush_reservation_violations_stock` refait ces contrôles toutes
les 10 s ; après le test de charge, `tests/charge/controle-survente.sql` les refait une dernière fois.

## 6.3 Le prestataire de paiement tombe

```mermaid
sequenceDiagram
    actor A as Acheteur
    participant C as Cœur (Passerelle de paiement)
    participant D as Disjoncteur
    participant PSP as Prestataire (arrêté)
    participant P as PostgreSQL

    A->>C: POST /reservations/{id}/paiement
    C->>D: fermé : on appelle
    C->>PSP: tentative 1 (délai 2 s)
    PSP--xC: pas de réponse
    C->>PSP: tentatives 2 et 3 (attente croissante, aléatoire, même clé)
    PSP--xC: pas de réponse
    C-->>A: 503 « paiement indisponible, votre place reste bloquée »
    Note over D: Plus de 50 % d'échecs → ouvert 30 s
    A->>C: nouvel essai
    C->>D: ouvert
    C-->>A: 503 immédiat (< 100 ms), sans appeler le prestataire
    Note over P: La place reste bloquée.<br/>Sans paiement, elle expire (6.4).
```

Ce que garantit D-1 : **aucun billet sans paiement accepté** (le billet n'est émis qu'après la
réponse « accepté »), la file et les blocages continuent, et les places non payées reviennent en
vente à l'expiration. Le navigateur garde sa clé d'idempotence sur un 503 : quand le prestataire
revient, la même demande ne débite qu'une fois. Traefik ajoute une protection : si le **Cœur** est
arrêté, ses routes de secours répondent 503 au lieu de 404, et la panne est comptée dans les SLO
(ADR 013).

## 6.4 Un blocage expire

```mermaid
sequenceDiagram
    participant W as Cœur (tâche de libération, toutes les 5 s)
    participant P as PostgreSQL
    participant B as Redpanda
    actor A2 as Autre acheteur

    Note over P: Place S bloquée jusqu'à 12:10, jamais payée
    A2->>P: (12:10:02) UPDATE … WHERE statut = 'libre' OR bloque_jusqua < now()
    P-->>A2: 1 ligne : S reprise aussitôt, BlocageExpire de l'ancienne réservation dans l'Outbox
    W->>P: (sinon) places expirées, par lots de 500, SKIP LOCKED → 'libre' + BlocageExpire
    W->>B: relais de l'Outbox
```

Une place expirée est **réservable immédiatement**, sans attendre la tâche : la condition
`bloque_jusqua < now()` fait partie du blocage (ADR 003). La tâche ne sert qu'à remettre les
compteurs à jour et à publier `BlocageExpire` pour les places que personne ne reprend. L'heure est
toujours lue dans PostgreSQL, jamais sur les instances du Cœur. Un paiement qui arrive moins de
15 s avant l'expiration est refusé avant d'appeler le prestataire (409), pour ne jamais débiter
une place qu'on va perdre.

## 6.5 Un organisateur publie un événement

```mermaid
sequenceDiagram
    actor O as Organisateur (rôle gestionnaire)
    participant C as Cœur (Organisateurs)
    participant P as PostgreSQL
    participant B as Redpanda
    participant Pr as Cœur (projection du Catalogue)
    participant M as Meilisearch
    participant R as Redis
    participant Re as Cœur (Réservation, mise en vente)

    O->>C: POST /api/organisateur/evenements/{id}/publication (jeton : rôle + organisation)
    C->>P: BEGIN ; set_config('app.organisation_id', <du jeton>, true) ; SET LOCAL ROLE organisateurs_app
    C->>P: UPDATE evenement (RLS : seulement ses lignes) + INSERT audit (avant/après) + INSERT outbox (EvenementPublie) ; COMMIT
    C-->>O: 200
    C->>B: relais de l'Outbox → catalogue.evenements
    B->>Pr: EvenementPublie (version n)
    Pr->>M: indexe le document si version > version indexée
    Pr->>P: met à jour catalogue.fiche
    Pr->>R: invalide puis précharge la fiche en cache
    B->>Re: EvenementPublie (autre groupe de consommateurs)
    Re->>P: catégories + places (ON CONFLICT DO NOTHING), une transaction
```

L'organisation vient **du jeton, jamais d'un paramètre** ; la RLS filtre même une requête sans
`WHERE` (S-3, ADR 016). L'audit est écrit dans la même transaction que la modification (S-4). La
recherche publique ne lit que Meilisearch, la fiche que Redis puis PostgreSQL (P-3, ADR 014, 015,
023) ; la projection **précharge** la fiche en cache dès la publication.

Le même message est lu, dans un **autre groupe de consommateurs**, par la Réservation : elle crée
les catégories et leurs places en une transaction (`ON CONFLICT DO NOTHING` : un message relivré
ne crée rien de plus), puis suit les prix. L'événement devient achetable sans qu'aucun module
n'appelle l'autre. Une capacité modifiée après publication n'est pas reportée (dette D-032).

## 6.6 L'Analytique ou le broker s'arrête

- **Analytique arrêtée** (D-2) : le Cœur publie toujours dans Redpanda ; rien ne l'attend. Au
  redémarrage, l'Analytique reprend à sa dernière position validée et rattrape les événements, sans
  doublon (idempotence par identifiant d'événement, ADR 019). La vente ne voit rien.
- **Redpanda arrêté** : l'envoi du relais échoue, sa transaction est annulée, les événements restent
  dans l'Outbox de PostgreSQL. La vente continue (le blocage et le billet ne dépendent pas du
  broker) ; les événements partent dans l'ordre au retour du broker (ADR 007, dette D-004). Seuls
  la recherche et le dashboard en direct prennent du retard.
- **Ajouter un consommateur** (envoi du billet par e-mail, M-1) : il s'abonne à
  `reservation.ventes` ; le Cœur n'est pas modifié.
