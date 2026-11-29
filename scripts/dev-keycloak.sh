#!/bin/sh
# Keycloak de développement pour l'authentification de Jarvis (issue #16).
#
# Télécharge Keycloak (une fois, dans ~/.cache/jarvis-dev), importe le royaume
# tools/keycloak/agence-realm.json et le lance sur http://127.0.0.1:8180, sans root.
# Comptes : alice / alice (jarvis-admin), bob / bob (jarvis-user) ; console : admin / admin.
#
#   scripts/dev-keycloak.sh          lance Keycloak au premier plan
#   scripts/dev-keycloak.sh --reset  repart d'un royaume neuf
#
# Développement seulement : mode start-dev, HTTP, mots de passe connus.
set -eu

VERSION="${KEYCLOAK_VERSION:-26.4.5}"
PORT="${KEYCLOAK_PORT:-8180}"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/jarvis-dev"
HOME_DIR="$CACHE/keycloak-$VERSION"
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if [ "$(id -u)" = 0 ] && [ "${JARVIS_ALLOW_ROOT_FOR_TESTS:-}" != 1 ]; then
  echo "dev-keycloak : ne pas lancer en root." >&2
  exit 1
fi
command -v java >/dev/null || { echo "dev-keycloak : Java 21 est requis." >&2; exit 1; }

if [ ! -x "$HOME_DIR/bin/kc.sh" ]; then
  mkdir -p "$CACHE"
  echo "dev-keycloak : téléchargement de Keycloak $VERSION…"
  curl -fL --retry 3 -o "$CACHE/keycloak-$VERSION.tar.gz" \
    "https://github.com/keycloak/keycloak/releases/download/$VERSION/keycloak-$VERSION.tar.gz"
  tar -xzf "$CACHE/keycloak-$VERSION.tar.gz" -C "$CACHE"
  rm -f "$CACHE/keycloak-$VERSION.tar.gz"
fi

if [ "${1:-}" = "--reset" ]; then rm -rf "$HOME_DIR/data/h2"; fi
mkdir -p "$HOME_DIR/data/import"
cp "$ROOT/tools/keycloak/agence-realm.json" "$HOME_DIR/data/import/agence-realm.json"

export KC_BOOTSTRAP_ADMIN_USERNAME="${KC_BOOTSTRAP_ADMIN_USERNAME:-admin}"
export KC_BOOTSTRAP_ADMIN_PASSWORD="${KC_BOOTSTRAP_ADMIN_PASSWORD:-admin}"
echo "dev-keycloak : http://127.0.0.1:$PORT/realms/agence (alice/alice, bob/bob)"
exec "$HOME_DIR/bin/kc.sh" start-dev --http-host=127.0.0.1 --http-port="$PORT" --import-realm
