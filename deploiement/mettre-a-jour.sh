#!/usr/bin/env bash
# Met à jour le logiciel : récupère la dernière version, reconstruit et relance.
# Une sauvegarde est faite juste avant. Les migrations de la base s'appliquent au redémarrage.
set -euo pipefail
cd "$(dirname "$0")"

echo "1/4 Sauvegarde avant mise à jour…"
docker compose exec -T sauvegarde sauvegarder.sh < /dev/null
echo "2/4 Récupération de la dernière version…"
git pull --ff-only
echo "3/4 Reconstruction et redémarrage…"
docker compose up -d --build
echo "4/4 Ménage des anciennes images…"
docker image prune -f > /dev/null
docker compose ps
echo "Mise à jour terminée. Si un service n'est pas « healthy » d'ici deux minutes : docker compose logs app"
