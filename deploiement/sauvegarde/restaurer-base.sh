#!/usr/bin/env bash
# Restaure une sauvegarde PAR-DESSUS la base de travail (PGDATABASE).
# À lancer via deploiement/restaurer.sh, qui arrête l'application avant et la relance après.
#   restaurer-base.sh <fichier.dump> --confirmer
# Avant d'écraser quoi que ce soit, une copie de sécurité de la base actuelle est prise
# (avant-restauration-<date>.dump) : on peut donc revenir en arrière.
source "$(dirname "$0")/commun.sh"

[ $# -eq 2 ] && [ "$2" = "--confirmer" ] || echec "usage : restaurer-base.sh <fichier.dump> --confirmer (la base « $PGDATABASE » sera remplacée)"
fichier="$(chemin_sauvegarde "$1")"
verifier_fichier "$fichier"

umask 077
securite="$DOSSIER_SAUVEGARDES/avant-restauration-$(date '+%Y-%m-%d_%H%M%S').dump"
journal "Copie de sécurité de la base actuelle : $securite"
pg_dump --format=custom --no-owner --file="$securite" "$PGDATABASE"
verifier_fichier "$securite"

journal "Remplacement de la base « $PGDATABASE » par $fichier"
# --force coupe les connexions encore ouvertes ; on se connecte à la base « postgres » pour pouvoir supprimer l'autre.
dropdb --maintenance-db=postgres --if-exists --force "$PGDATABASE"
createdb --maintenance-db=postgres "$PGDATABASE"
pg_restore --no-owner --exit-on-error --dbname="$PGDATABASE" "$fichier"
journal "Restauration terminée. Copie de sécurité de l'état précédent : $(basename "$securite")"
