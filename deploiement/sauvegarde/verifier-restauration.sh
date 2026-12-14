#!/usr/bin/env bash
# Test de restauration : restaure une sauvegarde dans une base TEMPORAIRE (jamais dans la base de travail),
# compte les factures et les entrées du journal d'audit, puis supprime la base temporaire.
#   verifier-restauration.sh [fichier.dump]          (par défaut : la dernière sauvegarde)
# Avec GARDER_BASE=oui, la base temporaire est conservée (pour une vérification complémentaire,
# par exemple la chaîne du journal d'audit, faite par deploiement/tester-restauration.sh) : la supprimer ensuite avec
#   dropdb --force <nom affiché>
source "$(dirname "$0")/commun.sh"

if [ $# -ge 1 ]; then fichier="$(chemin_sauvegarde "$1")"; else fichier="$(derniere_sauvegarde)"; fi
[ -n "$fichier" ] || echec "aucune sauvegarde trouvée dans $DOSSIER_SAUVEGARDES"
verifier_fichier "$fichier"

base="${BASE_TEMPORAIRE:-verif_restauration_$(date +%Y%m%d%H%M%S)}"
[ "$base" != "$PGDATABASE" ] || echec "la base temporaire ne peut pas porter le nom de la base de travail"
nettoyer() { [ "${GARDER_BASE:-non}" = "oui" ] || dropdb --maintenance-db=postgres --if-exists --force "$base"; }
trap nettoyer EXIT

journal "Restauration de $(basename "$fichier") dans la base temporaire « $base »"
createdb --maintenance-db=postgres "$base"
pg_restore --no-owner --exit-on-error --dbname="$base" "$fichier"

requete() { psql --no-psqlrc --quiet --tuples-only --no-align --dbname="$base" --command="$1"; }
factures=$(requete "SELECT count(*) FROM \"PieceVente\" WHERE type = 'FACTURE'")
validees=$(requete "SELECT count(*) FROM \"PieceVente\" WHERE type = 'FACTURE' AND statut = 'VALIDEE'")
journal_audit=$(requete "SELECT count(*) FROM \"JournalAudit\"")
# Contrôle simple du chaînage : chaque entrée (sauf la première) doit pointer sur l'empreinte de l'entrée précédente.
# Le recalcul complet des empreintes SHA-256 est fait par l'outil verifierBase de l'API.
liens_rompus=$(requete "SELECT count(*) FROM (SELECT precedente, lag(empreinte) OVER (ORDER BY id) AS attendue, row_number() OVER (ORDER BY id) AS rang FROM \"JournalAudit\") j WHERE (rang = 1 AND precedente IS NOT NULL) OR (rang > 1 AND precedente IS DISTINCT FROM attendue)")
migrations=$(requete "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")

journal "Factures : $factures (dont $validees validées)"
journal "Journal d'audit : $journal_audit entrées, liens rompus : $liens_rompus"
journal "Migrations appliquées : $migrations"
[ "$liens_rompus" = "0" ] || echec "la chaîne du journal d'audit est rompue dans cette sauvegarde"
[ "${GARDER_BASE:-non}" = "oui" ] && journal "Base temporaire conservée : $base"
journal "Test de restauration réussi."
