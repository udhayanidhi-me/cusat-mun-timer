# CUSAT MUN 2027 — GNOME Shell Countdown & Timer Widget

A native **GNOME Shell 48–51 (Wayland & X11)** home-screen desktop widget and top-bar timer built for **CUSAT MUN 2027**, hosted by **Cochin University of Science and Technology** in Kochi, Kerala (**22–24 January 2027**).

- Official website: https://cusat-mun-2027.vercel.app/
- Opening ceremony target: `2027-01-22T09:00:00+05:30` (IST)

## Features

- **Compact top-bar pill (`27d · CUSAT MUN`) with Hover Peek & Pin to Desktop:**
  - **Unpinned (default):** Hover over `27d · CUSAT MUN` on the top bar to smoothly reveal the card right below it; moving away hides it automatically.
  - **Pinned:** Click the **Pin icon** on the card header (or toggle **Pin Card to Desktop** in the top-bar menu) to keep it mounted permanently on GNOME Shell's wallpaper layer (`Main.layoutManager._backgroundGroup`) behind all windows.
- **Automatic conference phases:**
  - **Upcoming:** Live `DAYS · HRS · MIN · SEC` countdown tiles with progress bar toward the opening ceremony.
  - **22–24 Jan 2027:** Switches to a `DAY 1 / DAY 2 / DAY 3 · LIVE` badge with remaining conference time.
  - **After 24 Jan 2027:** Shows `Conference Concluded` and days elapsed.
- **Built-in MUN speech timer & stopwatch** via the top-bar menu:
  - Presets: `45s · Mod Caucus`, `60s · Speech`, `90s · GSL`, `5m · Session`, and `Stopwatch`.
  - Appears dynamically on the desktop card and in the top-bar pill while active or paused, with a desktop notification when time is up.
- **Workarea-aware corner positioning:** `Top Right`, `Bottom Right`, `Top Left`, or `Bottom Left` — respects top bar and docks, persisted in `~/.config/cusat-mun-widget/state.json`.
- **Offline branding:** Styled with the official CUSAT MUN 2027 forest-green, gold, and warm-paper palette and a locally bundled gold crest (`assets/cusat_logo_gold.png`).
- **No `sudo` required:** Installs strictly inside your user directory.

## Requirements

- GNOME Shell **48, 49, 50, or 51**
- Optional fonts (gracefully falls back to system fonts): `Noto Serif`, `Inter`, `JetBrainsMono Nerd Font`

## Installation

```bash
git clone https://github.com/udhayanidhi-me/cusat-mun-timer.git
cd cusat-mun-timer
./install.sh
```

> **Wayland note:** On GNOME Shell Wayland, new extension directories are scanned on login. After running `./install.sh`, **log out and log back in once** to load the widget.

## Uninstall

```bash
./uninstall.sh
```

Pass `--purge` to also remove saved preferences (`~/.config/cusat-mun-widget`).

## Testing

Validates `metadata.json`, ES module syntax, St CSS compatibility, and IST timezone countdown/timer unit tests:

```bash
node test.mjs
```

## Project Layout

```text
cusat-mun-timer/
├── cusat-mun-countdown@local/
│   ├── assets/
│   │   └── cusat_logo_gold.png
│   ├── extension.js
│   ├── metadata.json
│   └── stylesheet.css
├── install.sh
├── uninstall.sh
├── test.mjs
├── .gitignore
└── README.md
```

## Troubleshooting

Check extension status and shell logs after logging back in:

```bash
gnome-extensions info cusat-mun-countdown@local
journalctl --user -b /usr/bin/gnome-shell --no-pager -n 40 | grep -i cusat || echo "No errors"
```
