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
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_drawer_checklist.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));
const ticks = async (n = 4) => { for (let i = 0; i < n; i++) await tick(); };

const section = (items, add = true) => `<div class="rf-drawer-section rf-drawer-checklist" data-toggle-url-template="/t/__ITEM__"${add ? ' data-add-url="/friendly/issue_drawer/7/checklist"' : ''}>
  ${items.map((s, i) => `<label class="rf-check-item" data-item-id="${i + 1}"><input type="checkbox" class="rf-check-toggle"><span class="rf-check-label">${s}</span></label>`).join('')}
  ${add ? '<textarea class="rf-check-add"></textarea><div class="rf-check-add-error" hidden></div>' : ''}
</div>`;

function page(handler) {
  const dom = new JSDOM(`<!doctype html><head><meta name="csrf-token" content="tok"></head><body><div id="rf-drawer">${section([])}</div></body>`,
    { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts }, calls.length)); };
  w.RedmineFriendlySupportConfig = { drawer: { i18n: { saveError: 'SAVE-ERR' } } };
  w.eval(JS);
  return { w, d: w.document, calls };
}
const html = (status, body) => ({ ok: status < 300, status, text: () => Promise.resolve(body) });
const key = (w, el, k, extra = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
const input = (d) => d.querySelector('.rf-check-add');

test('Enter posts the text with CSRF and swaps in the returned section', async () => {
  const { w, d, calls } = page(() => html(200, section(['a', 'b'])));
  input(d).value = 'a\nb';
  key(w, input(d), 'Enter');
  await ticks();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/issue_drawer/7/checklist');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].opts.headers['X-CSRF-Token'], 'tok');
  assert.equal(calls[0].opts.body, 'text=' + encodeURIComponent('a\nb'));
  assert.equal(d.querySelectorAll('.rf-check-item').length, 2);
  assert.equal(input(d).value, '');
  assert.equal(d.activeElement, input(d));
});

test('Shift+Enter and blank text do not submit', async () => {
  const { w, d, calls } = page(() => html(200, section(['x'])));
  input(d).value = 'line';
  key(w, input(d), 'Enter', { shiftKey: true });
  input(d).value = '   ';
  key(w, input(d), 'Enter');
  await ticks();
  assert.equal(calls.length, 0);
});

test('repeated Enter while pending sends only one request', async () => {
  let resolve;
  const { w, d, calls } = page(() => new Promise((r) => { resolve = r; }));
  input(d).value = 'once';
  key(w, input(d), 'Enter');
  key(w, input(d), 'Enter');
  assert.equal(calls.length, 1);
  assert.equal(input(d).getAttribute('aria-busy'), 'true');
  resolve(html(200, section(['once'])));
  await ticks();
  assert.equal(d.querySelectorAll('.rf-check-item').length, 1);
});

test('422 shows the server message and keeps the text', async () => {
  const { w, d } = page(() => html(422, 'Too many'));
  input(d).value = 'keep me';
  key(w, input(d), 'Enter');
  await ticks();
  const err = d.querySelector('.rf-check-add-error');
  assert.equal(err.hidden, false);
  assert.equal(err.textContent, 'Too many');
  assert.equal(input(d).value, 'keep me');
  assert.equal(input(d).readOnly, false);
});

test('other failures show the generic error', async () => {
  const { w, d } = page(() => html(500, '<html>boom</html>'));
  input(d).value = 'x';
  key(w, input(d), 'Enter');
  await ticks();
  assert.equal(d.querySelector('.rf-check-add-error').textContent, 'SAVE-ERR');
});

test('response lands in the current section when a toggle swapped it meanwhile', async () => {
  let resolve;
  const { w, d } = page(() => new Promise((r) => { resolve = r; }));
  input(d).value = 'late';
  key(w, input(d), 'Enter');
  d.querySelector('.rf-drawer-checklist').outerHTML = section(['old']);
  resolve(html(200, section(['old', 'late'])));
  await ticks();
  assert.deepEqual([...d.querySelectorAll('.rf-check-label')].map((e) => e.textContent), ['old', 'late']);
  assert.equal(d.querySelectorAll('.rf-drawer-checklist').length, 1);
});

const editSection = (items) => `<div class="rf-drawer-section rf-drawer-checklist rf-drawer-checklist--editable" data-toggle-url-template="/t/__ITEM__" data-add-url="/friendly/issue_drawer/7/checklist" data-item-url-template="/friendly/issue_drawer/7/checklist/__ITEM__" data-reorder-url="/friendly/issue_drawer/7/checklist/reorder">
  ${items.map((s, i) => `<div class="rf-check-item" draggable="true" data-item-id="${i + 1}"><span class="rf-check-handle"></span><input type="checkbox" class="rf-check-toggle"><span class="rf-check-label" tabindex="0">${s}</span><button type="button" class="rf-check-del">x</button></div>`).join('')}
  <textarea class="rf-check-add"></textarea><div class="rf-check-add-error" hidden></div>
</div>`;

function editPage(items, handler) {
  const p = page(handler);
  p.d.getElementById('rf-drawer').innerHTML = editSection(items);
  return p;
}
const labels = (d) => [...d.querySelectorAll('.rf-check-label')].map((e) => e.textContent);
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));

test('clicking a label renames the item with PATCH and keeps focus on it', async () => {
  const { w, d, calls } = editPage(['a', 'b'], () => html(200, editSection(['a', 'Bee'])));
  click(w, d.querySelectorAll('.rf-check-label')[1]);
  const edit = d.querySelector('.rf-check-edit');
  assert.equal(edit.value, 'b');
  edit.value = ' Bee ';
  key(w, edit, 'Enter');
  await ticks();
  assert.equal(calls[0].url, '/friendly/issue_drawer/7/checklist/2');
  assert.equal(calls[0].opts.method, 'PATCH');
  assert.equal(calls[0].opts.body, 'subject=Bee');
  assert.deepEqual(labels(d), ['a', 'Bee']);
  assert.equal(d.activeElement, d.querySelector('[data-item-id="2"] .rf-check-label'));
});

test('Escape cancels the rename and does not reach the drawer', async () => {
  const { w, d, calls } = editPage(['a'], () => html(200, editSection(['a'])));
  let reached = false;
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') reached = true; });
  click(w, d.querySelector('.rf-check-label'));
  const edit = d.querySelector('.rf-check-edit');
  edit.value = 'zzz';
  key(w, edit, 'Escape');
  await ticks();
  assert.equal(reached, false);
  assert.equal(calls.length, 0);
  assert.deepEqual(labels(d), ['a']);
});

test('delete button sends DELETE for that item', async () => {
  const { w, d, calls } = editPage(['a', 'b'], () => html(200, editSection(['a'])));
  click(w, d.querySelectorAll('.rf-check-del')[1]);
  await ticks();
  assert.equal(calls[0].opts.method, 'DELETE');
  assert.equal(calls[0].url, '/friendly/issue_drawer/7/checklist/2');
  assert.deepEqual(labels(d), ['a']);
});

test('Alt+ArrowUp posts the full new order', async () => {
  const { w, d, calls } = editPage(['a', 'b', 'c'], () => html(200, editSection(['a', 'c', 'b'])));
  key(w, d.querySelectorAll('.rf-check-label')[2], 'ArrowUp', { altKey: true });
  await ticks();
  assert.equal(calls[0].url, '/friendly/issue_drawer/7/checklist/reorder');
  assert.equal(calls[0].opts.body, 'ids[]=1&ids[]=3&ids[]=2');
});

test('dropping an item above another reorders', async () => {
  const { w, d, calls } = editPage(['a', 'b', 'c'], () => html(200, editSection(['c', 'a', 'b'])));
  const items = d.querySelectorAll('.rf-check-item');
  items[0].getBoundingClientRect = () => ({ top: 0, height: 20 });
  items[2].dispatchEvent(new w.Event('dragstart', { bubbles: true }));
  const over = new w.Event('dragover', { bubbles: true, cancelable: true });
  items[0].dispatchEvent(over);
  assert.equal(over.defaultPrevented, true);
  const drop = new w.MouseEvent('drop', { bubbles: true, cancelable: true, clientY: 2 });
  items[0].dispatchEvent(drop);
  await ticks();
  assert.equal(calls[0].opts.body, 'ids[]=3&ids[]=1&ids[]=2');
});

test('read-only sections ignore label clicks', async () => {
  const { w, d, calls } = page(() => html(200, ''));
  d.getElementById('rf-drawer').innerHTML = section(['a']);
  click(w, d.querySelector('.rf-check-label'));
  assert.equal(d.querySelector('.rf-check-edit'), null);
  assert.equal(calls.length, 0);
});

test('422 on rename shows the server message', async () => {
  const { w, d } = editPage(['a'], () => html(422, 'Too long'));
  click(w, d.querySelector('.rf-check-label'));
  const edit = d.querySelector('.rf-check-edit');
  edit.value = 'x';
  key(w, edit, 'Enter');
  await ticks();
  const err = d.querySelector('.rf-check-add-error');
  assert.equal(err.hidden, false);
  assert.equal(err.textContent, 'Too long');
  assert.equal(d.activeElement, edit, 'input stays for a retry');
  key(w, edit, 'Escape');
  assert.deepEqual(labels(d), ['a']);
});
