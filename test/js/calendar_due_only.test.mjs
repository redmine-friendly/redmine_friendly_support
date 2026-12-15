import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_calendar_due_only.js (jsdom + calendar
// fixture from the sibling theme repo, override with RF_THEME_DIR).
// Run: node --test test/js/calendar_due_only.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const FIX = readFileSync(path.join(THEME, 'test/fixtures/issues_calendar.html'), 'utf8');
const THEME_JS = readFileSync(path.join(THEME, 'javascripts/theme.js'), 'utf8');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_calendar_due_only.js'), 'utf8');

function load({ on = false, toggle = true, theme = false, ok = true, wide = true } = {}) {
  const dom = new JSDOM(FIX.replace('<head>', '<head><meta name="csrf-token" content="tok">'),
    { url: 'http://localhost/issues/calendar', runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({ matches: wide, addEventListener() {} });
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok, status: ok ? 200 : 500 }); };
  w.RedmineFriendlyCalendarDueOnly = {
    on, toggle, url: '/friendly/calendar/preferences', hide: [584],
    i18n: { label: 'Jen terminy', title: 'Skryt zacatky', error: 'Chyba' }
  };
  if (theme) w.eval(THEME_JS);
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document, calls };
}
const chip = (d, id) => [...d.querySelectorAll('ul.cal div.issue')].find((e) => e.querySelector(`a[href="/issues/${id}"]`));
const tick = () => new Promise((r) => setTimeout(r, 0));

test('marks only listed start-only chips; one-day and ending chips are untouched', () => {
  const { d } = load();
  assert.ok(chip(d, 584).classList.contains('rfs-cal-start'));
  assert.ok(!chip(d, 579).classList.contains('rfs-cal-start'), 'one-day');
  assert.ok(!chip(d, 578).classList.contains('rfs-cal-start'), 'ending chip');
  assert.ok(chip(d, 584).closest('li').classList.contains('rfs-cal-only-start'));
  assert.ok(!chip(d, 579).closest('li').classList.contains('rfs-cal-only-start'));
});

test('initial state follows the config and the button reflects it', () => {
  const off = load({ on: false }).d;
  assert.ok(!off.documentElement.classList.contains('rfs-due-only'));
  assert.equal(off.querySelector('button.rfs-cal-dueonly').getAttribute('aria-pressed'), 'false');
  const on = load({ on: true }).d;
  assert.ok(on.documentElement.classList.contains('rfs-due-only'));
  assert.equal(on.querySelector('button.rfs-cal-dueonly').getAttribute('aria-pressed'), 'true');
});

test('without the theme the toggle sits in its own bar above the calendar', () => {
  const { d } = load();
  const bar = d.querySelector('p.rfs-cal-dueonly-bar');
  assert.ok(bar);
  assert.ok(bar.compareDocumentPosition(d.querySelector('ul.cal')) & 4);
  assert.equal(bar.querySelector('button').textContent, 'Jen terminy');
  assert.equal(bar.querySelector('button').title, 'Skryt zacatky');
});

test('with the Friendly theme the toggle joins the calendar header before the filter button', () => {
  const { d } = load({ theme: true });
  const btn = d.querySelector('.rf-cal-head button.rfs-cal-dueonly');
  assert.ok(btn, 'in header');
  assert.equal(btn.nextElementSibling, d.querySelector('.rf-cal-head button.rf-qt-btn'));
  assert.equal(d.querySelector('p.rfs-cal-dueonly-bar'), null);
});

test('clicking toggles the mode and saves the choice', async () => {
  const { d, calls } = load({ on: false });
  const btn = d.querySelector('button.rfs-cal-dueonly');
  btn.click();
  assert.ok(d.documentElement.classList.contains('rfs-due-only'));
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/calendar/preferences');
  assert.equal(calls[0].opts.method, 'PATCH');
  assert.equal(calls[0].opts.body, 'due_only=1');
  assert.equal(calls[0].opts.headers['X-CSRF-Token'], 'tok');
  btn.click();
  await tick();
  assert.equal(calls[1].opts.body, 'due_only=0');
  assert.ok(!d.documentElement.classList.contains('rfs-due-only'));
});

test('a second click while saving is ignored, so the last click is what gets stored', async () => {
  const { w, d, calls } = load({ on: false });
  let release;
  w.fetch = (url, opts) => { calls.push({ url, opts }); return new Promise((r) => { release = () => r({ ok: true, status: 200 }); }); };
  const btn = d.querySelector('button.rfs-cal-dueonly');
  btn.click();
  assert.equal(btn.disabled, true);
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  btn.click();
  assert.equal(calls.length, 1, 'no concurrent save');
  assert.ok(d.documentElement.classList.contains('rfs-due-only'), 'state unchanged by the ignored click');
  release();
  await tick(); await tick();
  assert.equal(btn.disabled, false);
  assert.equal(btn.getAttribute('aria-busy'), null);
  btn.click();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].opts.body, 'due_only=0');
});

test('a failed save reverts the mode and shows an alert', async () => {
  const { d } = load({ on: false, ok: false });
  d.querySelector('button.rfs-cal-dueonly').click();
  await tick(); await tick();
  assert.ok(!d.documentElement.classList.contains('rfs-due-only'));
  const t = d.getElementById('rfs-cal-toast');
  assert.equal(t.getAttribute('role'), 'alert');
  assert.equal(t.textContent, 'Chyba');
  assert.equal(d.querySelector('button.rfs-cal-dueonly').disabled, false, 'usable again after a failure');
});

test('anonymous users get the default mode without a toggle', () => {
  const { d } = load({ on: true, toggle: false });
  assert.equal(d.querySelector('button.rfs-cal-dueonly'), null);
  assert.ok(d.documentElement.classList.contains('rfs-due-only'));
});
