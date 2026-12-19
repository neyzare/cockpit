#!/bin/bash
# Crée un compte Cockpit sur le serveur de production (déploiement Coolify), en une commande :
#   curl -fsSL https://raw.githubusercontent.com/neyzare/cockpit/main/docker/create-admin.sh -o /tmp/ca.sh && bash /tmp/ca.sh toi@exemple.fr
# Construit l'outil d'admin depuis le dépôt, le lance avec la configuration du conteneur web, puis efface tout (secrets compris).
set -euo pipefail
email=${1:?Usage : bash create-admin.sh <email>}

web=$(docker ps -q --filter label=com.docker.compose.service=web | while read -r c; do
  docker exec "$c" printenv ADMIN_EMAIL_ALLOWLIST >/dev/null 2>&1 && echo "$c"; done)
[ "$(echo "$web" | wc -w)" = 1 ] || { echo "Conteneur web de Cockpit introuvable (ou plusieurs candidats)." >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"; docker rmi -f cockpit-admin >/dev/null 2>&1 || true' EXIT
echo "Construction de l'outil d'admin (2 à 3 minutes)..."
git clone -q --depth 1 https://github.com/neyzare/cockpit.git "$tmp/src"
docker build -q --target build -f "$tmp/src/docker/web.Dockerfile" -t cockpit-admin "$tmp/src" >/dev/null
(umask 077; docker exec "$web" env | grep -v '^HOSTNAME=' > "$tmp/env")
docker run --rm -it --network "container:$web" --env-file "$tmp/env" -w /repo/apps/web \
  cockpit-admin pnpm exec tsx --conditions=react-server scripts/create-admin.ts "$email"
