#!/usr/bin/env bash
# Sauvegarde de la base : pg_dump au format « custom » (compressé, restaurable table par table),
# conservé localement CONSERVATION_LOCALE_JOURS jours (14 par défaut), puis copie chiffrée hors du serveur
# avec restic (rétention : 7 sauvegardes quotidiennes, 8 hebdomadaires, 12 mensuelles).
# Seule la base est sauvegardée : les fichiers audio temporaires (volume « audio ») ne le sont jamais.
source "$(dirname "$0")/commun.sh"

mkdir -p "$DOSSIER_SAUVEGARDES"
umask 077   # sauvegardes lisibles par root uniquement : elles contiennent toutes les données
horodatage="$(date '+%Y-%m-%d_%H%M%S')"
fichier="$DOSSIER_SAUVEGARDES/base-$horodatage.dump"
temporaire="$fichier.en-cours"
trap 'rm -f "$temporaire"' EXIT

journal "Sauvegarde de la base « $PGDATABASE » vers $fichier"
pg_dump --format=custom --compress=6 --no-owner --file="$temporaire" "$PGDATABASE"
verifier_fichier "$temporaire"
mv "$temporaire" "$fichier"
journal "Fichier local prêt ($(du -h "$fichier" | cut -f1))."

# Ménage local : sauvegardes de plus de N jours (y compris les copies de sécurité prises avant une restauration).
find "$DOSSIER_SAUVEGARDES" -maxdepth 1 -type f -name '*.dump' -mtime "+$((CONSERVATION_LOCALE_JOURS - 1))" -print -delete \
  | sed 's/^/  supprimée (plus de '"$CONSERVATION_LOCALE_JOURS"' jours) : /'

if copie_distante_active; then
  : "${RESTIC_PASSWORD:?RESTIC_PASSWORD est obligatoire pour chiffrer la copie distante}"
  # Création du dépôt chiffré au premier passage (code 10 de restic : le dépôt n'existe pas encore).
  etat=0
  restic cat config > /dev/null 2>&1 || etat=$?
  if [ "$etat" -eq 10 ]; then
    journal "Initialisation du dépôt restic $RESTIC_REPOSITORY"
    restic init
  elif [ "$etat" -ne 0 ]; then
    echec "stockage distant injoignable ou mot de passe restic incorrect ($RESTIC_REPOSITORY) : la copie locale est faite, pas la copie distante"
  fi
  journal "Copie chiffrée vers $RESTIC_REPOSITORY"
  restic backup --host "$RESTIC_HOTE" --tag base --no-scan "$fichier"
  # Le nom du fichier change chaque nuit : on regroupe par hôte et étiquette, sinon rien ne serait jamais oublié.
  restic forget --host "$RESTIC_HOTE" --tag base --group-by host,tags \
    --keep-daily 7 --keep-weekly 8 --keep-monthly 12 --prune
  # Contrôle d'intégrité d'un échantillon des données distantes (1/20e à chaque passage).
  restic check --read-data-subset=1/20
else
  journal "ATTENTION : RESTIC_REPOSITORY non renseigné, aucune copie hors du serveur."
fi

date '+%Y-%m-%d %H:%M:%S' > "$DOSSIER_SAUVEGARDES/.derniere-reussite"
journal "Sauvegarde terminée."
