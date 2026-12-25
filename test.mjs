import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.join(root, 'cusat-mun-countdown@local');
const metaPath = path.join(extDir, 'metadata.json');
const cssPath = path.join(extDir, 'stylesheet.css');
const extPath = path.join(extDir, 'extension.js');
const logoPath = path.join(extDir, 'assets', 'cusat_logo_gold.png');

// 1. Validate metadata.json
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
assert.equal(meta.uuid, 'cusat-mun-countdown@local');
assert.ok(Array.isArray(meta['shell-version']) && meta['shell-version'].includes('51'));

// 2. Validate logo asset exists and is a PNG
const logo = fs.readFileSync(logoPath);
assert.equal(logo.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

// 3. Validate St CSS compatibility (and prevent Pango letter-spacing truncation bug)
const css = fs.readFileSync(cssPath, 'utf8');
assert.equal(/backdrop-filter|display:\s*(flex|grid)|linear-gradient|\bgap:|letter-spacing/i.test(css), false,
    'stylesheet.css contains CSS unsupported by GNOME St or prone to label truncation');

// 4. Unit-test pure countdown and clock helpers + GNOME Shell 51 API guards
const src = fs.readFileSync(extPath, 'utf8');
assert.equal(src.includes('affectsInputRegion'), false,
    'addChrome in GNOME Shell 51 rejects affectsInputRegion');
assert.ok(src.includes('affectsStruts: false'), 'hover chrome must not affect struts');
assert.ok(src.includes('trackFullscreen: false'), 'hover chrome must declare trackFullscreen');
assert.ok(src.includes('Pango.EllipsizeMode.NONE'), 'labels must disable ellipsizing');
assert.ok(src.includes('homogeneous = true'), 'countdown tiles must be equal width');
const snippet = src.slice(src.indexOf('const SITE_URL'), src.indexOf('function loadState()'));
const GLibStub = {
    build_filenamev: parts => parts.join('/'),
    get_user_config_dir: () => '/tmp',
};
const loadHelpers = new Function('GLib', `${snippet}\nreturn { computeConferenceState, formatClock, pad2 };`);
const {computeConferenceState, formatClock, pad2} = loadHelpers(GLibStub);

const upcoming = computeConferenceState(Date.parse('2026-12-25T16:00:00+05:30'));
assert.equal(upcoming.phase, 'upcoming');
assert.equal(upcoming.days, 27);
assert.equal(upcoming.hours, 17);
assert.equal(upcoming.minutes, 0);
assert.equal(upcoming.seconds, 0);
assert.equal(upcoming.panelText, '27d · CUSAT MUN');

const almostOpen = computeConferenceState(Date.parse('2027-01-22T08:59:59+05:30'));
assert.equal(almostOpen.phase, 'upcoming');
assert.equal(almostOpen.days, 0);
assert.equal(almostOpen.seconds, 1);
assert.equal(almostOpen.panelText, '00:00 · CUSAT MUN');

const day1 = computeConferenceState(Date.parse('2027-01-22T10:30:00+05:30'));
assert.equal(day1.phase, 'live');
assert.equal(day1.dayNum, 1);
assert.equal(day1.badge, 'DAY 1 · LIVE');
assert.equal(day1.panelText, 'D1 · CUSAT MUN');

const day2 = computeConferenceState(Date.parse('2027-01-23T00:05:00+05:30'));
assert.equal(day2.phase, 'live');
assert.equal(day2.dayNum, 2);

const day3 = computeConferenceState(Date.parse('2027-01-24T18:00:00+05:30'));
assert.equal(day3.phase, 'live');
assert.equal(day3.dayNum, 3);

const ended = computeConferenceState(Date.parse('2027-01-26T20:00:00+05:30'));
assert.equal(ended.phase, 'ended');
assert.equal(ended.daysSince, 2);
assert.equal(ended.badge, 'CONCLUDED');
assert.equal(ended.panelText, 'CUSAT MUN');

assert.equal(formatClock(45), '00:45');
assert.equal(formatClock(90), '01:30');
assert.equal(formatClock(3661), '01:01:01');
assert.equal(pad2(5), '05');

console.log('All CUSAT MUN 2027 extension checks passed.');
