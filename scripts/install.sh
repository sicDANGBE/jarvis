#!/bin/sh
# Installation et mise à jour de Jarvis pour l'utilisateur courant, sans droits administrateur.
#
#   curl -fsSL https://raw.githubusercontent.com/sicDANGBE/jarvis/main/scripts/install.sh | sh
#
# Options (après « sh -s -- » quand le script est lu depuis curl) :
#   --channel stable|nightly   canal à suivre ; retenu pour les mises à jour suivantes
#                              (défaut : dernière version stable, sinon nightly)
#   --source <url>             miroir de l'agence (<url>/stable/, <url>/nightly/), retenu lui aussi ;
#                              « --source github » revient aux releases GitHub
#                              (variable JARVIS_INSTALL_SOURCE : même effet, sans être retenue)
#   --force                    réinstalle même si la version proposée est déjà installée
#   --rollback                 rétablit la version précédente, gardée à chaque mise à jour
#   --file <AppImage>          installe un fichier déjà téléchargé, sans aucun accès réseau
#   --config <fichier>         dépose la configuration de l'agence (jarvis-config.json, avec son
#                              bloc « server ») dans ~/.config/Jarvis ; l'ancienne est gardée en .bak
#   --uninstall                retire Jarvis (les données de ~/.config/Jarvis sont conservées)
#
# Codes de sortie : 0 installé ou mis à jour, 3 déjà à jour, 1 erreur, 2 option incorrecte.
#
# Le script lit le manifeste signé de la release (jarvis-update.json, celui de la mise à jour
# depuis l'application), vérifie sa signature si openssl est présent, télécharge l'AppImage dans
# ~/.cache/jarvis (un téléchargement interrompu reprend, un fichier déjà téléchargé et intègre est
# réutilisé), vérifie son empreinte SHA-256, puis l'extrait à côté de la version installée et
# bascule. L'extraction évite de dépendre de FUSE (libfuse2), dont l'installation demande root.
set -eu

REPO="sicDANGBE/jarvis"
GITHUB="https://github.com/$REPO/releases"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
INSTALL_DIR="$DATA_HOME/jarvis"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/jarvis"
BIN_DIR="$HOME/.local/bin"
DESKTOP_FILE="$DATA_HOME/applications/jarvis.desktop"
ICON_ROOT="$DATA_HOME/icons/hicolor"
EXIT_UP_TO_DATE=3
# Clé publique des mises à jour : la même que dans apps/desktop/electron/platform/app-update.ts.
PUBLIC_KEY="-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcjVIMsp8zY1T6XUAZEsc1KJYrsEBaHdzw3Qp1Kb709w=
-----END PUBLIC KEY-----"

channel=""
source_opt=""
action="install"
local_file=""
config_file=""
force=""
while [ $# -gt 0 ]; do
  case "$1" in
    --channel) channel="${2:-}"; [ -n "$channel" ] || { echo "jarvis : --channel attend stable ou nightly" >&2; exit 2; }; shift 2 ;;
    --channel=*) channel="${1#--channel=}"; shift ;;
    --source) source_opt="${2:-}"; [ -n "$source_opt" ] || { echo "jarvis : --source attend une adresse" >&2; exit 2; }; shift 2 ;;
    --source=*) source_opt="${1#--source=}"; shift ;;
    --file) local_file="${2:-}"; [ -n "$local_file" ] || { echo "jarvis : --file attend un fichier" >&2; exit 2; }; shift 2 ;;
    --file=*) local_file="${1#--file=}"; shift ;;
    --config) config_file="${2:-}"; [ -n "$config_file" ] || { echo "jarvis : --config attend un fichier" >&2; exit 2; }; shift 2 ;;
    --config=*) config_file="${1#--config=}"; shift ;;
    --force) force=1; shift ;;
    --rollback) action="rollback"; shift ;;
    --uninstall) action="uninstall"; shift ;;
    -h | --help) sed -n '2,25p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "jarvis : option inconnue : $1" >&2; exit 2 ;;
  esac
done
case "$channel" in "" | stable | nightly) ;; *) echo "jarvis : canal inconnu : $channel (stable ou nightly)" >&2; exit 2 ;; esac

say() { printf '%s\n' "jarvis : $*"; }
fail() { printf '%s\n' "jarvis : $*" >&2; exit 1; }

if [ "$(id -u)" = "0" ]; then
  fail "lancez ce script avec votre compte utilisateur, pas en root ni avec sudo."
fi

# Configuration de l'agence (issue #100) : lue par Jarvis à chaque démarrage, quelle que soit la
# version ; seul l'utilisateur peut la lire (elle peut citer des adresses internes).
if [ -n "$config_file" ] && [ "$action" != "uninstall" ]; then
  [ -f "$config_file" ] && [ -r "$config_file" ] || fail "configuration introuvable : $config_file"
  grep -q '"server"' "$config_file" || fail "$config_file ne contient pas de bloc « server »."
  config_dir="${XDG_CONFIG_HOME:-$HOME/.config}/Jarvis"
  mkdir -p "$config_dir"
  chmod 700 "$config_dir"
  target="$config_dir/jarvis-config.json"
  if [ -f "$target" ] && ! cmp -s "$config_file" "$target"; then cp -p "$target" "$target.bak"; fi
  (umask 077 && cp "$config_file" "$target.tmp") && mv "$target.tmp" "$target"
  chmod 600 "$target"
  say "configuration de l'agence déposée dans $target"
fi

refresh_desktop_caches() {
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$DATA_HOME/applications" >/dev/null 2>&1 || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 &&
    gtk-update-icon-cache -q -t "$ICON_ROOT" >/dev/null 2>&1 || true
}

read_file() { [ -f "$1" ] && head -n 1 "$1" || true; }

# Version d'un dossier extrait, quand le fichier version manque (installée par une autre voie).
version_of_app() {
  sed -n 's/^X-AppImage-Version=//p' "$1"/*.desktop 2>/dev/null | head -n 1
}

# Icônes, commande et entrée du menu, pour la version présente dans $INSTALL_DIR/app.
install_launchers() {
  mkdir -p "$BIN_DIR"
  ln -sf "$INSTALL_DIR/app/AppRun" "$BIN_DIR/jarvis"
  found_icon=""
  for icon in "$INSTALL_DIR"/app/usr/share/icons/hicolor/*/apps/jarvis.png; do
    [ -f "$icon" ] || continue
    size_dir=$(basename "$(dirname "$(dirname "$icon")")")
    mkdir -p "$ICON_ROOT/$size_dir/apps"
    cp "$icon" "$ICON_ROOT/$size_dir/apps/jarvis.png"
    found_icon=1
  done
  if [ -z "$found_icon" ] && [ -f "$INSTALL_DIR/app/jarvis.png" ]; then
    mkdir -p "$ICON_ROOT/512x512/apps"
    cp "$INSTALL_DIR/app/jarvis.png" "$ICON_ROOT/512x512/apps/jarvis.png"
  fi
  # Chemin absolu dans l'entrée de menu : certains thèmes ignorent la taille 1024x1024.
  icon_path="$INSTALL_DIR/jarvis.png"
  rm -f "$icon_path"
  for candidate in "$INSTALL_DIR/app/jarvis.png" "$INSTALL_DIR"/app/usr/share/icons/hicolor/*/apps/jarvis.png; do
    if [ -f "$candidate" ]; then cp "$candidate" "$icon_path" && break; fi
  done
  [ -f "$icon_path" ] || icon_path="jarvis"
  # Pas de --no-sandbox : le lanceur choisit la sandbox selon le poste.
  mkdir -p "$(dirname "$DESKTOP_FILE")"
  exec_path=$(printf '%s' "$INSTALL_DIR/app/AppRun" | sed 's/["`$\\]/\\&/g')
  cat >"$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Jarvis
Comment=Assistant IA de bureau de l'agence
Exec="$exec_path" %U
Icon=$icon_path
Terminal=false
Categories=Office;
StartupWMClass=Jarvis
X-Jarvis-Version=$1
EOF
  chmod 644 "$DESKTOP_FILE"
  refresh_desktop_caches
}

if [ "$action" = "uninstall" ]; then
  rm -rf "$INSTALL_DIR"
  rm -f "$BIN_DIR/jarvis" "$DESKTOP_FILE"
  rm -f "$CACHE_DIR"/jarvis-*-x86_64.AppImage "$CACHE_DIR"/jarvis-*-x86_64.AppImage.part
  rmdir "$CACHE_DIR" 2>/dev/null || true
  find "$ICON_ROOT" -path '*/apps/jarvis.png' -type f -exec rm -f {} + 2>/dev/null || true
  # Minuterie des tâches application fermée (#37), si elle a été posée.
  units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  if [ -f "$units/jarvis-tasks.timer" ] || [ -f "$units/jarvis-tasks.service" ]; then
    systemctl --user disable --now jarvis-tasks.timer >/dev/null 2>&1 || true
    rm -f "$units/jarvis-tasks.timer" "$units/jarvis-tasks.service"
    systemctl --user daemon-reload >/dev/null 2>&1 || true
  fi
  refresh_desktop_caches
  say "désinstallé. Vos données restent dans ~/.config/Jarvis."
  exit 0
fi

if [ "$action" = "rollback" ]; then
  [ -x "$INSTALL_DIR/app.previous/AppRun" ] || fail "aucune version précédente à rétablir."
  current=$(read_file "$INSTALL_DIR/version")
  previous=$(read_file "$INSTALL_DIR/version.previous")
  [ -n "$previous" ] || previous=$(version_of_app "$INSTALL_DIR/app.previous")
  [ -n "$previous" ] || previous="précédente"
  # Échange des deux dossiers : la version retirée devient à son tour la précédente.
  mv "$INSTALL_DIR/app.previous" "$INSTALL_DIR/app.rollback"
  [ -d "$INSTALL_DIR/app" ] && mv "$INSTALL_DIR/app" "$INSTALL_DIR/app.previous"
  mv "$INSTALL_DIR/app.rollback" "$INSTALL_DIR/app"
  printf '%s\n' "$previous" >"$INSTALL_DIR/version"
  if [ -n "$current" ]; then printf '%s\n' "$current" >"$INSTALL_DIR/version.previous"; fi
  install_launchers "$previous"
  say "Jarvis ${current:-?} → $previous : version précédente rétablie."
  exit 0
fi

[ "$(uname -s)" = "Linux" ] || fail "ce script installe la version Linux uniquement."
[ "$(uname -m)" = "x86_64" ] || fail "seule l'architecture x86_64 est publiée."
tools="sha256sum"
[ -n "$local_file" ] || tools="curl sha256sum base64"
for tool in $tools; do
  command -v "$tool" >/dev/null 2>&1 || fail "outil manquant : $tool"
done

mkdir -p "$INSTALL_DIR"
installed=$(read_file "$INSTALL_DIR/version")
[ -x "$INSTALL_DIR/app/AppRun" ] || installed=""
work=$(mktemp -d "$INSTALL_DIR/.install.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM

# Place libre en kilo-octets dans le système de fichiers d'un dossier.
free_kb() { df -Pk "$1" 2>/dev/null | awk 'NR == 2 { print $4 }'; }
need_space() {
  avail=$(free_kb "$1")
  [ -z "$avail" ] || [ "$avail" -ge "$2" ] ||
    fail "place insuffisante dans $1 : $(($2 / 1024)) Mo nécessaires, $((avail / 1024)) Mo libres."
}

expected=""
size=""
if [ -n "$local_file" ]; then
  [ -f "$local_file" ] || fail "fichier introuvable : $local_file"
  appimage_name=$(basename "$local_file")
  version=$(printf '%s' "$appimage_name" | sed -n 's/^jarvis-\(.*\)-x86_64\.AppImage$/\1/p')
  [ -n "$version" ] || fail "nom inattendu : $appimage_name (jarvis-<version>-x86_64.AppImage)"
  sums="$(dirname "$local_file")/SHA256SUMS.txt"
  if [ -f "$sums" ]; then
    expected=$(grep -E "[ */]$appimage_name\$" "$sums" | awk '{print $1}' | head -n 1)
    [ -n "$expected" ] || fail "empreinte de $appimage_name absente de SHA256SUMS.txt."
  else
    say "SHA256SUMS.txt absent : empreinte non vérifiée."
  fi
  artifact="$local_file"
else
  # Source et canal : l'option, sinon la variable (source), sinon le choix retenu.
  source_url="${source_opt:-${JARVIS_INSTALL_SOURCE:-$(read_file "$INSTALL_DIR/source")}}"
  [ "$source_url" = "github" ] && source_url=""
  source_url="${source_url%/}"
  [ -n "$channel" ] || channel=$(read_file "$INSTALL_DIR/channel")

  base_for() {
    if [ -n "$source_url" ]; then
      printf '%s/%s/' "$source_url" "$1"
    elif [ "$1" = "nightly" ]; then
      printf '%s/download/nightly/' "$GITHUB"
    else
      printf '%s/latest/download/' "$GITHUB"
    fi
  }
  fetch() { curl -fsSL --retry 2 -o "$2" "$1" 2>/dev/null; }

  # Le manifeste signé décrit la version, le fichier, sa taille et son empreinte.
  read_manifest() {
    fetch "$1jarvis-update.json" "$work/manifest.json" || return 1
    envelope=$(tr -d '\n\r' <"$work/manifest.json")
    payload=$(printf '%s' "$envelope" | sed -n 's/.*"payload" *: *"\([A-Za-z0-9+/=]*\)".*/\1/p')
    signature=$(printf '%s' "$envelope" | sed -n 's/.*"signature" *: *"\([A-Za-z0-9+/=]*\)".*/\1/p')
    [ -n "$payload" ] && [ -n "$signature" ] || fail "manifeste illisible : $1jarvis-update.json"
    printf '%s' "$payload" | base64 -d >"$work/payload" 2>/dev/null || fail "manifeste illisible."
    printf '%s' "$signature" | base64 -d >"$work/signature" 2>/dev/null || fail "manifeste illisible."
    if command -v openssl >/dev/null 2>&1 && printf '%s\n' "$PUBLIC_KEY" >"$work/key.pem" &&
      openssl pkeyutl -verify -help 2>&1 | grep -q -- '-rawin'; then
      openssl pkeyutl -verify -pubin -inkey "$work/key.pem" -rawin -in "$work/payload" \
        -sigfile "$work/signature" >/dev/null 2>&1 || fail "signature du manifeste incorrecte : rien n'est installé."
      say "signature du manifeste vérifiée."
    else
      say "openssl 3 absent : signature du manifeste non vérifiée (l'empreinte du fichier le sera)."
    fi
    json=$(tr -d '\n\r' <"$work/payload")
    version=$(printf '%s' "$json" | sed -n 's/.*"version" *: *"\([^"]*\)".*/\1/p')
    file=$(printf '%s' "$json" | sed -n 's/.*"linux-x64" *: *{\([^}]*\)}.*/\1/p')
    appimage_name=$(printf '%s' "$file" | sed -n 's/.*"name" *: *"\([^"]*\)".*/\1/p')
    expected=$(printf '%s' "$file" | sed -n 's/.*"sha256" *: *"\([0-9a-f]*\)".*/\1/p')
    size=$(printf '%s' "$file" | sed -n 's/.*"size" *: *\([0-9]*\).*/\1/p')
    printf '%s' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-nightly\.[0-9]+)?$' ||
      fail "manifeste : version invalide."
    printf '%s' "$appimage_name" | grep -Eq '^jarvis-[A-Za-z0-9.+-]+-x86_64\.AppImage$' ||
      fail "manifeste : pas d'AppImage Linux x86_64."
    [ ${#expected} -eq 64 ] || fail "manifeste : empreinte invalide."
  }
  # Sans manifeste (release non signée) : SHA256SUMS.txt donne le nom et l'empreinte.
  read_sums() {
    fetch "$1SHA256SUMS.txt" "$work/SHA256SUMS.txt" || return 1
    line=$(grep -E '[ */]jarvis-[A-Za-z0-9.+-]+-x86_64\.AppImage$' "$work/SHA256SUMS.txt" | head -n 1)
    [ -n "$line" ] || return 1
    expected=$(printf '%s' "$line" | awk '{print $1}')
    appimage_name=$(printf '%s' "$line" | awk '{print $2}' | sed 's/^[*]//')
    version=$(printf '%s' "$appimage_name" | sed -n 's/^jarvis-\(.*\)-x86_64\.AppImage$/\1/p')
    [ ${#expected} -eq 64 ] && [ -n "$version" ] || return 1
    say "release sans manifeste signé : empreinte lue dans SHA256SUMS.txt."
  }
  resolve() {
    base=$(base_for "$1")
    read_manifest "$base" || read_sums "$base"
  }
  where="${source_url:-$GITHUB}"
  case "$channel" in
    stable | nightly) resolve "$channel" || fail "aucune version $channel trouvée sur $where." ;;
    "")
      if resolve stable; then channel=stable; elif resolve nightly; then channel=nightly; else
        fail "aucune version trouvée sur $where."
      fi
      ;;
  esac
  appimage_url="$base$appimage_name"
  # Le canal et la source sont retenus pour les mises à jour suivantes.
  printf '%s\n' "$channel" >"$INSTALL_DIR/channel"
  if [ -n "$source_opt" ]; then
    if [ "$source_opt" = "github" ]; then rm -f "$INSTALL_DIR/source"; else
      printf '%s\n' "$source_url" >"$INSTALL_DIR/source"
    fi
  fi
fi

if [ "$installed" = "$version" ] && [ -z "$force" ]; then
  say "Jarvis $version est déjà à jour."
  exit "$EXIT_UP_TO_DATE"
fi
say "Jarvis ${installed:-non installé} → $version"

if [ -z "$local_file" ]; then
  mkdir -p "$CACHE_DIR"
  artifact="$CACHE_DIR/$appimage_name"
  if [ -f "$artifact" ] && [ "$(sha256sum "$artifact" | awk '{print $1}')" = "$expected" ]; then
    say "fichier déjà téléchargé et intègre : $artifact"
  else
    rm -f "$artifact"
    # Taille connue par le manifeste ; sinon une marge pour une AppImage d'environ 200 Mo.
    size_kb=$(((${size:-300000000} + 1023) / 1024))
    need_space "$CACHE_DIR" "$size_kb"
    say "téléchargement de $appimage_name…"
    # Reprise d'un téléchargement interrompu (fichier .part du cache).
    [ -f "$artifact.part" ] && say "reprise du téléchargement interrompu."
    rc=0
    curl -fL --retry 2 -C - --progress-bar -o "$artifact.part" "$appimage_url" || rc=$?
    if [ "$rc" -eq 33 ]; then
      # Le serveur ne sait pas reprendre : on repart de zéro.
      rm -f "$artifact.part"
      rc=0
      curl -fL --retry 2 --progress-bar -o "$artifact.part" "$appimage_url" || rc=$?
    fi
    if [ "$rc" -ne 0 ] && [ "$(sha256sum "$artifact.part" 2>/dev/null | awk '{print $1}')" != "$expected" ]; then
      fail "téléchargement interrompu ; relancez le script pour le reprendre."
    fi
    mv "$artifact.part" "$artifact"
  fi
fi

if [ -n "$expected" ]; then
  actual=$(sha256sum "$artifact" | awk '{print $1}')
  if [ "$expected" != "$actual" ]; then
    [ -n "$local_file" ] || rm -f "$artifact"
    fail "empreinte SHA-256 incorrecte : fichier corrompu (supprimé du cache)."
  fi
  say "empreinte SHA-256 vérifiée."
fi
# Les autres versions du cache ne servent plus.
for old in "$CACHE_DIR"/jarvis-*-x86_64.AppImage "$CACHE_DIR"/jarvis-*-x86_64.AppImage.part; do
  [ -f "$old" ] && [ "$old" != "$artifact" ] && rm -f "$old"
done

# L'extraction occupe environ trois fois la taille de l'AppImage.
artifact_kb=$(($(wc -c <"$artifact") / 1024))
need_space "$INSTALL_DIR" $((artifact_kb * 3))
cp "$artifact" "$work/$appimage_name"
chmod +x "$work/$appimage_name"
(cd "$work" && "./$appimage_name" --appimage-extract >/dev/null) ||
  fail "extraction de l'AppImage impossible."
[ -x "$work/squashfs-root/AppRun" ] || fail "AppImage incomplète (AppRun absent)."

# Bascule par renommages dans le même dossier ; la version remplacée reste gardée pour --rollback.
rm -rf "$INSTALL_DIR/app.previous"
if [ -d "$INSTALL_DIR/app" ]; then
  mv "$INSTALL_DIR/app" "$INSTALL_DIR/app.previous"
  if [ -n "$installed" ]; then printf '%s\n' "$installed" >"$INSTALL_DIR/version.previous"; else
    rm -f "$INSTALL_DIR/version.previous"
  fi
fi
if ! mv "$work/squashfs-root" "$INSTALL_DIR/app"; then
  [ -d "$INSTALL_DIR/app.previous" ] && mv "$INSTALL_DIR/app.previous" "$INSTALL_DIR/app"
  fail "remplacement impossible ; la version installée est conservée."
fi
printf '%s\n' "$version" >"$INSTALL_DIR/version"
install_launchers "$version"

say "Jarvis $version est installé."
say "  menu des applications : Jarvis"
say "  commande : $BIN_DIR/jarvis"
[ -d "$INSTALL_DIR/app.previous" ] && say "  retour à la version précédente : sh install.sh --rollback"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) say "  ajoutez $BIN_DIR à votre PATH pour lancer « jarvis » depuis un terminal." ;;
esac
exit 0
