import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_calendar_drag.js. The plugin has no JS
// toolchain of its own: jsdom and the vanilla Redmine 6.0.6 calendar fixture
// come from the sibling theme repo (override with RF_THEME_DIR).
// Run: node --test test/js/calendar_drag.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const FIX = readFileSync(path.join(THEME, 'test/fixtures/issues_calendar.html'), 'utf8');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_calendar_drag.js'), 'utf8');
const CFG = {
  firstDay: '2026-08-31', url: '/friendly/issues/__ID__/dates',
  issues: {
    579: { s: true, d: true, v: 7, start: '2026-09-04', due: '2026-09-04' },
    578: { s: true, d: true, v: 3, start: '2026-09-01', due: '2026-09-04' },
    584: { s: true, d: true, v: 1, start: '2026-09-24', due: '2026-09-28' },
    583: { s: false, d: true, start: '2026-09-25', due: '2026-09-25' }
  },
  i18n: { moved: 'Moved', undo: 'Undo', reverted: 'Reverted', error: 'Err' }
};
function load({ store = {}, wide = true, fetchRes = { ok: true, status: 200, body: { id: 1, lock_version: 8 } } } = {}) {
  const dom = new JSDOM(FIX.replace('<head>', '<head><meta name="csrf-token" content="tok">'), { url: 'http://localhost/issues/calendar', runScripts: 'outside-only' });
  const w = dom.window;
  for (const [k, v] of Object.entries(store)) w.sessionStorage.setItem(k, v);
  w.matchMedia = () => ({ matches: wide, addEventListener() {} });
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: fetchRes.ok, status: fetchRes.status, json: () => Promise.resolve(fetchRes.body) }); };
  let reloaded = 0;
  w.__reload = () => { reloaded++; };
  w.RedmineFriendlyCalendarDrag = CFG;
  w.eval(JS.replace(/window\.location\.reload\(\)/g, 'window.__reload()'));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document, calls, reloaded: () => reloaded };
}
const chip = (d, id) => [...d.querySelectorAll('ul.cal div.issue')].find((e) => e.querySelector(`a[href="/issues/${id}"]`));
const cell = (d, iso) => { const start = Date.UTC(2026, 7, 31); const i = (Date.parse(iso + 'T00:00:00Z') - start) / 864e5; return d.querySelectorAll('ul.cal li.calbody')[i]; };
function fire(w, el, type) { const e = new w.Event(type, { bubbles: true, cancelable: true }); e.dataTransfer = { setData() {}, effectAllowed: '', dropEffect: '' }; el.dispatchEvent(e); return e; }
function dnd(w, src, dst) { fire(w, src, 'dragstart'); const over = fire(w, dst, 'dragover'); const drop = fire(w, dst, 'drop'); fire(w, src, 'dragend'); return { over, drop }; }
const tick = () => new Promise((r) => setTimeout(r, 0));

test('only chips with editable dates become draggable', () => {
  const { d } = load();
  assert.equal(chip(d, 579).getAttribute('draggable'), 'true');
  assert.equal(chip(d, 584).getAttribute('draggable'), 'true');
  assert.equal(chip(d, 583).getAttribute('draggable'), 'false', 'one-day chip needs both dates editable');
  assert.equal(chip(d, 582).getAttribute('draggable'), 'false', 'not in config');
  assert.equal(chip(d, 579).querySelector('a.issue').getAttribute('draggable'), 'false');
});

test('nothing is draggable on narrow screens', () => {
  const { d } = load({ wide: false });
  assert.equal(chip(d, 579).getAttribute('draggable'), 'false');
});

test('one-day chip moves both dates', async () => {
  const { w, d, calls, reloaded } = load();
  const { over } = dnd(w, chip(d, 579), cell(d, '2026-09-08'));
  assert.ok(over.defaultPrevented);
  await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/issues/579/dates');
  assert.equal(calls[0].opts.method, 'PATCH');
  assert.equal(calls[0].opts.headers['X-CSRF-Token'], 'tok');
  assert.equal(decodeURIComponent(calls[0].opts.body), 'issue[start_date]=2026-09-08&issue[due_date]=2026-09-08&issue[lock_version]=7');
  assert.equal(reloaded(), 1);
  assert.deepEqual(JSON.parse(w.sessionStorage.getItem('rfs.calendarDrag')), { id: '579', undo: { start_date: '2026-09-04', due_date: '2026-09-04', lock_version: 8 } });
});

test('due chip moves only the due date', async () => {
  const { w, d, calls } = load();
  dnd(w, chip(d, 578), cell(d, '2026-09-10'));
  await tick();
  assert.equal(decodeURIComponent(calls[0].opts.body), 'issue[due_date]=2026-09-10&issue[lock_version]=3');
});

test('start chip moves only the start date, across a month boundary', async () => {
  const { w, d, calls } = load();
  dnd(w, chip(d, 584), cell(d, '2026-08-31'));
  await tick();
  assert.equal(decodeURIComponent(calls[0].opts.body), 'issue[start_date]=2026-08-31&issue[lock_version]=1');
});

test('start dropped after the due date, or a no-op drop, is refused', async () => {
  const { w, d, calls } = load();
  const a = dnd(w, chip(d, 584), cell(d, '2026-10-01'));
  const b = dnd(w, chip(d, 584), cell(d, '2026-09-24'));
  await tick();
  assert.ok(!a.over.defaultPrevented && !b.over.defaultPrevented);
  assert.equal(calls.length, 0);
});

test('server error shows an alert toast and does not reload', async () => {
  const { w, d, reloaded } = load({ fetchRes: { ok: false, status: 422, body: { errors: ['Bad date'] } } });
  dnd(w, chip(d, 578), cell(d, '2026-09-10'));
  await tick(); await tick();
  const t = d.getElementById('rfs-cal-toast');
  assert.equal(t.getAttribute('role'), 'alert');
  assert.equal(t.textContent, 'Bad date');
  assert.equal(reloaded(), 0);
});

test('after reload an undo toast reverts the change', async () => {
  const { w, d, calls, reloaded } = load({ store: { 'rfs.calendarDrag': JSON.stringify({ id: '578', undo: { due_date: '2026-09-04', lock_version: 4 } }) } });
  const t = d.getElementById('rfs-cal-toast');
  assert.equal(t.getAttribute('role'), 'status');
  t.querySelector('button').click();
  await tick(); await tick();
  assert.equal(decodeURIComponent(calls[0].opts.body), 'issue[due_date]=2026-09-04&issue[lock_version]=4');
  assert.equal(reloaded(), 1);
  assert.deepEqual(JSON.parse(w.sessionStorage.getItem('rfs.calendarDrag')), { reverted: true });
});

test('undo of a previously empty date sends an empty value', async () => {
  const { d, calls } = load({ store: { 'rfs.calendarDrag': JSON.stringify({ id: '584', undo: { start_date: null } }) } });
  d.getElementById('rfs-cal-toast').querySelector('button').click();
  await tick();
  assert.equal(decodeURIComponent(calls[0].opts.body), 'issue[start_date]=');
});
