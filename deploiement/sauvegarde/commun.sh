#!/usr/bin/env bash
# Réglages communs aux scripts de sauvegarde (inclus par les autres scripts, ne se lance pas seul).
# La connexion à PostgreSQL passe par les variables standard PGHOST, PGPORT, PGUSER, PGPASSWORD et PGDATABASE.
set -euo pipefail

DOSSIER_SAUVEGARDES="${DOSSIER_SAUVEGARDES:-/sauvegardes}"
CONSERVATION_LOCALE_JOURS="${CONSERVATION_LOCALE_JOURS:-14}"
# Nom d'hôte fixe dans restic : le nom du conteneur change à chaque reconstruction.
RESTIC_HOTE="${RESTIC_HOTE:-gestion-commerciale}"
: "${PGDATABASE:?PGDATABASE (nom de la base) doit être défini}"

journal() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
echec() { journal "ERREUR : $*" >&2; exit 1; }

# La copie hors du serveur est active dès que RESTIC_REPOSITORY est renseigné.
copie_distante_active() { [ -n "${RESTIC_REPOSITORY:-}" ]; }

# Vérifie qu'un fichier est bien une sauvegarde pg_dump lisible (lecture de son sommaire, sans rien restaurer).
verifier_fichier() {
  local fichier="$1"
  [ -s "$fichier" ] || echec "fichier introuvable ou vide : $fichier"
  pg_restore --list "$fichier" > /dev/null || echec "fichier illisible par pg_restore : $fichier"
}

# Accepte un nom de fichier seul (cherché dans le dossier des sauvegardes) ou un chemin complet.
chemin_sauvegarde() {
  local f="$1"
  if [ -f "$f" ]; then echo "$f"; elif [ -f "$DOSSIER_SAUVEGARDES/$f" ]; then echo "$DOSSIER_SAUVEGARDES/$f"; else echec "sauvegarde introuvable : $f"; fi
}

# Dernière sauvegarde nocturne présente localement.
derniere_sauvegarde() {
  ls -1t "$DOSSIER_SAUVEGARDES"/base-*.dump 2>/dev/null | head -n 1
}
