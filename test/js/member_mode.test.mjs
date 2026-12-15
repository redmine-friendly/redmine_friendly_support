import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_member_mode.js (jsdom + project overview
// fixture from the sibling theme repo, override with RF_THEME_DIR).
// Run: node --test test/js/member_mode.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const FIX = readFileSync(path.join(THEME, 'test/fixtures/project_overview.html'), 'utf8');
const THEME_JS = readFileSync(path.join(THEME, 'javascripts/theme.js'), 'utf8');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_member_mode.js'), 'utf8');

function template({ mode = 'all', toggle = '1' } = {}) {
  return `<template data-rf-member-groups data-mode="${mode}" data-toggle="${toggle}"
    data-url="/friendly/member_mode/preferences" data-label="Zobrazeni clenu"
    data-all="Vse" data-groups="Skupiny" data-error="Chyba ulozeni">
<p><span class="label">Spravce:</span> <a href="/users/1" class="user active">Martin Kral</a></p>
<p><span class="label">Vyvojar:</span> <span class="rf-mm-group"><button type="button" class="rf-mm-toggle" aria-expanded="false" aria-controls="rf-mm-9-2">Automatizace (2)</button><span class="rf-mm-members" id="rf-mm-9-2" hidden><a href="/users/7" class="user active">Lucie Bila</a>, <a href="/users/8" class="user active">Tomas Cerny</a></span></span>, <a href="/users/2" class="user active">Jan Mares</a></p>
</template>`;
}

function load({ theme = true, mode, toggle, fetchImpl, dropCard = false } = {}) {
  const html = FIX.replace('<head>', '<head><meta name="csrf-token" content="tok">')
    .replace('<div class="splitcontentright">', '<div class="splitcontentright">' + template({ mode, toggle }));
  const dom = new JSDOM(html, { url: 'http://localhost/projects/x', runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({ matches: true, addEventListener() {} });
  const calls = [];
  w.fetch = fetchImpl ? (url, opts) => { calls.push({ url, opts }); return fetchImpl(); }
    : (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: true, status: 200 }); };
  if (theme) w.eval(THEME_JS);
  if (dropCard) {
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    w.document.querySelector('.rf-ov-roles').remove();
  }
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document, calls };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const seg = (d, k) => [...d.querySelectorAll('.rf-mm-seg-btn')][k === 'all' ? 0 : 1];
const lineText = (d, sel) => [...d.querySelectorAll(sel)].map((p) => p.textContent.replace(/\s+/g, ' ').trim());

test('theme card: toggle in the card head, default all keeps the theme lines', () => {
  const { d, calls } = load();
  const head = d.querySelector('.rf-ov-card-head');
  assert.ok(head.querySelector('.rf-mm-seg[role="group"][aria-label="Zobrazeni clenu"]'));
  assert.ok(head.classList.contains('rf-mm-head'));
  assert.equal(seg(d, 'all').getAttribute('aria-pressed'), 'true');
  assert.equal(seg(d, 'groups').getAttribute('aria-pressed'), 'false');
  assert.equal(seg(d, 'all').textContent, 'Vse');
  assert.match(lineText(d, '.rf-ov-roles .rf-ov-role')[1], /Tomas Cerny/);
  assert.equal(d.querySelectorAll('.rf-ov-roles .rf-mm-toggle').length, 0);
  assert.equal(calls.length, 0);
});

test('switching to groups swaps lines, keeps +K collapse and saves with CSRF', async () => {
  const { d, calls } = load();
  const roles = d.querySelector('.rf-ov-roles');
  const more = d.querySelector('.rf-ov-av-more');
  assert.equal(roles.hidden, true);
  seg(d, 'groups').click();
  const lines = d.querySelectorAll('.rf-ov-roles > p');
  assert.equal(lines.length, 2);
  lines.forEach((p) => assert.equal(p.className, 'rf-ov-role'));
  assert.match(lines[1].textContent, /Automatizace \(2\)/);
  assert.equal(roles.hidden, true, 'collapse state untouched');
  assert.equal(more.getAttribute('aria-controls'), roles.id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/member_mode/preferences');
  assert.equal(calls[0].opts.method, 'PATCH');
  assert.equal(calls[0].opts.body, 'mode=groups');
  assert.equal(calls[0].opts.headers['X-CSRF-Token'], 'tok');
  await tick();
  seg(d, 'all').click();
  assert.match(lineText(d, '.rf-ov-roles > p')[1], /Tomas Cerny/);
  await tick();
  seg(d, 'groups').click();
  assert.equal(d.querySelectorAll('#rf-mm-9-2').length, 1, 'expander id stays unique');
});

test('buttons are disabled and busy while saving', async () => {
  let resolve;
  const { d, calls } = load({ fetchImpl: () => new Promise((r) => { resolve = r; }) });
  seg(d, 'groups').click();
  assert.equal(seg(d, 'all').disabled, true);
  assert.equal(seg(d, 'groups').disabled, true);
  assert.equal(d.querySelector('.rf-mm-seg').getAttribute('aria-busy'), 'true');
  seg(d, 'all').click();
  assert.equal(calls.length, 1, 'no second request while saving');
  resolve({ ok: true, status: 200 });
  await tick(); await tick();
  assert.equal(seg(d, 'all').disabled, false);
  assert.equal(d.querySelector('.rf-mm-seg').hasAttribute('aria-busy'), false);
});

test('failed save restores the previous mode and announces the error', async () => {
  const { d } = load({ fetchImpl: () => Promise.resolve({ ok: false, status: 500 }) });
  seg(d, 'groups').click();
  await tick(); await tick();
  assert.equal(seg(d, 'all').getAttribute('aria-pressed'), 'true');
  assert.match(lineText(d, '.rf-ov-roles > p')[1], /Tomas Cerny/);
  const status = d.querySelector('.rf-mm-status[role="status"]');
  assert.equal(status.textContent, 'Chyba ulozeni');
});

test('initial groups mode is applied without saving', () => {
  const { d, calls } = load({ mode: 'groups' });
  assert.equal(seg(d, 'groups').getAttribute('aria-pressed'), 'true');
  assert.equal(d.querySelectorAll('.rf-ov-roles .rf-mm-toggle').length, 1);
  assert.equal(calls.length, 0);
});

test('group button expands its members', () => {
  const { d } = load({ mode: 'groups' });
  const btn = d.querySelector('.rf-ov-roles .rf-mm-toggle');
  const members = d.getElementById(btn.getAttribute('aria-controls'));
  assert.equal(members.hidden, true);
  btn.click();
  assert.equal(members.hidden, false);
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  btn.click();
  assert.equal(members.hidden, true);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
});

test('toggle off: no switch, default mode still applied', () => {
  const { d } = load({ mode: 'groups', toggle: '0' });
  assert.equal(d.querySelector('.rf-mm-seg'), null);
  assert.equal(d.querySelectorAll('.rf-ov-roles .rf-mm-toggle').length, 1);
});

test('without the theme it works on the core members box', () => {
  const { d } = load({ theme: false });
  const box = d.querySelector('.members.box');
  assert.ok(box.querySelector('h3 .rf-mm-seg'));
  seg(d, 'groups').click();
  const lines = [...box.querySelectorAll(':scope > p')];
  assert.equal(lines.length, 2);
  assert.match(lines[1].textContent, /Automatizace \(2\)/);
  assert.equal(lines[1].className, '');
});

test('theme active but card not built: page is left untouched', () => {
  const { d } = load({ dropCard: true });
  assert.ok(d.documentElement.classList.contains('rf-overview'));
  assert.equal(d.querySelector('.rf-mm-seg'), null);
  assert.equal(d.querySelectorAll('.members.box .rf-mm-toggle').length, 0);
});
