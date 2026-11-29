#!/bin/sh
# Keycloak de développement pour l'authentification de Jarvis (issue #16).
#
# Télécharge Keycloak (une fois, dans ~/.cache/jarvis-dev), importe le royaume
# tools/keycloak/agence-realm.json et le lance sur http://127.0.0.1:8180, sans root.
# Comptes : alice / alice (jarvis-admin), bob / bob (jarvis-user) ; console : admin / admin.
#
#   scripts/dev-keycloak.sh          lance Keycloak au premier plan
#   scripts/dev-keycloak.sh --reset  repart d'un royaume neuf
#   scripts/dev-keycloak.sh --x509   ajoute HTTPS sur 127.0.0.1:8443 et le royaume agence-carte,
#                                    où l'on se connecte par certificat client (carte à puce,
#                                    issue #17). Une autorité de développement et le certificat
#                                    d'alice sont créés dans ~/.cache/jarvis-dev/x509.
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

X509=0
for argument in "$@"; do
  case "$argument" in
    --reset) rm -rf "$HOME_DIR/data/h2" ;;
    --x509) X509=1 ;;
    *) echo "dev-keycloak : option inconnue : $argument" >&2; exit 2 ;;
  esac
done
mkdir -p "$HOME_DIR/data/import"
cp "$ROOT/tools/keycloak/agence-realm.json" "$HOME_DIR/data/import/agence-realm.json"

set --
if [ "$X509" = 1 ]; then
  PKI="$CACHE/x509"
  if [ ! -f "$PKI/alice.p12" ]; then
    mkdir -p "$PKI"
    echo "dev-keycloak : création de l'autorité de développement et des certificats…"
    openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=Jarvis dev CA" \
      -keyout "$PKI/ca.key" -out "$PKI/ca.pem" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -subj "/CN=127.0.0.1" \
      -keyout "$PKI/server.key" -out "$PKI/server.csr" 2>/dev/null
    printf 'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n' >"$PKI/server.ext"
    openssl x509 -req -in "$PKI/server.csr" -CA "$PKI/ca.pem" -CAkey "$PKI/ca.key" \
      -CAcreateserial -days 825 -extfile "$PKI/server.ext" -out "$PKI/server.pem" 2>/dev/null
    for user in alice bob; do
      openssl req -newkey rsa:2048 -nodes -subj "/CN=$user/O=Agence" \
        -keyout "$PKI/$user.key" -out "$PKI/$user.csr" 2>/dev/null
      printf 'extendedKeyUsage=clientAuth\n' >"$PKI/client.ext"
      openssl x509 -req -in "$PKI/$user.csr" -CA "$PKI/ca.pem" -CAkey "$PKI/ca.key" \
        -CAcreateserial -days 825 -extfile "$PKI/client.ext" -out "$PKI/$user.pem" 2>/dev/null
      # Le .p12 (mot de passe : le nom) s'importe dans NSS ou une carte de test (SoftHSM).
      openssl pkcs12 -export -inkey "$PKI/$user.key" -in "$PKI/$user.pem" \
        -certfile "$PKI/ca.pem" -passout "pass:$user" -out "$PKI/$user.p12"
    done
    chmod 600 "$PKI"/*.key "$PKI"/*.p12
  fi
  cp "$ROOT/tools/keycloak/agence-carte-realm.json" "$HOME_DIR/data/import/agence-carte-realm.json"
  set -- --https-port=8443 --https-certificate-file="$PKI/server.pem" \
    --https-certificate-key-file="$PKI/server.key" --https-client-auth=request \
    --truststore-paths="$PKI/ca.pem"
  echo "dev-keycloak : https://127.0.0.1:8443/realms/agence-carte (certificats dans $PKI)"
fi

export KC_BOOTSTRAP_ADMIN_USERNAME="${KC_BOOTSTRAP_ADMIN_USERNAME:-admin}"
export KC_BOOTSTRAP_ADMIN_PASSWORD="${KC_BOOTSTRAP_ADMIN_PASSWORD:-admin}"
echo "dev-keycloak : http://127.0.0.1:$PORT/realms/agence (alice/alice, bob/bob)"
exec "$HOME_DIR/bin/kc.sh" start-dev --http-host=127.0.0.1 --http-port="$PORT" --import-realm "$@"
