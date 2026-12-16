# TicketRush — texte à lire à l'oral (≈ 11 à 12 minutes)

> **Comment lire ce texte.**
> - Les phrases sont courtes : lis **une phrase, puis respire**.
> - Les mots en **gras** sont ceux sur lesquels on appuie la voix.
> - « / » signifie une **petite pause**, et « (pause) » une vraie pause : on laisse le comité regarder l'écran.
> - Ce qui est entre **[crochets]** est un **geste à faire**, pas à dire.
> - **BASTIEN** et **P1** indiquent qui parle. Chacun doit quand même savoir lire la partie de l'autre.
> - Le temps de chaque partie est indiqué dans son titre. Total : **11 à 12 minutes** en parlant posément, écrans compris, avant la démo.

---

## 1. Ouverture — 1 min

**BASTIEN**

Bonjour à tous. / Je suis Bastien, / et voici [prénom de P1].

Nous allons vous présenter **TicketRush**, / une billetterie pour les concerts et les grands événements.

(pause)

Imaginez. / Il est 20 heures. / La vente d'un concert très attendu ouvre. / Il y a **5 000 places**, / et **50 000 personnes** qui cliquent en même temps.

La plateforme doit **tenir le choc**, / rester **équitable**, / **résister aux pannes**, / et surtout / **ne jamais vendre deux fois la même place**.

**P1**

Nous sommes deux, / et nous avons réalisé **quatre modules** : / le **Catalogue**, / les **Organisateurs**, / la **File d'attente** / et l'**Analytique** en temps réel.

Je porte **le Cœur** : / les places et les réservations. / Bastien porte **tout ce qui l'entoure** : / l'entrée dans la vente, / la plateforme / et la surveillance.

---

## 2. Notre point de départ : la qualité — 1 min

**P1**

Nous ne sommes pas partis de la technique, / mais de **la qualité**. / Nous avons écrit **une trentaine de scénarios**, / chacun avec **une mesure chiffrée**.

[Montrer : `docs/arc42/10-exigences-qualite.md`, l'arbre d'utilité]

Le plus important, / c'est **C-1** : / 50 000 acheteurs, 5 000 places, / **zéro** place vendue deux fois.

Et notre règle a été simple : / **aucun choix technique sans un scénario qui le justifie**.

---

## 3. L'architecture et nos technologies — 2 min

**BASTIEN**

[Montrer : le schéma des conteneurs, `docs/arc42/05-vues-blocs.md`]

Tout entre par **une seule porte** : / **Traefik**.

Derrière, / **quatre services** : / **la File d'attente**, / qui reçoit la foule ; / **le Cœur**, / qui gère les réservations ; / **l'Analytique**, / qui compte les ventes en direct ; / et un **faux prestataire de paiement**, / volontairement instable.

**P1**

Un mot sur nos technologies. / Chacune a **une raison simple**.

**TypeScript partout**, / avec **NestJS** : / un seul langage, / donc chacun de nous peut **lire tout le code**.

**PostgreSQL**, / parce que ses transactions et ses contraintes / **garantissent le zéro survente** / par la base elle-même.

**BASTIEN**

**Redis** pour la file : / une base en mémoire, / qui donne la position d'un acheteur / **en une seule opération**.

**Redpanda** pour les messages : / **compatible Kafka**, / mais **beaucoup plus léger**, / sans Java.

**Keycloak** pour la connexion : / un standard **éprouvé**, / qu'on n'a pas eu à coder, / et qui **sort du chemin critique** pendant le pic.

**Traefik**, / parce qu'il **découvre les services tout seul** / et limite le débit.

Et **Grafana avec OpenTelemetry**, / un standard ouvert : / on voit tout, / **sans dépendre d'un fournisseur**.

Le tout lancé par **Docker Compose**, / en **une seule commande**.

---

## 4. Nos décisions — 7 min

**P1**

Nous avons écrit **24 décisions d'architecture**, / des ADR. / Voici les plus importantes, / avec à chaque fois / **ce qu'on a choisi**, / **ce qu'on a refusé**, / et **comment on le mesure**.

### Le style : un monolithe modulaire — ADR 001 et 002

**P1**

Pour le Cœur, / nous avons choisi **un monolithe modulaire**. / Nous avons séparé un service **seulement quand un scénario l'exigeait** : / la File, / pour **monter en charge seule** ; / l'Analytique, / pour que **sa panne ne bloque jamais la vente**.

Nous avons refusé les microservices partout : / à deux, / c'était trop lourd.

Et les frontières entre modules sont **vérifiées par la CI**. / Un import interdit, / et la CI devient **rouge**.

### La cohérence du stock : zéro survente — ADR 003

**P1**

C'est **la décision la plus importante**.

Deux acheteurs cliquent sur la même place, / **à la même milliseconde**. / Qui l'obtient ?

(pause)

**C'est la base de données qui tranche.** / Pour bloquer une place, / on fait **une seule requête atomique** : / « bloque cette place, **seulement si elle est libre** ». / Le premier gagne. / Le second reçoit « place déjà prise ».

Et en plus, / une **contrainte d'unicité** : / même avec un bug, / la base **refuse** un deuxième billet.

Nous avons refusé un compteur Redis : / ça ferait **deux sources de vérité**. / Et deux vérités, / **c'est une survente**.

Surtout, / **nous le prouvons** : / une requête SQL vérifie le stock après chaque test. / Résultat : / **zéro survente, à chaque fois**, / même en saturation, / même paiement coupé.

### La communication et les pannes — ADR 005 et 007

**P1**

Quand l'acheteur paie, / il attend : / on fait **un appel direct**, / protégé par une **limite de 2 secondes** / et un **disjoncteur**.

Pour tout le reste, / on envoie **des messages**. / Et on les écrit **dans la même transaction que la vente**, / pour ne **jamais** en perdre.

**BASTIEN**

Et on l'a testé. / Nous avons **coupé le paiement** en pleine vente : / la file a continué **sans erreur**, / et **aucun billet** n'a été émis sans paiement.

Nous avons **coupé l'Analytique** deux minutes : / **zéro erreur** pour les acheteurs, / et elle a **tout rattrapé en 25 secondes**.

### La sécurité — ADR 010, 011 et 012

**BASTIEN**

L'acheteur se connecte avec **Keycloak**, / **avant** l'ouverture. / Pendant le pic, / nos services vérifient son identité **seuls**, / sans redemander à Keycloak.

Une fois admis, / il reçoit **un jeton d'accès** : / **signé**, / valable **10 minutes**, / et **utilisable une seule fois**. / Celui qui réutilise le jeton d'un ami / est **refusé**.

Contre les robots, / **quatre barrières** : / une limite de débit, / une **petite énigme de calcul** invisible pour un humain, / un compte obligatoire, / et **une seule place dans la file par compte**.

### La File d'attente : l'équité — ADR 008 et 009

**BASTIEN**

Léa arrive **deux heures avant**. / Hugo, **cinq minutes avant**. / À l'ouverture, / **aucun des deux n'est avantagé** : / tous ceux qui arrivent avant / reçoivent une position **tirée au sort**.

Ensuite, / la File fait entrer les gens **à un débit fixe**, / comme un videur à l'entrée d'une salle. / Ça **protège la base** qui garde les places.

La file est dans **Redis**. / Alors nous avons **redémarré Redis en pleine vente** : / les admissions sont reparties en **4 secondes**, / pour un objectif de 30.

### Les modules du Cœur — ADR 014 et 016

**P1**

Deux décisions rapides.

La **recherche** lit **une base à part**, / Meilisearch, / pour ne **jamais ralentir la vente**. / Mais l'état d'une place, / lui, / n'est **jamais** en cache.

Et pour les **organisateurs**, / c'est **PostgreSQL** qui isole chaque entreprise, / ligne par ligne. / Un test en CI le prouve : / Alpha qui demande les données de Beta / obtient **zéro ligne**.

### La fiabilité — ADR 018 et 021

**BASTIEN**

Nous surveillons **cinq objectifs de service** dans Grafana. / Mais **le zéro survente n'est pas un objectif** : / c'est un **invariant**. / Une seule survente, / et l'alerte part immédiatement.

Nous avons arrêté la File deux minutes : / l'alerte s'est déclenchée en **90 secondes**.

Et à chaque modification, / la CI vérifie **les frontières**, / **les contrats** / et **la performance**.

---

## 5. Ce que nous assumons — 1 min

**P1**

Soyons transparents.

**PostgreSQL est unique.** / S'il tombe, / la vente s'arrête. / C'est voulu : / **mieux vaut ne pas vendre que vendre deux fois**.

**BASTIEN**

Nous avons fait le test complet : / **50 000 acheteurs** / pour **5 000 places**. / Le stock a été **vendu en entier**, / avec **plus de 63 000 tentatives** sur des places déjà prises, / et **pas une seule survente**.

Notre limite, / ce sont **les temps de réponse**. / Tout tourne sur **une seule machine**, / et le Cœur sature. / La solution est connue : / **plusieurs instances du Cœur**, / comme nous l'avons déjà fait pour la File.

Toutes ces limites sont **écrites** dans notre registre de dette. / **Aucune n'est cachée.**

---

## 6. Vers la démo — 30 s

**BASTIEN**

Place à la démonstration : / **5 000 places**, / face à **[nombre] acheteurs virtuels**.

Pendant le test, / **c'est vous qui avez la main** : / arrêtez le service de votre choix, / ou coupez le paiement.

(pause)

Et à la fin, / nous prouverons / qu'**aucune place n'a été vendue deux fois**.

[Passer à `DEMO.md`]

---

## Si on perd le fil

> 1. « **La base de données tranche** : une place, un billet. »
> 2. « **On n'a séparé un service que quand un scénario l'exigeait.** »
> 3. « **Nous ne faisons pas que l'affirmer : nous l'avons mesuré.** »
