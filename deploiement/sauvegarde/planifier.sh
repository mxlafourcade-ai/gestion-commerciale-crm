#!/usr/bin/env bash
# Planification des sauvegardes (processus principal du conteneur « sauvegarde ») :
# une sauvegarde chaque nuit à HEURE_SAUVEGARDE (heure de Paris), et une tout de suite au démarrage
# si la dernière réussie date de plus de 24 heures. Plus simple qu'un cron dans un conteneur :
# les variables d'environnement sont transmises telles quelles et les journaux vont dans « docker compose logs ».
source "$(dirname "$0")/commun.sh"

HEURE_SAUVEGARDE="${HEURE_SAUVEGARDE:-02:30}"
[[ "$HEURE_SAUVEGARDE" =~ ^[0-2][0-9]:[0-5][0-9]$ ]] || echec "HEURE_SAUVEGARDE doit être au format HH:MM (ex. 02:30)"
mkdir -p "$DOSSIER_SAUVEGARDES"
trap 'journal "Arrêt demandé."; exit 0' TERM INT

lancer() {
  # Un échec ne doit pas arrêter la planification : il est écrit dans les journaux
  # et le conteneur passe « unhealthy » (voir sauvegarde-recente.sh).
  "$(dirname "$0")/sauvegarder.sh" || journal "ERREUR : la sauvegarde a échoué (voir les lignes ci-dessus)." >&2
}

if [ -z "$(find "$DOSSIER_SAUVEGARDES" -maxdepth 1 -name .derniere-reussite -mmin -1440 2>/dev/null)" ]; then
  journal "Aucune sauvegarde réussie depuis 24 h : sauvegarde immédiate."
  lancer
fi

while true; do
  maintenant=$(date +%s)
  prochaine=$(date -d "today $HEURE_SAUVEGARDE" +%s)
  [ "$prochaine" -gt "$maintenant" ] || prochaine=$(date -d "tomorrow $HEURE_SAUVEGARDE" +%s)
  journal "Prochaine sauvegarde : $(date -d "@$prochaine" '+%Y-%m-%d %H:%M')."
  sleep $((prochaine - maintenant)) &
  wait $!   # « wait » plutôt que « sleep » seul : le conteneur s'arrête tout de suite sur « docker compose stop »
  lancer
done
