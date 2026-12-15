import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_pins.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));

function toggle(id, on, action) {
  return `<form class="friendly-pin-toggle" method="post" action="${action || '/friendly/pins/' + id}" data-issue-id="${id}" data-pin-label="Pin" data-unpin-label="Unpin">` +
    (on ? '<input type="hidden" name="_method" value="delete">' : '') +
    `<input type="hidden" name="authenticity_token" value="tok"><input type="hidden" name="back_url" value="/issues/${id}">` +
    `<button class="friendly-pin-button${on ? ' friendly-pin-on' : ''}" type="submit" title="${on ? 'Unpin' : 'Pin'}" aria-pressed="${on}"><span class="friendly-pin-icon"></span><span class="friendly-pin-label">${on ? 'Unpin' : 'Pin'}</span></button></form>`;
}

function page({ on = false, sidebar = true, favorites = true, count = 0, action, block = '' } = {}) {
  const side = sidebar ? `<aside id="rf-sidebar"><div class="rf-navlist"></div>${favorites ? '<div class="rf-favorites"></div>' : ''}</aside>` : '';
  return `<!DOCTYPE html><html><head><meta name="csrf-token" content="tok"></head><body>${side}
    <div id="content"><div class="contextual"><a class="icon icon-edit" href="/issues/5/edit">Edit</a></div>
    <div class="issue details">${toggle(5, on, action)}</div>${block}</div>
    <nav id="friendly-pinned" class="friendly-pinned-nav" hidden data-count="${count}"><div class="rf-fav-head">Pinned</div><div class="friendly-pinned-links">${count ? '<a class="rf-fav-link friendly-pinned-link" href="/issues/5"><span class="rf-fav-name">Five</span></a>' : ''}</div></nav>
    </body></html>`;
}

function load(html, respond, url = 'http://localhost/issues/5') {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  w.fetch = (u, opts) => {
    calls.push({ url: u, opts });
    return gate.then(() => (respond instanceof Error ? Promise.reject(respond) : respond));
  };
  w.FormData = w.FormData || dom.window.FormData;
  w.RedmineFriendlyPins = { i18n: { error: 'Failed' } };
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { dom, w, d: w.document, calls, release };
}

const ok = (data) => ({ ok: true, status: 200, json: () => Promise.resolve(data) });
const fail = (status, data) => ({ ok: false, status, json: () => Promise.resolve(data || {}) });
const submit = (w, form) => form.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const pinsData = (pinned, pins) => ({ pinned, count: pins.length, pins });
const FIVE = { id: 5, subject: 'Five', project: 'P', url: '/issues/5' };

test('moves the issue page toggle into the contextual bar', async () => {
  const { d } = load(page());
  await tick();
  const bar = d.querySelector('#content > .contextual');
  assert.equal(bar.firstElementChild.tagName, 'FORM');
  assert.ok(bar.firstElementChild.classList.contains('friendly-pin-toggle'));
});

test('places the sidebar shell after favorites and keeps it hidden at zero', async () => {
  const { d } = load(page({ count: 0 }));
  await tick();
  const nav = d.getElementById('friendly-pinned');
  assert.equal(nav.previousElementSibling.className, 'rf-favorites');
  assert.ok(nav.classList.contains('rf-pinned'));
  assert.equal(nav.hidden, true);
});

test('sidebar shell goes after the navlist without favorites and shows with pins', async () => {
  const { d } = load(page({ favorites: false, count: 1 }));
  await tick();
  const nav = d.getElementById('friendly-pinned');
  assert.equal(nav.previousElementSibling.className, 'rf-navlist');
  assert.equal(nav.hidden, false);
  assert.ok(nav.querySelector('a.rf-fav-active'), 'current issue link marked active');
});

test('submit posts FormData with _method and CSRF, optimistic and disabled', async () => {
  const { w, d, calls, release } = load(page({ on: true }), ok(pinsData(false, [])));
  await tick();
  const form = d.querySelector('form.friendly-pin-toggle');
  const btn = form.querySelector('button');
  submit(w, form);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, form.action);
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.credentials, 'same-origin');
  assert.equal(calls[0].opts.headers.Accept, 'application/json');
  assert.equal(calls[0].opts.headers['X-CSRF-Token'], 'tok');
  assert.equal(calls[0].opts.body.get('_method'), 'delete');
  assert.equal(calls[0].opts.body.get('authenticity_token'), 'tok');
  assert.equal(calls[0].opts.headers['Content-Type'], undefined, 'browser sets multipart boundary');
  assert.equal(btn.getAttribute('aria-pressed'), 'false', 'optimistic');
  assert.ok(btn.disabled);
  submit(w, form);
  assert.equal(calls.length, 1, 'no double submit');
  release();
  await tick(); await tick();
  assert.ok(!btn.disabled);
  assert.equal(form.querySelector('input[name="_method"]'), null, 'next submit pins again');
  assert.equal(btn.title, 'Pin');
});

test('uses form.action under a sub-URI', async () => {
  const { w, d, calls } = load(page({ action: '/redmine/friendly/pins/5' }), ok(pinsData(true, [FIVE])));
  await tick();
  submit(w, d.querySelector('form.friendly-pin-toggle'));
  assert.equal(calls[0].url, 'http://localhost/redmine/friendly/pins/5');
});

test('stale tab: server state wins', async () => {
  const { w, d, release } = load(page({ on: false }), ok(pinsData(false, [])));
  await tick();
  const form = d.querySelector('form.friendly-pin-toggle');
  submit(w, form);
  release();
  await tick(); await tick();
  assert.equal(form.querySelector('button').getAttribute('aria-pressed'), 'false');
});

test('error reverts and shows an alert with the server message', async () => {
  const { w, d, release } = load(page({ on: false }), fail(422, { error: 'Max 50', pinned: false }));
  await tick();
  const form = d.querySelector('form.friendly-pin-toggle');
  submit(w, form);
  release();
  await tick(); await tick();
  assert.equal(form.querySelector('button').getAttribute('aria-pressed'), 'false');
  const alert = d.querySelector('.friendly-pin-alert[role="alert"]');
  assert.equal(alert.textContent, 'Max 50');
});

test('network error reverts with the generic message', async () => {
  const { w, d, release } = load(page({ on: true }), new Error('down'));
  await tick();
  const form = d.querySelector('form.friendly-pin-toggle');
  submit(w, form);
  release();
  await tick(); await tick();
  assert.equal(form.querySelector('button').getAttribute('aria-pressed'), 'true');
  assert.ok(form.querySelector('input[name="_method"]'));
  assert.equal(d.querySelector('.friendly-pin-alert').textContent, 'Failed');
});

test('sidebar rebuilt as text: 0 -> 1 shows, 1 -> 0 hides, XSS stays text', async () => {
  const evil = { id: 5, subject: '<img src=x onerror=alert(1)>', project: '<b>P</b>', url: '/issues/5' };
  const r1 = load(page({ count: 0 }), ok(pinsData(true, [evil])));
  await tick();
  submit(r1.w, r1.d.querySelector('form.friendly-pin-toggle'));
  r1.release();
  await tick(); await tick();
  const nav = r1.d.getElementById('friendly-pinned');
  assert.equal(nav.hidden, false);
  assert.equal(nav.getAttribute('data-count'), '1');
  assert.equal(nav.querySelector('img'), null);
  assert.equal(nav.querySelector('.rf-fav-name').textContent, evil.subject);

  const r2 = load(page({ count: 1, on: true }), ok(pinsData(false, [])));
  await tick();
  submit(r2.w, r2.d.querySelector('form.friendly-pin-toggle'));
  r2.release();
  await tick(); await tick();
  assert.equal(r2.d.getElementById('friendly-pinned').hidden, true);
});

test('without the theme sidebar the shell stays hidden after 0 -> 1', async () => {
  const { w, d, release } = load(page({ sidebar: false, count: 0 }), ok(pinsData(true, [FIVE])));
  await tick();
  submit(w, d.querySelector('form.friendly-pin-toggle'));
  release();
  await tick(); await tick();
  const nav = d.getElementById('friendly-pinned');
  assert.equal(nav.hidden, true);
  assert.equal(nav.getAttribute('data-count'), '1');
});

test('non-relative pin urls are skipped', async () => {
  const { w, d, release } = load(page(), ok(pinsData(true, [{ ...FIVE, url: 'javascript:alert(1)' }, { ...FIVE, id: 6, url: '//evil/x' }])));
  await tick();
  submit(w, d.querySelector('form.friendly-pin-toggle'));
  release();
  await tick(); await tick();
  assert.equal(d.querySelectorAll('#friendly-pinned a').length, 0);
});

test('delegated: a toggle added later (drawer) is handled', async () => {
  const { w, d, calls } = load(page(), ok(pinsData(true, [FIVE])));
  await tick();
  const host = d.createElement('div');
  host.className = 'rf-drawer-head-actions';
  host.innerHTML = toggle(9, false);
  d.body.appendChild(host);
  submit(w, host.querySelector('form'));
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/friendly\/pins\/9$/);
});

test('all toggles of the same issue follow the result', async () => {
  const { w, d, release } = load(page({ block: `<div class="rf-drawer-head-actions">${toggle(5, false)}</div>` }), ok(pinsData(true, [FIVE])));
  await tick();
  submit(w, d.querySelector('.rf-drawer-head-actions form'));
  release();
  await tick(); await tick();
  d.querySelectorAll('form.friendly-pin-toggle[data-issue-id="5"] button').forEach((b) =>
    assert.equal(b.getAttribute('aria-pressed'), 'true'));
});

for (const [name, resp] of [
  ['200 with a non-JSON body', { ok: true, status: 200, json: () => Promise.reject(new Error('html')) }],
  ['403 with a non-JSON body', { ok: false, status: 403, json: () => Promise.reject(new Error('html')) }],
]) {
  test(`${name} reverts with the generic message`, async () => {
    const { w, d, release } = load(page({ on: true }), resp);
    await tick();
    const form = d.querySelector('form.friendly-pin-toggle');
    submit(w, form);
    release();
    await tick(); await tick();
    assert.equal(form.querySelector('button').getAttribute('aria-pressed'), 'true');
    assert.ok(form.querySelector('input[name="_method"]'));
    assert.equal(d.querySelector('.friendly-pin-alert').textContent, 'Failed');
  });
}
