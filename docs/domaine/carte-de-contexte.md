# Carte de contexte

> Version finale, confirmée par le [mur final de l'Event Storming](event-storming.md) (15/12/2026) :
> elle décrit les contextes et leurs relations **tels qu'ils sont livrés**. Elle confirme l'ADR 002,
> précisé par l'ADR 023 (l'écriture du catalogue est dans Organisateurs) ; dette D-012 remboursée.

## Sous-domaines

| Contexte délimité | Sous-domaine | Pourquoi                                                                                   | Unité déployable |
| ----------------- | ------------ | ------------------------------------------------------------------------------------------ | ---------------- |
| **Réservation**   | **Cœur**     | Zéro survente : c'est la promesse de TicketRush                                            | Cœur             |
| **File d'attente** | **Cœur**    | Ce qui rend la vente équitable et tenable au pic : ce qui différencie TicketRush           | File d'attente   |
| Catalogue         | Support      | Nécessaire (recherche, fiches), mais pas différenciant ; modèle de lecture seulement        | Cœur (+ Meilisearch) |
| Organisateurs     | Support      | Back-office, écriture du catalogue, isolation, audit, inscription : spécifique mais classique | Cœur           |
| Analytique        | Support      | Suivi en direct : utile, sans effet sur la vente                                           | Analytique       |
| Paiement          | Générique    | Problème résolu partout : on l'achète (ici simulé)                                         | Faux paiement (externe) |
| Identité          | Générique    | Authentification standard : Keycloak                                                       | Keycloak         |
| Notification      | Générique    | Envoi d'e-mails : service externe, non prioritaire, **non réalisé**                        | Externe          |

## Relations

`U` = amont (upstream, impose ou publie son modèle), `D` = aval (downstream, consomme).

```mermaid
flowchart LR
    ORG["Organisateurs<br/>(support)"]
    CAT["Catalogue<br/>(support)"]
    FILE["File d'attente<br/>(cœur)"]
    RES["Réservation<br/>(cœur)"]
    ANA["Analytique<br/>(support)"]
    PAI["Paiement<br/>(générique, externe)"]
    IDT["Identité — Keycloak<br/>(générique)"]
    NOT["Notification e-mail<br/>(générique, externe, à venir)"]

    ORG -- "U → D · langage publié : EvenementPublie, EvenementModifie, TarifModifie" --> CAT
    ORG -- "U → D · langage publié : EvenementPublie (ouverture, capacité, organisation)" --> FILE
    ORG -- "U → D · langage publié : EvenementPublie (places à créer)" --> RES
    ORG -- "U → D · langage publié : EvenementPublie (organisation)" --> ANA
    FILE -- "U → D · client/fournisseur : jeton d'accès ES256" --> RES
    RES -- "U → D · langage publié : PlaceBloquee, BlocageExpire" --> FILE
    RES -- "U → D · langage publié : PlaceBloquee, BlocageExpire, BilletEmis" --> ANA
    FILE -- "U → D · langage publié : FileMesuree" --> ANA
    PAI -- "U → D · couche anticorruption : port PasserelleDePaiement" --> RES
    IDT -- "U → D · conformiste : jetons OIDC" --> RES
    IDT -- "U → D · conformiste" --> FILE
    IDT -- "U → D · conformiste" --> ANA
    IDT -- "U → D · conformiste + couche anticorruption : port AnnuaireComptes" --> ORG
    RES -. "U → D · langage publié : BilletEmis (à venir)" .-> NOT
```

| Relation | Motif DDD | Ce que cela veut dire concrètement |
|---|---|---|
| Organisateurs → Catalogue | Langage publié | Le Catalogue projette `EvenementPublie`, `EvenementModifie` et `TarifModifie` (Outbox, puis Redpanda) dans l'index Meilisearch et les fiches ; il ne lit jamais les tables d'Organisateurs (ADR 014, 023) |
| Organisateurs → File d'attente | Langage publié | La File apprend l'ouverture d'une vente, sa capacité et son organisation par `EvenementPublie` (`ouvertureVenteLe`) ; elle ouvre la vente d'elle-même (D-014 remboursée) |
| Organisateurs → Réservation | Langage publié | La Réservation crée les places d'un événement publié, de façon idempotente (D-022) |
| File d'attente → Réservation | Client / fournisseur | La Réservation accepte le jeton d'accès signé par la File ; son format est un contrat négocié à deux (`packages/contrats`) |
| Réservation → File d'attente | Langage publié | La File déduit le stock restant des événements de vente, pour suspendre les admissions quand la vente est complète (ADR 008) |
| Organisateurs, Réservation, File → Analytique | Langage publié ; l'Analytique est conformiste | L'Analytique consomme les schémas AsyncAPI tels quels |
| Paiement → Réservation | **Couche anticorruption** | Le modèle du prestataire ne traverse jamais l'adaptateur : le domaine ne connaît que le port `PasserelleDePaiement` (hexagonal) |
| Identité → tous | Conformiste | On adopte les jetons Keycloak tels quels (rôles, `organisation_id`), sans traduction |
| Identité → Organisateurs (inscription) | Conformiste, avec **couche anticorruption** | Pour l'inscription d'un organisateur, Organisateurs écrit dans Keycloak (attribut d'organisation, rôle) par son API d'administration, derrière le port `AnnuaireComptes` : le domaine ne connaît pas le modèle de Keycloak (ADR 024) |
| Réservation → Notification | Langage publié (à venir) | Un envoi d'e-mail pourra s'abonner à `BilletEmis` sans modifier la Réservation (M-1) |
