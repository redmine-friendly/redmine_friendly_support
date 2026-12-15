import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_search.js (jsdom + a page fixture with the
// core #quick-search form from the sibling theme repo, override with RF_THEME_DIR).
// Run: node --test test/js/live_search.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const FIX = readFileSync(path.join(THEME, 'test/fixtures/issues_calendar.html'), 'utf8');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_search.js'), 'utf8');

const DATA = {
  issues: [
    { id: 7, label: '#7 Open one', project: 'eCookbook', status: 'New', closed: false },
    { id: 8, label: '#8 Closed one', project: 'eCookbook', status: 'Closed', closed: true }
  ],
  projects: [{ id: 1, identifier: 'ecookbook', name: 'eCookbook' }]
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function load({ enabled = true, drawer = false, action = '/search', respond, narrow = false } = {}) {
  const html = FIX.replace('<form action="/search"', `<form action="${action}"`)
    .replace('<input type="text" name="q"', '<input type="hidden" name="scope" value="subprojects"><input type="text" name="q"');
  const dom = new JSDOM(html, { url: 'http://localhost/issues/calendar', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = () => ({ matches: narrow });
  const calls = [];
  const pending = [];
  w.fetch = (url) => {
    calls.push(url);
    if (respond) return respond(url, calls.length);
    return Promise.resolve({ ok: true, json: () => Promise.resolve(DATA) });
  };
  const opened = [];
  w.RedmineFriendlySupportConfig = {
    features: { liveSearch: enabled },
    drawer: { enabled: drawer },
    search: {
      url: '/friendly/search',
      issueTemplate: '/issues/__ID__',
      projectTemplate: '/projects/__ID__',
      i18n: { issues: 'Ukoly', projects: 'Projekty', all: 'Hledat "%{q}" vsude', empty: 'Nic' }
    }
  };
  w.RF = { issueDrawer: { open: (id) => opened.push(id) } };
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const input = w.document.getElementById('q');
  return { w, doc: w.document, input, calls, opened, pending };
}

async function type(env, value) {
  env.input.focus();
  env.input.value = value;
  env.input.dispatchEvent(new env.w.Event('input', { bubbles: true }));
  await sleep(300);
  await sleep(0);
}

function key(env, k, opts = {}) {
  const e = new env.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts });
  (opts.target || env.input).dispatchEvent(e);
  return e;
}

const list = (env) => env.doc.querySelector('.rf-qs-list');

test('does nothing when the feature is off', () => {
  const env = load({ enabled: false });
  assert.equal(list(env), null);
  assert.equal(env.input.getAttribute('role'), null);
});

test('marks the input as a combobox and turns off browser autocomplete', () => {
  const env = load();
  assert.equal(env.input.getAttribute('role'), 'combobox');
  assert.equal(env.input.getAttribute('autocomplete'), 'off');
  assert.equal(env.input.getAttribute('aria-expanded'), 'false');
  assert.ok(env.doc.querySelector('#quick-search .rf-qs-list'));
});

test('debounces typing into one request with the query', async () => {
  const env = load();
  env.input.focus();
  for (const v of ['co', 'coo', 'cook']) {
    env.input.value = v;
    env.input.dispatchEvent(new env.w.Event('input', { bubbles: true }));
    await sleep(50);
  }
  await sleep(300);
  assert.deepEqual(env.calls, ['/friendly/search?q=cook']);
});

test('short text does not query, a bare number does', async () => {
  const env = load();
  await type(env, 'c');
  assert.equal(env.calls.length, 0);
  assert.equal(list(env).hidden, true);
  await type(env, '7');
  assert.deepEqual(env.calls, ['/friendly/search?q=7']);
});

test('sends the current project taken from the core form action', async () => {
  const env = load({ action: '/redmine/projects/ecookbook/search' });
  await type(env, 'cook');
  assert.deepEqual(env.calls, ['/friendly/search?q=cook&project=ecookbook']);
});

test('renders issue and project groups plus a search everywhere link', async () => {
  const env = load({ action: '/projects/ecookbook/search' });
  await type(env, 'one');
  const l = list(env);
  assert.equal(l.hidden, false);
  assert.equal(env.input.getAttribute('aria-expanded'), 'true');
  const heads = [...l.querySelectorAll('.rf-qs-head')].map((h) => h.textContent);
  assert.deepEqual(heads, ['Ukoly', 'Projekty']);
  const links = [...l.querySelectorAll('a.rf-qs-item')].map((a) => a.getAttribute('href'));
  assert.deepEqual(links.slice(0, 3), ['/issues/7', '/issues/8', '/projects/ecookbook']);
  assert.ok(l.querySelector('a[href="/issues/8"]').classList.contains('rf-qs-closed'));
  const all = l.querySelector('a.rf-qs-all');
  assert.equal(all.textContent, 'Hledat "one" vsude');
  assert.equal(all.getAttribute('href'), '/projects/ecookbook/search?scope=subprojects&q=one');
});

test('an issue found by its checklist shows the matching item', async () => {
  const data = { issues: [{ id: 9, label: '#9 Nine', project: 'eCookbook', status: 'New', closed: false, checklist: 'Check <b>it</b>' }], projects: [] };
  const env = load({ respond: () => Promise.resolve({ ok: true, json: () => Promise.resolve(data) }) });
  await type(env, 'check');
  const a = list(env).querySelector('a[href="/issues/9"]');
  assert.equal(a.querySelector('.rf-qs-match').textContent, '☑ Check <b>it</b>');
  assert.equal(a.querySelector('b'), null);
  assert.equal(list(env).querySelectorAll('.rf-qs-match').length, 1);
});

test('shows an empty note when nothing matches', async () => {
  const env = load({ respond: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ issues: [], projects: [] }) }) });
  await type(env, 'zzz');
  assert.equal(list(env).querySelector('.rf-qs-empty').textContent, 'Nic');
  assert.ok(list(env).querySelector('a.rf-qs-all'));
});

test('ignores a stale response that arrives after a newer one', async () => {
  const resolvers = [];
  const env = load({
    respond: () => new Promise((res) => resolvers.push(res))
  });
  await type(env, 'old');
  await type(env, 'new');
  const mk = (label) => ({ ok: true, json: () => Promise.resolve({ issues: [{ id: 1, label, project: 'P', status: 'S', closed: false }], projects: [] }) });
  resolvers[1](mk('#1 new'));
  await sleep(0);
  resolvers[0](mk('#1 old'));
  await sleep(0);
  assert.equal(list(env).querySelector('.rf-qs-main').textContent, '#1 new');
});

test('Enter without a picked result keeps the core form submit', async () => {
  const env = load();
  await type(env, 'one');
  const e = key(env, 'Enter');
  assert.equal(e.defaultPrevented, false);
});

test('arrows pick a result and Enter opens an issue in the drawer', async () => {
  const env = load({ drawer: true });
  await type(env, 'one');
  key(env, 'ArrowDown');
  key(env, 'ArrowDown');
  const active = list(env).querySelector('.rf-qs-active');
  assert.equal(active.getAttribute('href'), '/issues/8');
  assert.equal(env.input.getAttribute('aria-activedescendant'), active.id);
  key(env, 'ArrowUp');
  const e = key(env, 'Enter');
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(env.opened, ['7']);
  assert.equal(list(env).hidden, true);
});

test('click opens the drawer, modified click is left to the browser', async () => {
  const env = load({ drawer: true });
  await type(env, 'one');
  const a = list(env).querySelector('a[href="/issues/7"]');
  const plain = new env.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  a.dispatchEvent(plain);
  assert.equal(plain.defaultPrevented, true);
  assert.deepEqual(env.opened, ['7']);
  await type(env, 'one!');
  const b = list(env).querySelector('a[href="/issues/7"]');
  const ctrl = new env.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
  b.dispatchEvent(ctrl);
  assert.equal(ctrl.defaultPrevented, false);
  assert.deepEqual(env.opened, ['7']);
});

test('without the drawer an issue click is a normal link', async () => {
  const env = load({ drawer: false });
  await type(env, 'one');
  const a = list(env).querySelector('a[href="/issues/7"]');
  const ev = new env.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  a.addEventListener('click', (x) => x.preventDefault());
  a.dispatchEvent(ev);
  assert.deepEqual(env.opened, []);
});

test('Escape closes the list, a click outside too', async () => {
  const env = load();
  await type(env, 'one');
  const e = key(env, 'Escape');
  assert.equal(e.defaultPrevented, true);
  assert.equal(list(env).hidden, true);
  key(env, 'ArrowDown');
  assert.equal(list(env).hidden, false);
  env.doc.body.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true }));
  assert.equal(list(env).hidden, true);
});

test('slash focuses the search box unless typing elsewhere', () => {
  const env = load();
  const e = key(env, '/', { target: env.doc.body });
  assert.equal(e.defaultPrevented, true);
  assert.equal(env.doc.activeElement, env.input);
  const other = env.doc.createElement('textarea');
  env.doc.body.appendChild(other);
  other.focus();
  const e2 = key(env, '/', { target: other });
  assert.equal(e2.defaultPrevented, false);
  assert.equal(env.doc.activeElement, other);
});

test('on a narrow screen a tap on the search icon opens the search bar', async () => {
  const env = load({ narrow: true });
  const qs = env.doc.getElementById('quick-search');
  qs.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }));
  assert.ok(qs.classList.contains('rf-qs-open'));
  assert.equal(env.doc.activeElement, env.input);
  assert.match(qs.style.getPropertyValue('--rf-qs-top'), /px$/);
  await type(env, 'one');
  assert.equal(list(env).hidden, false);
  key(env, 'Escape');
  assert.equal(list(env).hidden, true);
  assert.ok(qs.classList.contains('rf-qs-open'));
  key(env, 'Escape');
  assert.ok(!qs.classList.contains('rf-qs-open'));
  qs.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }));
  env.doc.body.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true }));
  assert.ok(!qs.classList.contains('rf-qs-open'));
});

test('on a wide screen the icon tap does not toggle the bar', () => {
  const env = load({ narrow: false });
  const qs = env.doc.getElementById('quick-search');
  qs.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }));
  assert.ok(!qs.classList.contains('rf-qs-open'));
});

test('slash opens the bar on a narrow screen', () => {
  const env = load({ narrow: true });
  key(env, '/', { target: env.doc.body });
  assert.ok(env.doc.getElementById('quick-search').classList.contains('rf-qs-open'));
  assert.equal(env.doc.activeElement, env.input);
});
