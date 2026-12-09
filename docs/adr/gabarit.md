# ADR NNN — Titre court, à l'infinitif ou nominal

Statut : Proposé (AAAA-MM-JJ) · Responsable : P1|P2 [· remplace l'ADR X]

<!--
Gabarit du cours (CLAUDE.md §5), aussi pour l'exercice « nouvelle exigence, ADR en 20 minutes »
de la soutenance. Minutage conseillé :
  3 min  Contexte : l'exigence, le ou les scénarios de qualité touchés (en créer un si besoin,
         en six parties, mesure chiffrée), les ADR existants concernés.
  5 min  Options : 2 ou 3 alternatives réalistes, chacune jugée sur les scénarios (H, H).
  4 min  Décision : ce qu'on fait, où dans le système (conteneur, module), quel contrat change.
  5 min  Conséquences + et − (dont le coût et la dette acceptée), ADR remplacés ou complétés,
         impact sur la vue C4 et sur le test de charge.
  3 min  Relecture : la décision tient-elle C-1 (zéro survente) et P-1 (pic) ?
Copier ce fichier en docs/adr/NNNN-titre.md, puis l'ajouter à docs/adr/liste-adr.md.
-->

## Contexte

Quelle exigence, pour qui, pourquoi maintenant. Scénarios de qualité concernés (ex. C-1, P-2) et
nouveau scénario si l'exigence en crée un :

| Partie        | Contenu |
| ------------- | ------- |
| Source        |         |
| Stimulus      |         |
| Artefact      |         |
| Environnement |         |
| Réponse       |         |
| Mesure        |         |

Contraintes : ADR existants à respecter (003 zéro survente, 005 communication, 002 frontières…).

## Décision

Ce que nous faisons, en phrases actives. Où (conteneur, module du Cœur, contrat). Ce qui ne change
pas.

## Alternatives écartées

- **Option A** : … — écartée parce que (scénario, coût, risque).
- **Option B** : … — écartée parce que …

## Conséquences

- \+ …
- \+ …
- − … (coût, complexité, dette inscrite au registre : D-0XX)
- − …
