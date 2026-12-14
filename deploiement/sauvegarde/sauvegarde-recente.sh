#!/usr/bin/env bash
# Contrôle de santé du conteneur « sauvegarde » : en bonne santé si une sauvegarde a réussi depuis moins de 26 heures.
# « docker compose ps » affiche alors « healthy », sinon « unhealthy ».
fichier="${DOSSIER_SAUVEGARDES:-/sauvegardes}/.derniere-reussite"
[ -n "$(find "$fichier" -mmin -1560 2>/dev/null)" ] || { echo "Aucune sauvegarde réussie depuis 26 heures."; exit 1; }
echo "Dernière sauvegarde réussie : $(cat "$fichier")"
