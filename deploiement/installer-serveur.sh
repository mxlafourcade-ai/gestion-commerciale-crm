#!/usr/bin/env bash
# =====================================================================
#  Préparation et sécurisation d'un serveur Ubuntu 24.04 neuf
# =====================================================================
# À lancer une fois, en administrateur, juste après la commande du VPS :
#     sudo bash installer-serveur.sh [nom_utilisateur]      (par défaut : gestion)
# Le script peut être relancé sans risque (idempotent) : il ne refait que ce qui manque.
#
# Ce qu'il fait :
#   1. met le système à jour et règle le fuseau horaire (Paris) ;
#   2. installe Docker (dépôt officiel) avec une rotation des journaux ;
#   3. crée un utilisateur non-root, autorisé à utiliser Docker et sudo, avec vos clés SSH ;
#   4. active le pare-feu (ports 22, 80 et 443 seulement), fail2ban et les mises à jour de sécurité automatiques ;
#   5. désactive la connexion SSH par mot de passe et la connexion directe de root,
#      UNIQUEMENT si une clé SSH valide est installée pour le nouvel utilisateur.
set -euo pipefail

UTILISATEUR="${1:-gestion}"
export DEBIAN_FRONTEND=noninteractive

etape() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
info() { printf '    %s\n' "$*"; }
alerte() { printf '\n\033[1;31m!!! %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "À lancer en administrateur : sudo bash $0"; exit 1; }
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || alerte "Ce script est prévu pour Ubuntu 24.04 (système détecté : ${PRETTY_NAME:-inconnu}). On continue."
[[ "$UTILISATEUR" =~ ^[a-z][a-z0-9_-]{1,31}$ ]] || { echo "Nom d'utilisateur invalide : $UTILISATEUR"; exit 1; }

# ---------------------------------------------------------------------
etape "1. Mise à jour du système"
apt-get update -q
apt-get -y -q -o Dpkg::Options::="--force-confold" full-upgrade
apt-get install -y -q ca-certificates curl git openssl ufw fail2ban python3-systemd unattended-upgrades
timedatectl set-timezone Europe/Paris || true
info "Système à jour, fuseau horaire : Europe/Paris."

# Fichier d'échange de 2 Go : évite un manque de mémoire pendant la construction de l'application.
if ! swapon --show | grep -q .; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile > /dev/null
  fi
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  info "Fichier d'échange de 2 Go activé."
fi

# ---------------------------------------------------------------------
etape "2. Docker"
if ! command -v docker > /dev/null || ! docker compose version > /dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Journaux des conteneurs limités (5 fichiers de 10 Mo par conteneur) pour ne pas remplir le disque.
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" }
}
JSON
  systemctl restart docker
fi
systemctl enable --now docker > /dev/null 2>&1
info "$(docker --version) / $(docker compose version)"

# ---------------------------------------------------------------------
etape "3. Utilisateur « $UTILISATEUR »"
if ! id "$UTILISATEUR" > /dev/null 2>&1; then
  adduser --disabled-password --gecos "Gestion commerciale" "$UTILISATEUR" > /dev/null
  info "Utilisateur créé."
fi
usermod -aG sudo,docker "$UTILISATEUR"
info "Membre des groupes sudo et docker (docker donne des droits équivalents à l'administrateur : à réserver à ce compte)."

# Reprend les clés SSH déjà autorisées (compte root et compte de l'hébergeur, ex. « ubuntu » chez OVHcloud).
dossier_ssh="/home/$UTILISATEUR/.ssh"
cles="$dossier_ssh/authorized_keys"
install -d -m 700 -o "$UTILISATEUR" -g "$UTILISATEUR" "$dossier_ssh"
touch "$cles"
for source in /root/.ssh/authorized_keys ${SUDO_USER:+/home/$SUDO_USER/.ssh/authorized_keys} /home/ubuntu/.ssh/authorized_keys; do
  [ -f "$source" ] && [ "$source" != "$cles" ] || continue
  # Les lignes « no-port-forwarding,…,command="echo 'Please login as…'" » de certaines images cloud sont ignorées.
  grep -E '^(ssh-|ecdsa-|sk-)' "$source" | while read -r ligne; do
    grep -qxF "$ligne" "$cles" || echo "$ligne" >> "$cles"
  done || true
done
chown "$UTILISATEUR:$UTILISATEUR" "$cles"
chmod 600 "$cles"

# Mot de passe du compte : sert uniquement à « sudo » (jamais à la connexion SSH).
if [ "$(passwd -S "$UTILISATEUR" | awk '{print $2}')" != "P" ]; then
  if [ -t 0 ]; then
    echo "    Choisissez le mot de passe de « $UTILISATEUR » (il sera demandé par sudo, pas pour se connecter) :"
    until passwd "$UTILISATEUR"; do echo "    Recommencez."; done
  else
    alerte "Aucun mot de passe pour « $UTILISATEUR » : lancez « sudo passwd $UTILISATEUR » pour pouvoir utiliser sudo."
  fi
fi

# ---------------------------------------------------------------------
etape "4. Pare-feu, fail2ban et mises à jour automatiques"
ufw default deny incoming > /dev/null
ufw default allow outgoing > /dev/null
ufw allow 22/tcp comment 'SSH' > /dev/null
ufw allow 80/tcp comment 'HTTP (certificat et redirection)' > /dev/null
ufw allow 443/tcp comment 'HTTPS' > /dev/null
ufw allow 443/udp comment 'HTTPS (HTTP/3)' > /dev/null
ufw --force enable > /dev/null
info "Pare-feu actif : seuls 22, 80 et 443 sont ouverts."
info "Remarque : Docker ouvre lui-même les ports qu'il publie ; docker-compose.yml ne publie que 80 et 443."

cat > /etc/fail2ban/jail.local <<'CONF'
# Bannit 1 heure une adresse après 5 échecs de connexion SSH en 10 minutes.
[DEFAULT]
backend = systemd
bantime = 1h
findtime = 10m
maxretry = 5

[sshd]
enabled = true
CONF
systemctl enable fail2ban > /dev/null 2>&1
systemctl restart fail2ban
info "fail2ban actif pour SSH."

cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
CONF
# Redémarrage automatique à 4 h 30 si une mise à jour l'exige (noyau) ; les conteneurs repartent seuls.
cat > /etc/apt/apt.conf.d/52gestion-commerciale <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF
systemctl enable --now unattended-upgrades > /dev/null 2>&1
info "Mises à jour de sécurité installées automatiquement chaque jour."

# ---------------------------------------------------------------------
etape "5. Connexion SSH"
cles_valides=0
if [ -s "$cles" ]; then
  cles_valides=$(ssh-keygen -l -f "$cles" 2> /dev/null | wc -l || true)
fi
if [ "$cles_valides" -ge 1 ]; then
  cat > /etc/ssh/sshd_config.d/00-gestion-commerciale.conf <<'CONF'
# Connexion par clé uniquement (ce fichier est lu en premier : il l'emporte sur les réglages de l'hébergeur).
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
  # Sur Ubuntu 24.04, SSH démarre à la demande (ssh.socket) : le dossier /run/sshd n'existe pas
  # tant qu'aucune connexion n'a eu lieu, et « sshd -t » échouerait sans lui.
  mkdir -p /run/sshd
  sshd -t
  if systemctl is-active --quiet ssh; then systemctl reload ssh; fi
  info "$cles_valides clé(s) SSH installée(s) pour « $UTILISATEUR »."
  alerte "Connexion SSH par mot de passe DÉSACTIVÉE, connexion directe de root DÉSACTIVÉE.
    Avant de fermer cette fenêtre, ouvrez-en une autre et vérifiez que ceci fonctionne :
        ssh $UTILISATEUR@$(hostname -I | awk '{print $1}')
    En cas de problème, gardez cette fenêtre ouverte et supprimez /etc/ssh/sshd_config.d/00-gestion-commerciale.conf."
else
  alerte "AUCUNE clé SSH trouvée pour « $UTILISATEUR » : la connexion par mot de passe RESTE ACTIVE.
    Ajoutez votre clé publique dans $cles (voir le README, « Créer la clé SSH »),
    puis relancez ce script pour désactiver les mots de passe."
fi

etape "Terminé"
info "Prochaine étape (voir deploiement/README.md) : se connecter en « $UTILISATEUR », récupérer le logiciel,"
info "préparer .env puis lancer « docker compose up -d --build » dans le dossier deploiement/."
