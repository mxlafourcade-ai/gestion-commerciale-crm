#!/usr/bin/env bash
# Restaure une sauvegarde dans la base de travail, en remplaçant TOUTES les données actuelles.
#   ./restaurer.sh                         liste les sauvegardes disponibles (serveur et hors serveur)
#   ./restaurer.sh base-2027-01-15_023000.dump      restaure une sauvegarde du serveur
#   ./restaurer.sh --distant latest        restaure la dernière copie hors serveur (ou un identifiant restic)
# Étapes : confirmation, arrêt de l'application, copie de sécurité de la base actuelle,
# restauration, redémarrage de l'application (qui applique les migrations manquantes).
set -euo pipefail
cd "$(dirname "$0")"
# Les commandes « docker compose exec » reçoivent < /dev/null : sinon elles liraient ce que vous tapez.

if [ $# -eq 0 ]; then
  docker compose exec -T sauvegarde lister.sh < /dev/null
  echo
  echo "Pour restaurer : ./restaurer.sh <nom du fichier>   ou   ./restaurer.sh --distant <identifiant|latest>"
  exit 0
fi

if [ "$1" = "--distant" ]; then
  [ $# -eq 2 ] || { echo "Indiquez l'identifiant de la sauvegarde distante, ou « latest »."; exit 1; }
  echo "Récupération de la sauvegarde distante « $2 »…"
  fichier="$(docker compose exec -T sauvegarde recuperer-distant.sh "$2" < /dev/null | tail -n 1)"
else
  fichier="$1"
fi

echo
echo "ATTENTION : toutes les données actuelles de la gestion commerciale vont être remplacées"
echo "par le contenu de : $fichier"
echo "(une copie de sécurité de l'état actuel sera prise juste avant)."
read -r -p "Pour confirmer, tapez RESTAURER en majuscules : " reponse
[ "$reponse" = "RESTAURER" ] || { echo "Abandon : rien n'a été modifié."; exit 1; }

echo "Arrêt de l'application pendant la restauration…"
docker compose stop app
# Quoi qu'il arrive, l'application est relancée à la fin.
trap 'echo "Redémarrage de l’application…"; docker compose start app' EXIT
docker compose exec -T sauvegarde restaurer-base.sh "$fichier" --confirmer < /dev/null
# Ménage : copies rapatriées depuis le stockage distant.
docker compose exec -T sauvegarde rm -rf /sauvegardes/distant < /dev/null
echo "Restauration réussie. L'application redémarre ; vérifiez avec : docker compose ps"
