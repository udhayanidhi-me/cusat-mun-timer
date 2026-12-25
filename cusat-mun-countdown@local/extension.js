import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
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
const HOVER_GAP = 8;
const HOVER_HIDE_DELAY_MS = 220;
const HOVER_ANIM_MS = 160;
const DEFAULT_PROGRESS_WIDTH = 352;
const DEFAULT_TIMER_WIDTH = 326;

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
        const panelText = days > 0
            ? `${days}d · CUSAT MUN`
            : `${pad2(hours)}:${pad2(minutes)} · CUSAT MUN`;

        return {
            phase: 'upcoming',
            badge: 'COUNTDOWN',
            days,
            hours,
            minutes,
            seconds,
            progress,
            progressLabel: 'ROAD TO CUSAT MUN',
            footerLeft: '22 Jan · 09:00 IST',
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
            progressLabel: `DAY ${dayNum} OF 3 · IN SESSION`,
            footerLeft: '24 Jan · 19:00 IST',
            panelText: `D${dayNum} · CUSAT MUN`,
        };
    }

    const daysSince = Math.max(0, Math.floor((nowMs - EVENT_END_MS) / DAY_MS));
    return {
        phase: 'ended',
        badge: 'CONCLUDED',
        daysSince,
        progress: 1,
        progressLabel: 'CONFERENCE COMPLETE',
        footerLeft: 'Thank you, delegates',
        panelText: 'CUSAT MUN',
    };
}

function makeLabel(params) {
    const label = new St.Label(params);
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    label.clutter_text.line_wrap = false;
    return label;
}

function createProgressBar(trackClass, fillClass) {
    const track = new St.BoxLayout({
        style_class: trackClass,
        orientation: Clutter.Orientation.HORIZONTAL,
        x_expand: true,
        x_align: Clutter.ActorAlign.FILL,
    });
    const fill = new St.Widget({
        style_class: fillClass,
        x_expand: false,
        x_align: Clutter.ActorAlign.START,
        style: 'width: 0px;',
    });
    const spacer = new St.Widget({x_expand: true});
    track.add_child(fill);
    track.add_child(spacer);
    return {track, fill};
}

function loadState() {
    const defaults = {
        corner: 'top-right',
        pinned: false,
        presetId: '90s',
    };
    try {
        const [ok, bytes] = GLib.file_get_contents(STATE_PATH);
        if (!ok)
            return defaults;
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        if (parsed && typeof parsed === 'object') {
            const pinned = typeof parsed.pinned === 'boolean'
                ? parsed.pinned
                : defaults.pinned;
            return {
                corner: CORNERS.some(c => c.id === parsed.corner) ? parsed.corner : defaults.corner,
                pinned,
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
        super._init(0.5, 'CUSAT MUN 2027');
        this._controller = controller;
        this.track_hover = true;

        const box = new St.BoxLayout({
            style_class: 'cusat-mun-panel-box',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._dot = new St.Widget({
            style_class: 'cusat-mun-panel-dot',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label = makeLabel({
            style_class: 'cusat-mun-panel-label',
            text: 'CUSAT MUN',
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

        this._pinItem = new PopupMenu.PopupSwitchMenuItem(
            'Pin Card to Desktop',
            this._controller.state.pinned
        );
        this._pinItem.connect('toggled', (_item, active) => {
            this._controller.setPinned(active);
        });
        this.menu.addMenuItem(this._pinItem);

        this._cornerSubmenu = new PopupMenu.PopupSubMenuMenuItem('Pinned Position');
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
        this._startPauseItem.label.set_text(
            timerInfo.running ? 'Pause Timer' : (timerInfo.paused ? 'Resume Timer' : 'Start Timer')
        );

        for (const [id, item] of this._presetItems.entries())
            item.setOrnament(id === extState.presetId ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);

        for (const [id, item] of this._cornerItems.entries())
            item.setOrnament(id === extState.corner ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);

        if (this._pinItem.state !== extState.pinned)
            this._pinItem.setToggleState(extState.pinned);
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
        this._lastProgressRatio = 0;
        this._lastTimerRatio = 0;
        this._hoverHideId = 0;
        this._hoverShown = false;

        // Permanent zero-reparenting dual-view architecture:
        // 1. Desktop card permanently lives on the wallpaper layer (behind all windows)
        this._desktopCard = this._createCardView({interactive: false});
        Main.layoutManager._backgroundGroup.add_child(this._desktopCard.root);

        // 2. Hover peek card permanently lives in Shell chrome (above windows when hovered)
        this._hoverCard = this._createCardView({interactive: true});
        Main.layoutManager.addChrome(this._hoverCard.root, {
            affectsStruts: false,
            trackFullscreen: false,
        });

        this._indicator = new CusatMunIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'right');

        this._signals = [];
        const addSig = (obj, sig, cb) => {
            const id = obj.connect(sig, cb);
            this._signals.push([obj, id]);
        };

        addSig(Main.layoutManager, 'monitors-changed', () => this._repositionAll());
        addSig(global.display, 'workareas-changed', () => this._repositionAll());

        for (const view of [this._desktopCard, this._hoverCard]) {
            addSig(view.root, 'notify::width', () => {
                this._repositionAll();
                this._updateProgressBarsForView(view);
            });
            addSig(view.root, 'notify::height', () => this._repositionAll());
            addSig(view.progressTrack, 'notify::width', () => this._updateProgressBarsForView(view));
            addSig(view.timerTrack, 'notify::width', () => this._updateProgressBarsForView(view));
        }

        // Hover-to-show peek signals
        addSig(this._indicator, 'notify::hover', () => this._onHoverChanged());
        addSig(this._hoverCard.root, 'notify::hover', () => this._onHoverChanged());
        addSig(this._hoverCard.pinBtn, 'notify::hover', () => this._onHoverChanged());
        addSig(this._indicator.menu, 'open-state-changed', (_menu, isOpen) => {
            if (isOpen && !this.state.pinned)
                this._hideHoverCard(true);
        });

        this._applyPinState(true);
        this._tick();
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            this._repositionAll();
            this._updateProgressBarsForView(this._desktopCard);
            this._updateProgressBarsForView(this._hoverCard);
            return GLib.SOURCE_REMOVE;
        });

        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        this._cancelHoverHide();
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
        if (this._hoverCard) {
            Main.layoutManager.removeChrome(this._hoverCard.root);
            this._hoverCard.root.destroy();
            this._hoverCard = null;
        }
        if (this._desktopCard) {
            this._desktopCard.root.destroy();
            this._desktopCard = null;
        }
    }

    _createCardView({interactive}) {
        const root = new St.BoxLayout({
            style_class: 'cusat-mun-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: interactive,
            track_hover: interactive,
            can_focus: false,
            visible: false,
        });

        // Header with framed gold CUSAT crest, title, and Pin button
        const header = new St.BoxLayout({
            style_class: 'cusat-mun-header',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const logoWrap = new St.Bin({
            style_class: 'cusat-mun-logo-wrap',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const logoPath = GLib.build_filenamev([this.path, 'assets', 'cusat_logo_gold.png']);
        const logoUri = GLib.filename_to_uri(logoPath, null);
        const logo = new St.Widget({
            style_class: 'cusat-mun-logo',
            style: `background-image: url("${logoUri}");`,
        });
        logoWrap.set_child(logo);

        const titleBox = new St.BoxLayout({
            style_class: 'cusat-mun-title-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        titleBox.add_child(makeLabel({
            style_class: 'cusat-mun-kicker',
            text: 'KOCHI  ·  KERALA',
        }));
        titleBox.add_child(makeLabel({
            style_class: 'cusat-mun-title',
            text: 'CUSAT MUN 2027',
        }));
        titleBox.add_child(makeLabel({
            style_class: 'cusat-mun-venue',
            text: 'Cochin University of Science & Tech',
        }));

        const pinIcon = new St.Icon({
            icon_name: 'view-pin-symbolic',
            icon_size: 16,
        });
        const pinBtn = new St.Button({
            style_class: 'cusat-mun-pin-btn',
            child: pinIcon,
            reactive: interactive,
            track_hover: interactive,
            can_focus: interactive,
            y_align: Clutter.ActorAlign.START,
            accessible_name: 'Pin card to desktop',
        });
        if (interactive) {
            pinBtn.connect('clicked', () => {
                this.setPinned(!this.state.pinned);
            });
        }

        header.add_child(logoWrap);
        header.add_child(titleBox);
        header.add_child(pinBtn);
        root.add_child(header);

        root.add_child(new St.Widget({
            style_class: 'cusat-mun-divider',
            x_expand: true,
        }));

        // Status badge + dates row
        const badgeRow = new St.BoxLayout({
            style_class: 'cusat-mun-badge-row',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const statusBadge = makeLabel({
            style_class: 'cusat-mun-status-badge',
            text: 'COUNTDOWN',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const dateSpacer = new St.Widget({x_expand: true});
        const dateLabel = makeLabel({
            style_class: 'cusat-mun-date-text',
            text: '22–24 JAN 2027',
            y_align: Clutter.ActorAlign.CENTER,
        });
        badgeRow.add_child(statusBadge);
        badgeRow.add_child(dateSpacer);
        badgeRow.add_child(dateLabel);
        root.add_child(badgeRow);

        // Equal-width countdown tiles spanning the full card width
        const tilesRow = new St.BoxLayout({
            style_class: 'cusat-mun-tiles',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });
        tilesRow.layout_manager.homogeneous = true;

        const tiles = [];
        for (const unit of ['DAYS', 'HRS', 'MIN', 'SEC']) {
            const tile = new St.BoxLayout({
                style_class: 'cusat-mun-tile',
                orientation: Clutter.Orientation.VERTICAL,
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            const digit = makeLabel({
                style_class: 'cusat-mun-digit',
                text: '00',
                x_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
            });
            const lbl = makeLabel({
                style_class: 'cusat-mun-unit',
                text: unit,
                x_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
            });
            tile.add_child(digit);
            tile.add_child(lbl);
            tilesRow.add_child(tile);
            tiles.push(digit);
        }
        root.add_child(tilesRow);

        // Live / Concluded message box
        const messageBox = new St.BoxLayout({
            style_class: 'cusat-mun-message-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            visible: false,
        });
        const messageTitle = makeLabel({
            style_class: 'cusat-mun-message-title',
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
        });
        const messageSub = makeLabel({
            style_class: 'cusat-mun-message-sub',
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
        });
        messageBox.add_child(messageTitle);
        messageBox.add_child(messageSub);
        root.add_child(messageBox);

        // Full-width left-anchored progress bar
        const progressSection = new St.BoxLayout({
            style_class: 'cusat-mun-progress-section',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        const progressHeader = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
        });
        const progressLabel = makeLabel({
            style_class: 'cusat-mun-progress-label',
            text: 'ROAD TO CUSAT MUN',
            x_expand: true,
        });
        const progressPct = makeLabel({
            style_class: 'cusat-mun-progress-pct',
            text: '0%',
        });
        progressHeader.add_child(progressLabel);
        progressHeader.add_child(progressPct);

        const progBar = createProgressBar('cusat-mun-progress-track', 'cusat-mun-progress-fill');
        progressSection.add_child(progressHeader);
        progressSection.add_child(progBar.track);
        root.add_child(progressSection);

        // Built-in MUN Speech Timer / Stopwatch strip
        const timerBox = new St.BoxLayout({
            style_class: 'cusat-mun-timer-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            visible: false,
        });
        const timerRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const timerTitle = makeLabel({
            style_class: 'cusat-mun-timer-label',
            text: 'TIMER',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const timerValue = makeLabel({
            style_class: 'cusat-mun-timer-value',
            text: '00:00',
            y_align: Clutter.ActorAlign.CENTER,
        });
        timerRow.add_child(timerTitle);
        timerRow.add_child(timerValue);

        const timerBar = createProgressBar('cusat-mun-timer-track', 'cusat-mun-timer-fill');
        timerBox.add_child(timerRow);
        timerBox.add_child(timerBar.track);
        root.add_child(timerBox);

        // Balanced footer row with explicit flexible spacer
        const footerRow = new St.BoxLayout({
            style_class: 'cusat-mun-footer-row',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
        });
        const footerLeft = makeLabel({
            style_class: 'cusat-mun-footer',
            text: '22 Jan · 09:00 IST',
        });
        const footerSpacer = new St.Widget({x_expand: true});
        const footerUrl = makeLabel({
            style_class: 'cusat-mun-footer-url',
            text: 'cusat-mun-2027.vercel.app',
        });
        footerRow.add_child(footerLeft);
        footerRow.add_child(footerSpacer);
        footerRow.add_child(footerUrl);
        root.add_child(footerRow);

        return {
            root,
            pinBtn,
            statusBadge,
            tilesRow,
            tiles,
            messageBox,
            messageTitle,
            messageSub,
            progressLabel,
            progressPct,
            progressTrack: progBar.track,
            progressFill: progBar.fill,
            timerBox,
            timerTitle,
            timerValue,
            timerTrack: timerBar.track,
            timerFill: timerBar.fill,
            footerLeft,
        };
    }

    _applyPinState(immediate = false) {
        this._cancelHoverHide();
        if (!this._desktopCard || !this._hoverCard)
            return;

        this._hoverCard.root.remove_all_transitions();

        for (const view of [this._desktopCard, this._hoverCard]) {
            if (this.state.pinned) {
                view.pinBtn.add_style_class_name('cusat-mun-pin-btn-active');
                view.pinBtn.accessible_name = 'Unpin card from desktop';
            } else {
                view.pinBtn.remove_style_class_name('cusat-mun-pin-btn-active');
                view.pinBtn.accessible_name = 'Pin card to desktop';
            }
        }

        if (this.state.pinned) {
            this._hoverShown = false;
            this._hoverCard.root.opacity = 0;
            this._hoverCard.root.visible = false;
            this._desktopCard.root.opacity = 255;
            this._desktopCard.root.visible = true;
            this._repositionDesktopCard();
            this._updateProgressBarsForView(this._desktopCard);
        } else {
            this._desktopCard.root.visible = false;
            if (immediate || !this._isAnyHovered()) {
                this._hoverShown = false;
                this._hoverCard.root.opacity = 0;
                this._hoverCard.root.visible = false;
            } else {
                this._showHoverCard();
            }
            this._repositionHoverCard();
        }
    }

    _isAnyHovered() {
        return Boolean(
            this._indicator?.hover ||
            this._hoverCard?.root?.hover ||
            this._hoverCard?.pinBtn?.hover
        );
    }

    _cancelHoverHide() {
        if (this._hoverHideId) {
            GLib.source_remove(this._hoverHideId);
            this._hoverHideId = 0;
        }
    }

    _onHoverChanged() {
        if (this.state.pinned)
            return;

        if (this._isAnyHovered()) {
            this._cancelHoverHide();
            if (!this._indicator?.menu?.isOpen)
                this._showHoverCard();
        } else {
            this._scheduleHoverHide();
        }
    }

    _showHoverCard() {
        if (!this._hoverCard || this.state.pinned)
            return;

        this._cancelHoverHide();
        const card = this._hoverCard.root;
        card.remove_all_transitions();
        card.visible = true;
        this._repositionHoverCard();
        this._updateProgressBarsForView(this._hoverCard);

        if (!this._hoverShown) {
            this._hoverShown = true;
            card.opacity = 0;
            card.ease({
                opacity: 255,
                duration: HOVER_ANIM_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else {
            card.opacity = 255;
        }
    }

    _scheduleHoverHide() {
        this._cancelHoverHide();
        this._hoverHideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_HIDE_DELAY_MS, () => {
            this._hoverHideId = 0;
            if (!this.state.pinned && !this._isAnyHovered())
                this._hideHoverCard(false);
            return GLib.SOURCE_REMOVE;
        });
    }

    _hideHoverCard(immediate = false) {
        if (!this._hoverCard || this.state.pinned)
            return;

        this._cancelHoverHide();
        const card = this._hoverCard.root;
        card.remove_all_transitions();
        this._hoverShown = false;

        if (immediate || !card.visible) {
            card.opacity = 0;
            card.visible = false;
            return;
        }

        card.ease({
            opacity: 0,
            duration: HOVER_ANIM_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                if (this._hoverCard && !this.state.pinned && !this._hoverShown)
                    this._hoverCard.root.visible = false;
            },
        });
    }

    _updateProgressBarsForView(view) {
        if (!view)
            return;

        const progW = view.progressTrack.width > 0
            ? view.progressTrack.width
            : DEFAULT_PROGRESS_WIDTH;
        const progFillW = Math.round(Math.max(0, Math.min(1, this._lastProgressRatio)) * progW);
        view.progressFill.set_style(`width: ${progFillW}px;`);

        const timerW = view.timerTrack.width > 0
            ? view.timerTrack.width
            : DEFAULT_TIMER_WIDTH;
        const timerFillW = Math.round(Math.max(0, Math.min(1, this._lastTimerRatio)) * timerW);
        view.timerFill.set_style(`width: ${timerFillW}px;`);
    }

    _repositionAll() {
        this._repositionDesktopCard();
        this._repositionHoverCard();
    }

    _repositionDesktopCard() {
        if (!this._desktopCard)
            return;

        const monitorIdx = Main.layoutManager.primaryIndex;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIdx);
        if (!workArea)
            return;

        const card = this._desktopCard.root;
        const [, natW] = card.get_preferred_width(-1);
        const [, natH] = card.get_preferred_height(natW);
        const w = card.width > 0 ? card.width : (natW || 394);
        const h = card.height > 0 ? card.height : (natH || 270);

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

        card.set_position(Math.round(x), Math.round(y));
    }

    _repositionHoverCard() {
        if (!this._hoverCard || !this._indicator)
            return;

        const monitorIdx = Main.layoutManager.primaryIndex;
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIdx);
        if (!workArea)
            return;

        const card = this._hoverCard.root;
        const [, natW] = card.get_preferred_width(-1);
        const w = card.width > 0 ? card.width : (natW || 394);

        const [indX, indY] = this._indicator.get_transformed_position();
        const indW = this._indicator.width || 0;
        const indH = this._indicator.height || 0;
        let x = indX + (indW / 2) - (w / 2);
        let y = indY + indH + HOVER_GAP;

        const minX = workArea.x + 12;
        const maxX = workArea.x + workArea.width - w - 12;
        x = Math.max(minX, Math.min(maxX, x));
        y = Math.max(workArea.y + HOVER_GAP, y);
        card.set_position(Math.round(x), Math.round(y));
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

    _updateCardView(view, conf, timerInfo) {
        view.statusBadge.set_text(conf.badge);
        if (conf.phase === 'live') {
            view.statusBadge.add_style_class_name('cusat-mun-status-badge-live');
            view.root.add_style_class_name('cusat-mun-card-live');
        } else {
            view.statusBadge.remove_style_class_name('cusat-mun-status-badge-live');
            view.root.remove_style_class_name('cusat-mun-card-live');
        }

        if (conf.phase === 'upcoming') {
            view.tilesRow.visible = true;
            view.messageBox.visible = false;
            view.tiles[0].set_text(pad2(conf.days));
            view.tiles[1].set_text(pad2(conf.hours));
            view.tiles[2].set_text(pad2(conf.minutes));
            view.tiles[3].set_text(pad2(conf.seconds));
        } else if (conf.phase === 'live') {
            view.tilesRow.visible = false;
            view.messageBox.visible = true;
            view.messageTitle.set_text(`Day ${conf.dayNum} in Session`);
            view.messageSub.set_text(`${conf.hoursLeft}h ${pad2(conf.minutesLeft)}m left in conference`);
        } else {
            view.tilesRow.visible = false;
            view.messageBox.visible = true;
            view.messageTitle.set_text('Conference Concluded');
            const label = conf.daysSince === 1 ? '1 day ago' : `${conf.daysSince} days ago`;
            view.messageSub.set_text(`Ended 24 January 2027 · ${label}`);
        }

        view.progressLabel.set_text(conf.progressLabel);
        view.progressPct.set_text(`${Math.round(conf.progress * 100)}%`);
        view.footerLeft.set_text(conf.footerLeft);

        view.timerBox.visible = timerInfo.visible;
        if (timerInfo.visible) {
            view.timerTitle.set_text(`${timerInfo.presetLabel.toUpperCase()} · ${timerInfo.statusText.toUpperCase()}`);
            view.timerValue.set_text(timerInfo.clockText);

            view.timerBox.remove_style_class_name('cusat-mun-timer-box-paused');
            view.timerBox.remove_style_class_name('cusat-mun-timer-box-done');
            view.timerFill.remove_style_class_name('cusat-mun-timer-fill-done');

            if (timerInfo.done) {
                view.timerBox.add_style_class_name('cusat-mun-timer-box-done');
                view.timerFill.add_style_class_name('cusat-mun-timer-fill-done');
            } else if (timerInfo.paused) {
                view.timerBox.add_style_class_name('cusat-mun-timer-box-paused');
            }

            view.timerTrack.visible = !timerInfo.isStopwatch;
        }

        this._updateProgressBarsForView(view);
    }

    _tick() {
        if (!this._desktopCard || !this._hoverCard || !this._indicator)
            return;

        const nowMs = Date.now();
        const conf = computeConferenceState(nowMs);
        const timerInfo = this._computeTimerInfo(nowMs);

        this._lastProgressRatio = conf.progress;
        this._lastTimerRatio = timerInfo.visible
            ? (timerInfo.done ? 1 : timerInfo.progress)
            : 0;

        this._updateCardView(this._desktopCard, conf, timerInfo);
        this._updateCardView(this._hoverCard, conf, timerInfo);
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
        this._repositionAll();
    }

    resetTimer() {
        this._timerRunning = false;
        this._timerStarted = false;
        this._timerDone = false;
        this._timerElapsedMs = 0;
        this._timerLastTickMs = 0;
        this._tick();
        this._repositionAll();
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
        this._repositionDesktopCard();
        this._tick();
    }

    setPinned(pinned) {
        this.state.pinned = Boolean(pinned);
        saveState(this.state);
        this._applyPinState(false);
        this._tick();
    }
}
