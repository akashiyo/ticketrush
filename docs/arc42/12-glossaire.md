# 12. Glossaire (langage omniprésent)

> Version finale, alignée sur le [mur final de l'Event Storming](../domaine/event-storming.md)
> (15/12/2026). Un terme = un sens, dans un contexte donné. Les mêmes mots sont utilisés dans le
> code (`siege`, `billet`, `reservation`…). Les quatre termes qui avaient deux noms ou deux sens
> (événement, place / siège, jeton d'accès / d'admission) sont tranchés ci-dessous.

| Terme                         | Contexte         | Définition                                                                                     |
| ----------------------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| **Acheteur**                  | Tous             | Personne connectée qui cherche, attend, réserve et paie. Un compte = un acheteur              |
| **Organisation**              | Organisateurs    | Le client de TicketRush (producteur, club, salle). C'est l'unité d'isolation des données (tenant). Créée par l'inscription d'un organisateur, qui en devient administrateur (ADR 024) |
| **Organisateur**              | Organisateurs    | Membre d'une organisation, avec le rôle admin, gestionnaire ou lecteur                         |
| **Exploitant**                | Exploitation     | Membre de l'équipe TicketRush qui surveille et pilote la plateforme pour tous les organisateurs |
| **Événement**                 | Catalogue, Organisateurs | Le spectacle mis en vente : concert, match, à une date, dans une salle (`evenementId`). **Règle d'usage** : employé seul, « événement » désigne toujours le spectacle |
| **Événement du domaine**      | Tous             | Un fait passé, au participe passé (`PlaceBloquee`, `BilletEmis`). Toujours écrit avec « du domaine », ou par son nom. **Publié** s'il franchit une frontière de contexte (contrat AsyncAPI), **interne** sinon |
| **Salle**                     | Catalogue        | Lieu physique qui accueille des événements                                                      |
| **Plan de salle**             | Catalogue        | Découpage d'une salle en catégories et en places pour un événement                              |
| **Catégorie**                 | Catalogue        | Groupe de places au même tarif : « Fosse », « Catégorie 1 »…                                   |
| **Place**                     | Réservation      | L'unité vendue, numérotée ou non. C'est le terme du domaine. La table s'appelle `siege` pour les deux cas (nom technique historique) |
| **Siège**                     | Réservation      | Une **place numérotée**, choisie par l'acheteur sur le plan (rang, numéro) |
| **Placement libre** (fosse)   | Réservation      | Catégorie de places non numérotées : la place est attribuée automatiquement au blocage |
| **Tarif**                     | Organisateurs    | Prix d'une catégorie pour un événement                                                          |
| **Mise en vente** (vente)     | File, Réservation | La période pendant laquelle les places d'un événement sont vendues, à partir de l'ouverture   |
| **Ouverture**                 | File d'attente   | L'instant où les admissions commencent, fixé par l'organisateur sur son événement (à la publication s'il ne le fixe pas) |
| **Salle d'attente**           | File d'attente   | Page où patientent les acheteurs arrivés avant l'ouverture. Leur rang est tiré au sort         |
| **File (d'attente)**          | File d'attente   | L'ordre de passage des acheteurs d'une vente. Une seule position par compte                    |
| **Position**                  | File d'attente   | Rang de l'acheteur dans la file, avec son temps d'attente estimé                               |
| **Admission**                 | File d'attente   | Sortie de la file : l'acheteur reçoit le droit de réserver. Une admission n'est **pas** une réservation |
| **Débit d'admission**         | File d'attente   | Nombre d'acheteurs admis par seconde. Réglage de capacité                                       |
| **Défi (preuve de travail)**  | File d'attente   | Calcul imposé au navigateur avant l'entrée dans la file, contre les robots (ALTCHA)            |
| **Jeton d'accès**             | File → Réservation | JWT signé par la File à l'**admission** : acheteur, vente, valable 10 min, consommé par un blocage réussi (rendu si la place est prise). Terme retenu, celui du code et de l'API (`jetonAcces`, en-tête `Jeton-Acces`) ; « jeton d'admission » ne s'emploie plus |
| **Blocage**                   | Réservation      | Réservation temporaire d'une place pour un acheteur, pendant 10 min, le temps de payer          |
| **Expiration**                | Réservation      | Fin d'un blocage non payé : la place redevient réservable                                       |
| **Réservation**               | Réservation      | La place bloquée par un acheteur et son paiement (une place par réservation, D-017). Statuts : en attente de paiement, payée, expirée, à rembourser |
| **Paiement**                  | Réservation      | Demande de débit au prestataire, identifiée par une clé d'idempotence                           |
| **Billet**                    | Réservation      | Preuve d'achat d'une place, émise après paiement accepté. Une place = au plus un billet          |
| **Survente**                  | Réservation      | Vendre une place deux fois, ou plus de billets que de places. Interdit : c'est l'invariant de C-1 |
| **Journal d'audit**           | Organisateurs    | Trace en ajout seul de chaque modification du back-office : qui, quoi, quand, avant, après     |
