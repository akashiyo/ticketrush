# ADR 024 — Inscription des organisateurs en libre-service

Statut : Proposé (2026-12-15) · Responsable : P1 · Complète les ADR 010 et 016

## Contexte

Un organisateur n'a aujourd'hui aucun moyen d'obtenir un compte : les comptes `alpha.admin`,
`beta.admin`… n'existent que dans le domaine Keycloak importé. Le site ne propose que
l'inscription d'un client. L'équipe a décidé d'ajouter l'**inscription d'un organisateur en
libre-service**. Le sujet ne l'exige pas (module Organisateurs : événements, tarifs, ventes,
isolation, rôles, audit), mais c'est l'entrée naturelle d'une plateforme multi-tenant, et elle
touche directement l'isolation : c'est une extension assumée, pas un module de plus.

Être organisateur, c'est porter deux informations dans son jeton Keycloak (ADR 010, 016) :
l'attribut `organisation_id`, sur lequel repose la Row-Level Security, et un rôle
`organisateur-*`. Les donner revient à **créer un locataire** : la moindre erreur rattacherait un
inconnu aux données d'un autre organisateur.

Scénarios : **S-3** (isolation : 0 ligne d'un autre organisateur), **S-4** (traçabilité) et le
nouveau scénario **S-7** :

| Partie        | Contenu |
| ------------- | ------- |
| Source        | Personne qui crée un compte, honnête ou malveillante |
| Stimulus      | Crée son organisation, en essayant d'imposer un identifiant, de s'inscrire deux fois ou de rejouer la demande pendant une panne de Keycloak |
| Artefact      | Cœur (module Organisateurs), Keycloak (API d'administration), PostgreSQL (RLS) |
| Environnement | Fonctionnement normal, puis Keycloak indisponible |
| Réponse       | Le compte devient administrateur d'une organisation nouvelle, la sienne ; jamais membre d'une organisation existante ; une demande rejouée aboutit à la même organisation |
| Mesure        | 0 rattachement à une organisation existante ; 0 organisation orpheline après panne puis nouvelle tentative ; compte déjà organisateur refusé à 100 % (409) ; Keycloak indisponible : 503 en ≤ 2 s par appel |

Contraintes : Keycloak reste hors du chemin critique de la vente (ADR 010) ; l'isolation reste
faite par la base (ADR 016) ; un module du Cœur n'écrit que dans son schéma (ADR 002, 023).

## Décision

**L'inscription se fait en deux étapes, et c'est le Cœur qui crée l'organisation et attribue le
rôle, par l'API d'administration de Keycloak.**

1. **Le compte** : l'inscription standard de Keycloak (identifiant, courriel, mot de passe), dans
   l'espace « organisateur » de la page de connexion. Le compte n'a encore que le rôle `acheteur`.
2. **L'organisation** : de retour sur le site, `POST /organisateur/inscription { nomOrganisation }`
   (module Organisateurs du Cœur), pour un compte connecté **sans** `organisation_id`. Le Cœur :
   - calcule l'identifiant de l'organisation **à partir du compte** (UUID v5 de son `sub`) : une
     demande rejouée, même après une panne entre les deux écritures, retrouve la même organisation ;
   - crée la ligne `organisateurs.organisation` sous la RLS, avec sa ligne d'audit, dans une
     transaction (`ON CONFLICT DO NOTHING`) ;
   - puis, avec le compte de service du client dédié **`ticketrush-inscription`** (droits
     `manage-users` et `view-realm` seulement), fixe l'attribut `organisation_id` du compte et lui
     ajoute le rôle `organisateur-admin`. Chaque appel est idempotent, borné à 2 s, et réessayé
     avec backoff et jitter (CLAUDE.md, invariant 6). Keycloak indisponible : 503, et la demande
     se rejoue sans dommage.
3. Le navigateur renouvelle son jeton (jeton de rafraîchissement) : le nouveau jeton porte le rôle
   et l'organisation, et l'espace organisateur s'ouvre.

Ce qui ne change pas : l'identifiant d'organisation ne vient **jamais** de la demande, seulement
du compte ; un compte ne peut créer qu'une organisation et ne peut pas en rejoindre une existante
(l'ajout de membres reste hors périmètre) ; la vente n'appelle toujours pas Keycloak.

## Alternatives écartées

- **Demande d'accès validée par l'exploitant** (formulaire, puis compte créé à la main dans la
  console Keycloak). Plus prudente contre les faux organisateurs, mais personne ne peut tester le
  module de bout en bout sans intervention, et il faudrait un outil de validation.
- **Formulaire d'inscription Keycloak avec un champ « organisation »** et une extension Java
  (SPI) qui crée l'organisation. Hors de la pile imposée (TypeScript partout, ADR 020), et la
  création d'un locataire sortirait du Cœur, qui porte l'isolation.
- **Fonction « Organizations » native de Keycloak 26.** Elle remplacerait l'attribut
  `organisation_id` par sa propre revendication et ses propres rôles : tout le modèle de
  l'ADR 016, la RLS et les contrats changeraient pour une fonction annexe.
- **Réutiliser le client `ticketrush-coeur`** (celui du paiement). Son jeton part vers le faux
  prestataire : lui donner `manage-users` exposerait un droit d'administration à un autre service.

## Conséquences

- \+ Un organisateur crée son espace en une minute, et l'on peut démontrer l'isolation avec une
  organisation créée devant le comité (S-3).
- \+ Le rattachement est sûr par construction : l'identifiant d'organisation est dérivé du compte,
  jamais choisi par le client (S-7) ; l'audit enregistre la création (S-4).
- \+ Idempotent de bout en bout : une panne de Keycloak entre les deux écritures ne laisse ni
  organisation orpheline ni double organisation.
- − Le Cœur dépend de Keycloak pour l'inscription (pas pour la vente) : Keycloak arrêté, on ne
  peut plus devenir organisateur.
- − Un secret de plus (client `ticketrush-inscription`), en clair dans le Compose de
  développement, et un compte de service capable de modifier les utilisateurs : à protéger
  (dette D-035).
- − N'importe qui peut devenir organisateur, sans vérification (dette D-036) ; pas d'invitation de
  gestionnaires ni de lecteurs depuis le site.
- − Sur une base Keycloak déjà créée, le client et ses droits s'ajoutent une fois par commande
  (`infra/keycloak/README.md`) : l'import du domaine n'écrase pas un domaine existant.
