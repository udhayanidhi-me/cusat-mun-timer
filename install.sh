#!/usr/bin/env bash
set -euo pipefail

UUID="cusat-mun-countdown@local"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="${SCRIPT_DIR}/${UUID}"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/${UUID}"

if [[ ! -d "$SRC_DIR" ]]; then
    echo "Error: extension directory not found at $SRC_DIR" >&2
    exit 1
fi

mkdir -p "$DEST_DIR"
cp -a "$SRC_DIR/." "$DEST_DIR/"
echo "Installed ${UUID} to ${DEST_DIR}"

if command -v gsettings >/dev/null 2>&1; then
    python3 - "$UUID" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
try:
    raw = subprocess.check_output(
        ["gsettings", "get", "org.gnome.shell", "enabled-extensions"],
        text=True,
    ).strip()
    exts = ast.literal_eval(raw) if raw != "@as []" else []
    if uuid not in exts:
        exts.append(uuid)
        subprocess.check_call(
            ["gsettings", "set", "org.gnome.shell", "enabled-extensions", str(exts)]
        )
        print(f"Enabled {uuid} in org.gnome.shell enabled-extensions")
    else:
        print(f"{uuid} is already enabled")
except Exception as exc:
    print(f"Note: could not update gsettings automatically: {exc}")
PY
fi

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions enable "$UUID" >/dev/null 2>&1 || true
fi

echo "Done. On GNOME Wayland, log out and log back in once if this is a fresh install."
