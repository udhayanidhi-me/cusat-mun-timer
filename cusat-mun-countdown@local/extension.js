import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const SITE_URL = 'https://cusat-mun-2027.vercel.app/';
const EVENT_START_ISO = '2027-01-22T09:00:00+05:30';
const EVENT_END_ISO = '2027-01-24T19:00:00+05:30';
const PROGRESS_START_ISO = '2026-12-01T00:00:00+05:30';

const EVENT_START_MS = Date.parse(EVENT_START_ISO);
const EVENT_END_MS = Date.parse(EVENT_END_ISO);
const PROGRESS_START_MS = Date.parse(PROGRESS_START_ISO);
const DAY_MS = 86400000;
const CARD_MARGIN = 24;
const PROGRESS_TRACK_WIDTH = 306;
const TIMER_TRACK_WIDTH = 280;

const STATE_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'cusat-mun-widget']);
const STATE_PATH = GLib.build_filenamev([STATE_DIR, 'state.json']);

const CORNERS = [
    {id: 'top-right', label: 'Top Right'},
    {id: 'bottom-right', label: 'Bottom Right'},
    {id: 'top-left', label: 'Top Left'},
    {id: 'bottom-left', label: 'Bottom Left'},
];

const TIMER_PRESETS = [
    {id: '45s', label: '45s · Mod Caucus', seconds: 45},
    {id: '60s', label: '60s · Speech', seconds: 60},
    {id: '90s', label: '90s · GSL', seconds: 90},
    {id: '5m', label: '5m · Session', seconds: 300},
    {id: 'stopwatch', label: 'Stopwatch', seconds: 0},
];

function pad2(n) {
    return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function formatClock(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0)
        return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
    return `${pad2(mins)}:${pad2(secs)}`;
}

function computeConferenceState(nowMs) {
    if (nowMs < EVENT_START_MS) {
        const diff = EVENT_START_MS - nowMs;
        const days = Math.floor(diff / DAY_MS);
        const hours = Math.floor((diff % DAY_MS) / 3600000);
        const minutes = Math.floor((diff % 3600000) / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        const span = Math.max(1, EVENT_START_MS - PROGRESS_START_MS);
        const progress = Math.max(0, Math.min(1, (nowMs - PROGRESS_START_MS) / span));
        const panelText = days > 0 ? `${days}d · MUN` : `${pad2(hours)}:${pad2(minutes)} · MUN`;

        return {
            phase: 'upcoming',
            badge: 'COUNTDOWN',
            days,
            hours,
            minutes,
            seconds,
            progress,
            progressLabel: 'Opening Ceremony · 22 Jan, 09:00 IST',
            panelText,
        };
    }

    if (nowMs <= EVENT_END_MS) {
        // Determine IST calendar day (UTC+05:30)
        const istOffsetMs = 5.5 * 3600000;
        const istDate = new Date(nowMs + istOffsetMs);
        const dayOfMonth = istDate.getUTCDate();
        const dayNum = Math.max(1, Math.min(3, dayOfMonth - 21));
        const remaining = EVENT_END_MS - nowMs;
        const progress = Math.max(0, Math.min(1, (nowMs - EVENT_START_MS) / (EVENT_END_MS - EVENT_START_MS)));

        return {
            phase: 'live',
            badge: `DAY ${dayNum} · LIVE`,
            dayNum,
            hoursLeft: Math.floor(remaining / 3600000),
            minutesLeft: Math.floor((remaining % 3600000) / 60000),
            progress,
            progressLabel: `Conference in session · Day ${dayNum} of 3`,
            panelText: `D${dayNum} LIVE · MUN`,
        };
    }

    const daysSince = Math.max(0, Math.floor((nowMs - EVENT_END_MS) / DAY_MS));
    return {
        phase: 'ended',
        badge: 'CONCLUDED',
        daysSince,
        progress: 1,
        progressLabel: 'Thank you, delegates · Kochi 2027',
        panelText: 'MUN 2027',
    };
}

function loadState() {
    const defaults = {
        corner: 'top-right',
        visible: true,
        presetId: '90s',
    };
    try {
        const [ok, bytes] = GLib.file_get_contents(STATE_PATH);
        if (!ok)
            return defaults;
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        if (parsed && typeof parsed === 'object') {
            return {
                corner: CORNERS.some(c => c.id === parsed.corner) ? parsed.corner : defaults.corner,
                visible: typeof parsed.visible === 'boolean' ? parsed.visible : defaults.visible,
                presetId: TIMER_PRESETS.some(p => p.id === parsed.presetId) ? parsed.presetId : defaults.presetId,
            };
        }
    } catch (_e) {
        // Ignore missing/invalid state file and use defaults
    }
    return defaults;
}

function saveState(state) {
    try {
        GLib.mkdir_with_parents(STATE_DIR, 0o755);
        GLib.file_set_contents(STATE_PATH, JSON.stringify(state, null, 2));
    } catch (e) {
        console.warn(`[cusat-mun-countdown] Failed to save state: ${e.message}`);
    }
}

const CusatMunIndicator = GObject.registerClass(
class CusatMunIndicator extends PanelMenu.Button {
    _init(controller) {
        super._init(0.0, 'CUSAT MUN 2027');
        this._controller = controller;

        const box = new St.BoxLayout({
            style_class: 'cusat-mun-panel-box',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._dot = new St.Widget({
            style_class: 'cusat-mun-panel-dot',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label = new St.Label({
            style_class: 'cusat-mun-panel-label',
            text: 'MUN',
            y_align: Clutter.ActorAlign.CENTER,
        });

        box.add_child(this._dot);
        box.add_child(this._label);
        this.add_child(box);

        this._buildMenu();
    }

    _buildMenu() {
        const headerItem = new PopupMenu.PopupMenuItem('CUSAT MUN 2027 · 22–24 Jan', {
            reactive: false,
            can_focus: false,
        });
        this.menu.addMenuItem(headerItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._timerStatusItem = new PopupMenu.PopupMenuItem('Timer: Idle', {
            reactive: false,
            can_focus: false,
        });
        this.menu.addMenuItem(this._timerStatusItem);

        this._startPauseItem = new PopupMenu.PopupMenuItem('Start Timer');
        this._startPauseItem.connect('activate', () => {
            this._controller.toggleTimer();
        });
        this.menu.addMenuItem(this._startPauseItem);

        this._resetItem = new PopupMenu.PopupMenuItem('Reset Timer');
        this._resetItem.connect('activate', () => {
            this._controller.resetTimer();
        });
        this.menu.addMenuItem(this._resetItem);

        this._presetSubmenu = new PopupMenu.PopupSubMenuMenuItem('Timer Preset');
        this._presetItems = new Map();
        for (const preset of TIMER_PRESETS) {
            const item = new PopupMenu.PopupMenuItem(preset.label);
            item.connect('activate', () => {
                this._controller.selectPreset(preset.id);
            });
            this._presetSubmenu.menu.addMenuItem(item);
            this._presetItems.set(preset.id, item);
        }
        this.menu.addMenuItem(this._presetSubmenu);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._visibilityItem = new PopupMenu.PopupSwitchMenuItem(
            'Show Desktop Card',
            this._controller.state.visible
        );
        this._visibilityItem.connect('toggled', (_item, active) => {
            this._controller.setCardVisible(active);
        });
        this.menu.addMenuItem(this._visibilityItem);

        this._cornerSubmenu = new PopupMenu.PopupSubMenuMenuItem('Card Position');
        this._cornerItems = new Map();
        for (const corner of CORNERS) {
            const item = new PopupMenu.PopupMenuItem(corner.label);
            item.connect('activate', () => {
                this._controller.setCorner(corner.id);
            });
            this._cornerSubmenu.menu.addMenuItem(item);
            this._cornerItems.set(corner.id, item);
        }
        this.menu.addMenuItem(this._cornerSubmenu);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const openSiteItem = new PopupMenu.PopupMenuItem('Open CUSAT MUN Website');
        openSiteItem.connect('activate', () => {
            try {
                Gio.AppInfo.launch_default_for_uri(SITE_URL, null);
            } catch (e) {
                Main.notify('CUSAT MUN 2027', `Could not open browser: ${e.message}`);
            }
        });
        this.menu.addMenuItem(openSiteItem);
    }

    updateView(confState, timerInfo, extState) {
        if (timerInfo.visible) {
            const icon = timerInfo.done ? '!' : (timerInfo.running ? '▶' : '⏸');
            this._label.set_text(`${icon} ${timerInfo.clockText}`);
        } else {
            this._label.set_text(confState.panelText);
        }

        if (confState.phase === 'live' || timerInfo.done)
            this._dot.add_style_class_name('cusat-mun-panel-dot-live');
        else
            this._dot.remove_style_class_name('cusat-mun-panel-dot-live');

        this._timerStatusItem.label.set_text(`Timer (${timerInfo.presetLabel}): ${timerInfo.statusText}`);
        this._startPauseItem.label.set_text(timerInfo.running ? 'Pause Timer' : (timerInfo.paused ? 'Resume Timer' : 'Start Timer'));

        for (const [id, item] of this._presetItems.entries())
            item.setOrnament(id === extState.presetId ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);

        for (const [id, item] of this._cornerItems.entries())
            item.setOrnament(id === extState.corner ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);

        if (this._visibilityItem.state !== extState.visible)
            this._visibilityItem.setToggleState(extState.visible);
    }
});

export default class CusatMunCountdownExtension extends Extension {
    enable() {
        this.state = loadState();
        this._timerRunning = false;
        this._timerStarted = false;
        this._timerDone = false;
        this._timerElapsedMs = 0;
        this._timerLastTickMs = 0;

        this._buildCard();
        this._indicator = new CusatMunIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'right');

        this._signals = [];
        const addSig = (obj, sig, cb) => {
            const id = obj.connect(sig, cb);
            this._signals.push([obj, id]);
        };

        addSig(Main.layoutManager, 'monitors-changed', () => this._repositionCard());
        addSig(global.display, 'workareas-changed', () => this._repositionCard());
        addSig(this._card, 'notify::width', () => this._repositionCard());
        addSig(this._card, 'notify::height', () => this._repositionCard());

        this._tick();
        this._repositionCard();
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            this._repositionCard();
            return GLib.SOURCE_REMOVE;
        });

        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
        if (this._idleId) {
            GLib.source_remove(this._idleId);
            this._idleId = 0;
        }
        if (this._signals) {
            for (const [obj, id] of this._signals) {
                try {
                    obj.disconnect(id);
                } catch (_e) {
                    // Ignore already-destroyed objects
                }
            }
            this._signals = null;
        }
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        if (this._card) {
            this._card.destroy();
            this._card = null;
        }
        this._tiles = null;
    }

    _buildCard() {
        this._card = new St.BoxLayout({
            style_class: 'cusat-mun-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: false,
            can_focus: false,
            visible: this.state.visible,
        });

        // Header with official CUSAT gold crest + title
        const header = new St.BoxLayout({
            style_class: 'cusat-mun-header',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const logoPath = GLib.build_filenamev([this.path, 'assets', 'cusat_logo_gold.png']);
        const logoUri = GLib.filename_to_uri(logoPath, null);
        const logo = new St.Widget({
            style_class: 'cusat-mun-logo',
            style: `background-image: url("${logoUri}");`,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const titleBox = new St.BoxLayout({
            style_class: 'cusat-mun-title-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        titleBox.add_child(new St.Label({
            style_class: 'cusat-mun-kicker',
            text: 'KOCHI · KERALA',
        }));
        titleBox.add_child(new St.Label({
            style_class: 'cusat-mun-title',
            text: 'CUSAT MUN 2027',
        }));
        titleBox.add_child(new St.Label({
            style_class: 'cusat-mun-venue',
            text: 'Cochin University of Science & Tech',
        }));

        header.add_child(logo);
        header.add_child(titleBox);
        this._card.add_child(header);

        this._card.add_child(new St.Widget({
            style_class: 'cusat-mun-divider',
            x_expand: true,
        }));

        // Status badge + dates row
        const badgeRow = new St.BoxLayout({
            style_class: 'cusat-mun-badge-row',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._statusBadge = new St.Label({
            style_class: 'cusat-mun-status-badge',
            text: 'COUNTDOWN',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const dateSpacer = new St.Widget({x_expand: true});
        const dateLabel = new St.Label({
            style_class: 'cusat-mun-date-text',
            text: '22–24 JAN 2027',
            y_align: Clutter.ActorAlign.CENTER,
        });
        badgeRow.add_child(this._statusBadge);
        badgeRow.add_child(dateSpacer);
        badgeRow.add_child(dateLabel);
        this._card.add_child(badgeRow);

        // Countdown tiles (shown before opening ceremony)
        this._tilesRow = new St.BoxLayout({
            style_class: 'cusat-mun-tiles',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._tiles = [];
        for (const unit of ['DAYS', 'HRS', 'MIN', 'SEC']) {
            const tile = new St.BoxLayout({
                style_class: 'cusat-mun-tile',
                orientation: Clutter.Orientation.VERTICAL,
                x_align: Clutter.ActorAlign.CENTER,
            });
            const digit = new St.Label({
                style_class: 'cusat-mun-digit',
                text: '00',
                x_align: Clutter.ActorAlign.CENTER,
            });
            const lbl = new St.Label({
                style_class: 'cusat-mun-unit',
                text: unit,
                x_align: Clutter.ActorAlign.CENTER,
            });
            tile.add_child(digit);
            tile.add_child(lbl);
            this._tilesRow.add_child(tile);
            this._tiles.push(digit);
        }
        this._card.add_child(this._tilesRow);

        // Live / Concluded message box (hidden during upcoming countdown)
        this._messageBox = new St.BoxLayout({
            style_class: 'cusat-mun-message-box',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._messageTitle = new St.Label({
            style_class: 'cusat-mun-message-title',
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._messageSub = new St.Label({
            style_class: 'cusat-mun-message-sub',
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._messageBox.add_child(this._messageTitle);
        this._messageBox.add_child(this._messageSub);
        this._card.add_child(this._messageBox);

        // Progress bar
        const progressSection = new St.BoxLayout({
            style_class: 'cusat-mun-progress-section',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const progressHeader = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
        });
        this._progressLabel = new St.Label({
            style_class: 'cusat-mun-progress-label',
            text: 'Opening Ceremony · 22 Jan, 09:00 IST',
            x_expand: true,
        });
        this._progressPct = new St.Label({
            style_class: 'cusat-mun-progress-label',
            text: '0%',
        });
        progressHeader.add_child(this._progressLabel);
        progressHeader.add_child(this._progressPct);

        const progressTrack = new St.Bin({
            style_class: 'cusat-mun-progress-track',
            x_align: Clutter.ActorAlign.START,
            style: `width: ${PROGRESS_TRACK_WIDTH}px;`,
        });
        this._progressFill = new St.Widget({
            style_class: 'cusat-mun-progress-fill',
            x_align: Clutter.ActorAlign.START,
            style: 'width: 0px;',
        });
        progressTrack.set_child(this._progressFill);

        progressSection.add_child(progressHeader);
        progressSection.add_child(progressTrack);
        this._card.add_child(progressSection);

        // Built-in MUN Speech Timer / Stopwatch strip (shown when started or paused)
        this._timerBox = new St.BoxLayout({
            style_class: 'cusat-mun-timer-box',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        const timerRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._timerTitle = new St.Label({
            style_class: 'cusat-mun-timer-label',
            text: 'TIMER',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._timerValue = new St.Label({
            style_class: 'cusat-mun-timer-value',
            text: '00:00',
            y_align: Clutter.ActorAlign.CENTER,
        });
        timerRow.add_child(this._timerTitle);
        timerRow.add_child(this._timerValue);

        this._timerTrack = new St.Bin({
            style_class: 'cusat-mun-timer-track',
            x_align: Clutter.ActorAlign.START,
            style: `width: ${TIMER_TRACK_WIDTH}px;`,
        });
        this._timerFill = new St.Widget({
            style_class: 'cusat-mun-timer-fill',
            x_align: Clutter.ActorAlign.START,
            style: 'width: 0px;',
        });
        this._timerTrack.set_child(this._timerFill);

        this._timerBox.add_child(timerRow);
        this._timerBox.add_child(this._timerTrack);
        this._card.add_child(this._timerBox);

        // Subtle footer
        const footer = new St.Label({
            style_class: 'cusat-mun-footer',
            text: 'cusat-mun-2027.vercel.app',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._card.add_child(footer);

        // Mount directly on wallpaper layer (behind all windows, above wallpaper)
        Main.layoutManager._backgroundGroup.add_child(this._card);
    }

    _repositionCard() {
        if (!this._card)
            return;

        const monitorIdx = Main.layoutManager.primaryIndex;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIdx);
        if (!workArea)
            return;

        const [, natW] = this._card.get_preferred_width(-1);
        const [, natH] = this._card.get_preferred_height(natW);
        const w = this._card.width > 0 ? this._card.width : (natW || 348);
        const h = this._card.height > 0 ? this._card.height : (natH || 260);

        let x = workArea.x + workArea.width - w - CARD_MARGIN;
        let y = workArea.y + CARD_MARGIN;

        switch (this.state.corner) {
        case 'top-left':
            x = workArea.x + CARD_MARGIN;
            y = workArea.y + CARD_MARGIN;
            break;
        case 'bottom-right':
            x = workArea.x + workArea.width - w - CARD_MARGIN;
            y = workArea.y + workArea.height - h - CARD_MARGIN;
            break;
        case 'bottom-left':
            x = workArea.x + CARD_MARGIN;
            y = workArea.y + workArea.height - h - CARD_MARGIN;
            break;
        case 'top-right':
        default:
            break;
        }

        this._card.set_position(Math.round(x), Math.round(y));
    }

    _currentPreset() {
        return TIMER_PRESETS.find(p => p.id === this.state.presetId) ?? TIMER_PRESETS[2];
    }

    _computeTimerInfo(nowMs) {
        const preset = this._currentPreset();
        const isStopwatch = preset.seconds === 0;

        if (this._timerRunning) {
            const delta = Math.max(0, nowMs - this._timerLastTickMs);
            this._timerElapsedMs += delta;
            this._timerLastTickMs = nowMs;

            if (!isStopwatch && this._timerElapsedMs >= preset.seconds * 1000) {
                this._timerElapsedMs = preset.seconds * 1000;
                this._timerRunning = false;
                this._timerDone = true;
                Main.notify('CUSAT MUN Timer', `${preset.label} completed!`);
            }
        }

        const elapsedSec = this._timerElapsedMs / 1000;
        const displaySec = isStopwatch
            ? elapsedSec
            : Math.max(0, preset.seconds - elapsedSec);
        const progress = isStopwatch
            ? 0
            : Math.max(0, Math.min(1, displaySec / preset.seconds));

        let statusText = 'Idle';
        if (this._timerDone)
            statusText = 'TIME UP';
        else if (this._timerRunning)
            statusText = 'Running';
        else if (this._timerStarted)
            statusText = 'Paused';

        return {
            visible: this._timerStarted || this._timerDone,
            running: this._timerRunning,
            paused: this._timerStarted && !this._timerRunning && !this._timerDone,
            done: this._timerDone,
            isStopwatch,
            presetLabel: preset.label,
            clockText: formatClock(isStopwatch ? Math.floor(displaySec) : Math.ceil(displaySec - 0.05)),
            progress,
            statusText,
        };
    }

    _tick() {
        if (!this._card || !this._indicator)
            return;

        const nowMs = Date.now();
        const conf = computeConferenceState(nowMs);
        const timerInfo = this._computeTimerInfo(nowMs);

        // Badge & card accent
        this._statusBadge.set_text(conf.badge);
        if (conf.phase === 'live') {
            this._statusBadge.add_style_class_name('cusat-mun-status-badge-live');
            this._card.add_style_class_name('cusat-mun-card-live');
        } else {
            this._statusBadge.remove_style_class_name('cusat-mun-status-badge-live');
            this._card.remove_style_class_name('cusat-mun-card-live');
        }

        // Countdown tiles vs Live/Ended message
        if (conf.phase === 'upcoming') {
            this._tilesRow.visible = true;
            this._messageBox.visible = false;
            this._tiles[0].set_text(pad2(conf.days));
            this._tiles[1].set_text(pad2(conf.hours));
            this._tiles[2].set_text(pad2(conf.minutes));
            this._tiles[3].set_text(pad2(conf.seconds));
        } else if (conf.phase === 'live') {
            this._tilesRow.visible = false;
            this._messageBox.visible = true;
            this._messageTitle.set_text(`Day ${conf.dayNum} in Session`);
            this._messageSub.set_text(`${conf.hoursLeft}h ${pad2(conf.minutesLeft)}m left in conference`);
        } else {
            this._tilesRow.visible = false;
            this._messageBox.visible = true;
            this._messageTitle.set_text('Conference Concluded');
            const label = conf.daysSince === 1 ? '1 day ago' : `${conf.daysSince} days ago`;
            this._messageSub.set_text(`Ended 24 January 2027 · ${label}`);
        }

        // Progress bar
        this._progressLabel.set_text(conf.progressLabel);
        this._progressPct.set_text(`${Math.round(conf.progress * 100)}%`);
        const fillW = Math.round(conf.progress * PROGRESS_TRACK_WIDTH);
        this._progressFill.set_style(`width: ${fillW}px;`);

        // Built-in timer strip
        this._timerBox.visible = timerInfo.visible;
        if (timerInfo.visible) {
            this._timerTitle.set_text(`${timerInfo.presetLabel.toUpperCase()} · ${timerInfo.statusText.toUpperCase()}`);
            this._timerValue.set_text(timerInfo.clockText);

            this._timerBox.remove_style_class_name('cusat-mun-timer-box-paused');
            this._timerBox.remove_style_class_name('cusat-mun-timer-box-done');
            this._timerFill.remove_style_class_name('cusat-mun-timer-fill-done');

            if (timerInfo.done) {
                this._timerBox.add_style_class_name('cusat-mun-timer-box-done');
                this._timerFill.add_style_class_name('cusat-mun-timer-fill-done');
            } else if (timerInfo.paused) {
                this._timerBox.add_style_class_name('cusat-mun-timer-box-paused');
            }

            this._timerTrack.visible = !timerInfo.isStopwatch;
            const timerFillW = Math.round((timerInfo.done ? 1 : timerInfo.progress) * TIMER_TRACK_WIDTH);
            this._timerFill.set_style(`width: ${timerFillW}px;`);
        }

        this._indicator.updateView(conf, timerInfo, this.state);
    }

    toggleTimer() {
        const nowMs = Date.now();
        if (this._timerDone) {
            this.resetTimer();
            this._timerRunning = true;
            this._timerStarted = true;
            this._timerLastTickMs = nowMs;
        } else if (this._timerRunning) {
            this._timerElapsedMs += Math.max(0, nowMs - this._timerLastTickMs);
            this._timerRunning = false;
        } else {
            this._timerRunning = true;
            this._timerStarted = true;
            this._timerLastTickMs = nowMs;
        }
        this._tick();
        this._repositionCard();
    }

    resetTimer() {
        this._timerRunning = false;
        this._timerStarted = false;
        this._timerDone = false;
        this._timerElapsedMs = 0;
        this._timerLastTickMs = 0;
        this._tick();
        this._repositionCard();
    }

    selectPreset(presetId) {
        if (!TIMER_PRESETS.some(p => p.id === presetId))
            return;
        this.state.presetId = presetId;
        saveState(this.state);
        this.resetTimer();
    }

    setCorner(cornerId) {
        if (!CORNERS.some(c => c.id === cornerId))
            return;
        this.state.corner = cornerId;
        saveState(this.state);
        this._repositionCard();
        this._tick();
    }

    setCardVisible(visible) {
        this.state.visible = Boolean(visible);
        saveState(this.state);
        if (this._card)
            this._card.visible = this.state.visible;
        this._tick();
    }
}
