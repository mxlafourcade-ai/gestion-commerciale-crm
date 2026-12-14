#!/usr/bin/env bash
# Rapatrie une sauvegarde depuis la copie chiffrée hors du serveur (restic).
#   recuperer-distant.sh [identifiant | latest]
# Sans argument : liste les sauvegardes distantes disponibles.
# Le fichier est déposé dans <dossier des sauvegardes>/distant/ ; son chemin est affiché sur la dernière ligne.
source "$(dirname "$0")/commun.sh"
copie_distante_active || echec "RESTIC_REPOSITORY n'est pas renseigné dans .env"

if [ $# -eq 0 ]; then
  restic snapshots --host "$RESTIC_HOTE" --tag base
  exit 0
fi
cible="$DOSSIER_SAUVEGARDES/distant/$1"
rm -rf "$cible"
mkdir -p "$cible"
trap '[ -n "$(find "$cible" -name "*.dump" 2>/dev/null)" ] || rm -rf "$cible"' EXIT
umask 077
restic restore "$1" --host "$RESTIC_HOTE" --tag base --target "$cible" >&2
fichier="$(find "$cible" -type f -name '*.dump' | head -n 1)"
[ -n "$fichier" ] || echec "aucune sauvegarde dans l'instantané $1"
verifier_fichier "$fichier"
echo "$fichier"
