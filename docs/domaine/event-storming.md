# Event Storming du parcours d'achat — mur final

> **Comment ce mur a été établi.** Le support du jalon 1 (25/11/2026) proposait un premier mur et
> six points chauds, tirés des ADR. Ce mur final a été **consolidé par le binôme le 15/12/2026** en
> confrontant chaque post-it au parcours réellement livré (code, contrats AsyncAPI, tests) : les
> événements qui n'existent pas ont été retirés ou reclassés, ceux apparus en route ont été
> ajoutés, et chaque point chaud porte la décision effectivement appliquée. Ce n'est donc pas la
> retranscription d'un atelier aux post-it, mais le modèle du domaine tel qu'il est vrai
> aujourd'hui. Il confirme le découpage de l'ADR 002, précisé par l'ADR 023 (dette D-012 remboursée).
>
> Suite : [carte de contexte](carte-de-contexte.md) · [glossaire](../arc42/12-glossaire.md).

## Légende (couleurs du cours)

| Post-it                        | Notation ici       | Exemple                    |
| ------------------------------ | ------------------ | -------------------------- |
| Événement du domaine (orange)  | **`NomAuPasse`**   | **`PlaceBloquee`**         |
| Commande (bleu)                | _Verbe à l'infinitif_ | _Bloquer une place_     |
| Acteur (jaune)                 | 👤 Nom             | 👤 Acheteur                |
| Politique (violet)             | « Dès que …, … »   | « Dès qu'un paiement est accepté, émettre le billet » |
| Agrégat (jaune pâle)           | [Nom]              | [Place]                    |
| Système externe (rose)         | ⟦Nom⟧              | ⟦Prestataire de paiement⟧  |
| Vue / lecture (vert)           | 🔎 Nom             | 🔎 Position dans la file   |
| Point chaud (rouge)            | ⚠ Question         | (tous résolus, voir plus bas) |

Deux sortes d'événements, distinguées sur le mur :

- **publiés** 📣 : franchissent une frontière de contexte, sur Redpanda, décrits en AsyncAPI
  (`packages/contrats/asyncapi`). Ce sont des contrats ;
- **internes** : faits du domaine vrais et tracés (base, journal d'audit), mais qui ne quittent
  pas leur contexte. On ne les publie pas tant qu'aucun autre contexte n'en a besoin (M-1 : un
  consommateur pourra s'y abonner sans changer le producteur, le jour où on les publie).

## Le mur, dans l'ordre du temps

### 0. Devenir organisateur (Organisateurs, Identité) — ajouté au fil du projet

| Acteur | Commande | Agrégat | Événement | Politique / remarque |
|---|---|---|---|---|
| 👤 Futur organisateur | _Créer son compte_ | — | — | ⟦Keycloak⟧ : inscription standard ; le compte n'a que le rôle acheteur |
| 👤 Futur organisateur | _Créer son organisation_ | [Organisation] | **`OrganisationCreee`** (interne, journal d'audit) | « Dès qu'une organisation est créée, son créateur en devient administrateur » : rôle et organisation fixés dans ⟦Keycloak⟧ (ADR 024). Identifiant dérivé du compte : on ne rejoint jamais une organisation existante (S-7) |

### 1. Préparer la vente (Organisateurs)

| Acteur | Commande | Agrégat | Événement | Politique / remarque |
|---|---|---|---|---|
| 👤 Organisateur | _Créer un événement_ (titre, salle, date, catégories, capacités, prix, ouverture de la vente) | [Événement] | **`EvenementCree`** (interne, journal d'audit) | Brouillon : invisible du public. Le plan de salle se résume à des **catégories** (placement numéroté ou libre) avec leur capacité |
| 👤 Organisateur | _Changer un prix_ | [Événement] | **`TarifModifie`** 📣 si l'événement est publié | Écrit au journal d'audit (S-4). Un brouillon n'annonce rien |
| 👤 Organisateur | _Modifier l'événement_ (dont l'ouverture, tant que la vente n'est pas ouverte) | [Événement] | **`EvenementModifie`** 📣 si publié | « Dès qu'un événement publié est modifié, réindexer et invalider le cache » (ADR 014, 015) |
| 👤 Organisateur | _Publier l'événement_ | [Événement] | **`EvenementPublie`** 📣 | Trois politiques, trois consommateurs : « … l'indexer dans le catalogue » (ADR 014, 023) ; « … créer ses places à vendre » (Réservation, D-022) ; « … ouvrir sa vente dans la file à l'heure prévue » (File, D-014) |
| — | — | [Place] | **`PlacesMisesEnVente`** (interne) | Les places sont créées par la Réservation, une par siège numéroté ou par place de fosse, de façon idempotente |

### 2. Avant l'ouverture (Catalogue, File d'attente)

| Acteur | Commande | Agrégat | Événement | Politique / remarque |
|---|---|---|---|---|
| 👤 Acheteur | _Rechercher un événement_ | — | — | 🔎 Catalogue (Meilisearch, modèle de lecture) ; 🔎 Fiche (cache Redis) avec l'indicateur « vente ouverte / fermée » |
| 👤 Acheteur | _Se connecter_ | — | — | ⟦Keycloak⟧, **avant** l'ouverture : Keycloak sort du chemin critique (ADR 010) |
| 👤 Acheteur | _Entrer dans la file_ (avec preuve de travail) | [File de la vente] | **`AcheteurEntreDansLaFile`** (interne) | Avant l'ouverture : rang **tiré au sort** ; après : ordre d'arrivée (ADR 008). Une seule position par compte (S-5) |
| 👤 Acheteur | _Consulter sa position_ | — | — | 🔎 Position et attente estimée, au rythme fixé par le serveur (ADR 009) |

### 3. Ouverture et admission (File d'attente)

| Acteur | Commande | Agrégat | Événement | Politique / remarque |
|---|---|---|---|---|
| ⏱ Horloge | — | [File de la vente] | (l'heure d'ouverture est atteinte) | Pas un événement publié : l'ouverture est une donnée de la vente, connue par `EvenementPublie` |
| ⏱ Worker d'admission | _Admettre les N suivants_ | [File de la vente] | **`AcheteurAdmis`** (interne) | « Chaque seconde, admettre au débit réglé » ; un **jeton d'accès** signé est remis (ADR 011) |
| 👤 Organisateur administrateur | _Régler le débit d'admission_ | [File de la vente] | — | Débit par défaut de la plateforme (200/s), réglable pendant la vente pour sa propre vente seulement (point chaud n° 1) |
| — | — | [File de la vente] | **`VenteComplete`** (interne) | « Dès qu'il ne reste plus de place, suspendre les admissions » : stock suivi à partir de `PlaceBloquee` et `BlocageExpire` (ADR 008) |
| ⏱ Chaque seconde | — | [File de la vente] | **`FileMesuree`** 📣 | Longueur de la file, admissions, débit : pour le tableau de bord de l'organisateur (D-033) |

### 4. Réservation et paiement (Réservation)

| Acteur | Commande | Agrégat | Événement | Politique / remarque |
|---|---|---|---|---|
| 👤 Acheteur | _Bloquer une place_ (avec son jeton d'accès) | [Place] | **`PlaceBloquee`** 📣 | `UPDATE` conditionnel atomique (ADR 003) ; place prise : refus immédiat (409) et jeton rendu ; jeton déjà utilisé : refus (403) |
| ⏱ Horloge | — | [Place] | **`BlocageExpire`** 📣 | Après 10 min sans paiement, la place redevient réservable |
| 👤 Acheteur | _Payer la réservation_ | [Réservation] | — | Refusé à moins de 15 s de l'expiration (point chaud n° 4) ; clé d'idempotence ; délai 2 s, nouvelles tentatives, disjoncteur (ADR 005) |
| ⟦Prestataire de paiement⟧ | — | [Réservation] | **`PaiementAccepte`** / **`PaiementRefuse`** (internes) | Pas de réponse dans le délai : « paiement indisponible », la clé est gardée pour réessayer (point chaud n° 3) |
| — | — | [Billet] | **`BilletEmis`** 📣 | « Dès qu'un paiement est accepté, émettre le billet », dans la même transaction que la place `vendue` (ADR 003) |
| — | — | [Réservation] | **`ReservationARembourser`** (interne) | Paiement accepté mais place perdue entre-temps : aucun billet, réservation « à rembourser » ; remboursement manuel, la saga est hors périmètre (D-018) |

### 5. En continu (Analytique)

| Politique | Vue |
|---|---|
| « Dès qu'un fait de vente arrive (`PlaceBloquee`, `BlocageExpire`, `BilletEmis`, `FileMesuree`), mettre à jour les agrégats par seconde et par minute, une seule fois » (ADR 019) | 🔎 Tableau de bord en direct de l'organisateur (SSE) |
| « Dès qu'un événement est publié, retenir à quelle organisation il appartient » (isolation, S-3) | — |

### Retirés du mur du 25/11, et pourquoi

| Post-it du support | Décision |
|---|---|
| **`PlanDeSalleDefini`** | Fusionné dans _Créer un événement_ : le plan se résume aux catégories et à leurs capacités ; les places naissent à la publication (`PlacesMisesEnVente`) |
| **`VenteOuverte`** | Pas un événement : l'ouverture est une **donnée** de la vente (`ouvertureVenteLe`), lue par la File |
| **`DebitModifie`** | Pas publié : un réglage de la File, sans consommateur |
| **`PaiementDemande`** | Retiré : la demande n'est pas un fait métier ; seul son résultat l'est |
| **`BilletEnvoye`** | Hors périmètre (envoi du billet par e-mail, non prioritaire) : un futur consommateur de `BilletEmis` (M-1) |
| **🔎 Disponibilités par catégorie** (projection) | Remplacé : le plan et ses disponibilités sont lus dans PostgreSQL derrière un cache de 2 s (D-016) |

## Points chauds : décisions appliquées

| # | Question du 25/11 | Décision appliquée | Où |
|---|---|---|---|
| 1 | **Qui règle le débit d'admission ?** | L'**organisateur fixe l'ouverture** de sa vente (dans `EvenementPublie`). Le **débit** a une valeur par défaut fixée par la plateforme (200 acheteurs/s, réglage de capacité qui protège PostgreSQL) ; l'organisateur **administrateur** peut le changer pendant sa vente, et seulement la sienne. Confier le débit à l'exploitant seul reste une évolution possible (nouvel ADR) | ADR 008, D-014 remboursée |
| 2 | **Combien de places par acheteur ?** | **Une place par passage dans la file** : un blocage réussi consomme le jeton d'accès. Pour une deuxième place, on repasse par la file | ADR 003, 011 ; D-017 |
| 3 | **Paiement sans réponse dans le délai** | Délai de 2 s, nouvelles tentatives avec la **même clé d'idempotence**, puis « paiement indisponible » ; le disjoncteur s'ouvre au-delà de 50 % d'échecs. L'acheteur garde sa clé et peut réessayer tant que la place est bloquée ; jamais de double débit | ADR 005, D-1 |
| 4 | **Paiement accepté après l'expiration du blocage** | Le paiement est **refusé à moins de 15 s de l'expiration**. Si la place est perdue malgré tout, aucun billet n'est émis, et la réservation passe « à rembourser » (comptée par le contrôle de fin de test) | ADR 003, D-018 |
| 5 | **Jeton d'accès (10 min) et blocage (10 min) se cumulent-ils ?** | **Oui, volontairement** : le jeton sert seulement à obtenir le blocage ; ensuite, le paiement est autorisé par la réservation elle-même. Au plus 10 min pour bloquer, puis 10 min pour payer | ADR 011 |
| 6 | **« Événement » a deux sens** | **Événement** = le spectacle (`evenementId`, `EvenementPublie`) ; **événement du domaine** = un fait publié (`PlaceBloquee`). Les deux termes restent, avec cette règle d'usage | Glossaire (§ 12) |

## Ce que le mur confirme

- **Sous-domaines** : le cœur de métier est la **Réservation** (zéro survente) et la **File
  d'attente** (équité et tenue du pic) ; Catalogue, Organisateurs et Analytique sont du
  **support** ; Paiement, Identité et Notification sont **génériques**.
- **Contextes et unités déployables** : les agrégats se regroupent exactement comme dans l'ADR 002
  (Cœur : Catalogue, Réservation, Organisateurs ; File ; Analytique ; Paiement externe). Seule
  précision, déjà actée par l'ADR 023 : l'**écriture** du catalogue est dans Organisateurs, le
  Catalogue ne fait que lire. **L'ADR 002 est confirmé**, la dette D-012 est remboursée.
- **Agrégats** : [Organisation] et [Événement] (Organisateurs) ; [Place], [Réservation] et
  [Billet] (Réservation) ; [File de la vente] (File d'attente).
