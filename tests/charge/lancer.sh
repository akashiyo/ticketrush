#!/usr/bin/env bash
# Mise en vente sous charge puis preuve de zéro survente, en une commande (scénario C-1).
#   tests/charge/lancer.sh            50 000 acheteurs (variable ACHETEURS pour changer)
# Le contrôle SQL tourne même si des seuils k6 échouent : la cohérence se vérifie dans tous les cas.
#
# Toute la sortie (résumé k6 et contrôle de survente) est aussi enregistrée, en UTF-8, dans
# tests/charge/resultats/AAAA-MM-JJ_HHhMM_<N>-acheteurs.txt (dossier ignoré par git ; variable
# RESULTAT pour choisir un autre fichier). C'est bash qui écrit le fichier : il reste lisible quel
# que soit le terminal qui lance le script (PowerShell 5 abîmerait l'encodage d'un « | Tee-Object »).
set -uo pipefail

DOSSIER="$(cd "$(dirname "$0")" && pwd)"
ACHETEURS="${ACHETEURS:-50000}"
export ACHETEURS
RESULTAT="${RESULTAT:-$DOSSIER/resultats/$(date +%Y-%m-%d_%Hh%M)_${ACHETEURS}-acheteurs.txt}"
mkdir -p "$(dirname "$RESULTAT")"

{
  echo "Test de charge TicketRush : ${ACHETEURS} acheteurs, lancé le $(date '+%d/%m/%Y à %H:%M:%S')"
  echo
} | tee "$RESULTAT"

k6 run "$DOSSIER/mise-en-vente.js" 2>&1 | tee -a "$RESULTAT"
resultat_k6=${PIPESTATUS[0]}

"$DOSSIER/verifier-survente.sh" 2>&1 | tee -a "$RESULTAT"
resultat_sql=${PIPESTATUS[0]}

{
  echo
  echo "Seuils k6 : $([ "$resultat_k6" -eq 0 ] && echo "tous respectés" || echo "au moins un seuil manqué (code $resultat_k6)")"
  echo "Contrôle de survente : $([ "$resultat_sql" -eq 0 ] && echo "zéro survente" || echo "ÉCHEC (code $resultat_sql)")"
  echo "Résultat enregistré dans : $RESULTAT"
} | tee -a "$RESULTAT"

if [ "$resultat_sql" -ne 0 ]; then exit "$resultat_sql"; fi
exit "$resultat_k6"
