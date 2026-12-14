#!/usr/bin/env bash
# Test de restauration (à faire au moins une fois par mois, et après chaque changement de serveur) :
# la sauvegarde est restaurée dans une base TEMPORAIRE, jamais dans la base de travail.
# On compte les factures et on recalcule toute la chaîne du journal d'audit, puis la base temporaire est supprimée.
#   ./tester-restauration.sh                    dernière sauvegarde du serveur
#   ./tester-restauration.sh <fichier.dump>     une sauvegarde précise du serveur
#   ./tester-restauration.sh --distant latest   la dernière copie hors serveur (teste aussi restic et le stockage S3)
set -euo pipefail
cd "$(dirname "$0")"
POSTGRES_PASSWORD="$(grep -E '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)"

fichier=""
if [ "${1:-}" = "--distant" ]; then
  fichier="$(docker compose exec -T sauvegarde recuperer-distant.sh "${2:-latest}" < /dev/null | tail -n 1)"
elif [ $# -ge 1 ]; then
  fichier="$1"
fi

base="verif_restauration_$(date +%Y%m%d%H%M%S)"
supprimer() { docker compose exec -T sauvegarde dropdb --maintenance-db=postgres --if-exists --force "$base" < /dev/null || true; }
trap supprimer EXIT

# 1. Restauration dans la base temporaire et premiers comptages (factures, liens du journal).
docker compose exec -T -e GARDER_BASE=oui -e BASE_TEMPORAIRE="$base" sauvegarde verifier-restauration.sh ${fichier:+"$fichier"} < /dev/null

# 2. Recalcul complet des empreintes SHA-256 du journal d'audit par l'application elle-même.
echo "Recalcul de la chaîne du journal d'audit…"
docker compose run --rm --no-deps -T \
  -e DATABASE_URL="postgresql://gc:${POSTGRES_PASSWORD}@postgres:5432/${base}" \
  app node dist/outils/verifierBase.js < /dev/null

echo "Test de restauration réussi : la sauvegarde est complète et le journal d'audit est intact."
