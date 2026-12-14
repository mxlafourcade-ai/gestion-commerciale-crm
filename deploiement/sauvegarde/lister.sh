#!/usr/bin/env bash
# Liste les sauvegardes locales et, si elle est configurée, les sauvegardes distantes (restic).
source "$(dirname "$0")/commun.sh"
echo "== Sauvegardes sur le serveur ($DOSSIER_SAUVEGARDES) =="
ls -1sh --time-style=+ "$DOSSIER_SAUVEGARDES"/*.dump 2>/dev/null | sed "s#$DOSSIER_SAUVEGARDES/##" || echo "(aucune)"
if [ -f "$DOSSIER_SAUVEGARDES/.derniere-reussite" ]; then echo "Dernière sauvegarde réussie : $(cat "$DOSSIER_SAUVEGARDES/.derniere-reussite")"; fi
if copie_distante_active; then
  echo
  echo "== Sauvegardes hors du serveur ($RESTIC_REPOSITORY) =="
  restic snapshots --host "$RESTIC_HOTE" --tag base --compact
fi
