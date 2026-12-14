#!/usr/bin/env bash
# Crée deploiement/.env à partir de .env.exemple et remplit les secrets aléatoires encore vides
# (POSTGRES_PASSWORD, CLE_CHIFFREMENT, RESTIC_PASSWORD). Ne remplace jamais une valeur déjà saisie.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  cp .env.exemple .env
  echo "Fichier .env créé à partir de .env.exemple."
fi
chmod 600 .env   # lisible par son seul propriétaire

remplir() {
  local nom="$1" valeur="$2"
  if grep -q "^${nom}=$" .env; then
    # « | » comme séparateur : les valeurs base64 peuvent contenir « / » et « + ».
    sed -i "s|^${nom}=$|${nom}=${valeur}|" .env
    echo "  ${nom} : généré."
  else
    echo "  ${nom} : déjà renseigné, inchangé."
  fi
}
remplir POSTGRES_PASSWORD "$(openssl rand -hex 24)"
remplir CLE_CHIFFREMENT "$(openssl rand -base64 32)"
remplir RESTIC_PASSWORD "$(openssl rand -base64 30)"

echo
echo "Reste à compléter dans .env (commande : nano .env) : DOMAINE, URL_PUBLIQUE, les clés d'API,"
echo "et pour la copie hors du serveur : RESTIC_REPOSITORY, S3_CLE_ACCES, S3_CLE_SECRETE, S3_REGION."
echo "Pensez à copier .env dans votre gestionnaire de mots de passe."
