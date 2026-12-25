#!/usr/bin/env bash
set -euo pipefail

UUID="cusat-mun-countdown@local"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/${UUID}"
STATE_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/cusat-mun-widget"

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
fi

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
    if uuid in exts:
        exts = [e for e in exts if e != uuid]
        subprocess.check_call(
            ["gsettings", "set", "org.gnome.shell", "enabled-extensions", str(exts)]
        )
        print(f"Removed {uuid} from org.gnome.shell enabled-extensions")
except Exception as exc:
    print(f"Note: could not update gsettings automatically: {exc}")
PY
fi

rm -rf "$DEST_DIR"
echo "Removed ${DEST_DIR}"

if [[ "${1:-}" == "--purge" ]]; then
    rm -rf "$STATE_DIR"
    echo "Removed ${STATE_DIR}"
fi
