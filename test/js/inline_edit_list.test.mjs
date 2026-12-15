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
const FIX = readFileSync(path.join(THEME, 'test/fixtures/issues_index.html'), 'utf8');
const CORE = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit.js'), 'utf8');
const LIST = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit_list.js'), 'utf8');
const CFG = {
  url: '/friendly/issues/__ID__/inline/__FIELD__',
  i18n: { readonly: 'RO', conflict: 'CONFLICT', overwrite: 'OVERWRITE', expired: 'EXPIRED', error: 'ERR',
          retry: 'RETRY', openIssue: 'OPEN', groups: 'GROUPS', close: 'X', discard: 'DISCARD', discardAny: 'DISCARD ANY' }
};
const tick = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function res(status, body, { text } = {}) {
  return { ok: status >= 200 && status < 300, status, redirected: false,
           text: () => Promise.resolve(text !== undefined ? text : JSON.stringify(body)) };
}

function load(handler) {
  const dom = new JSDOM(FIX.replace('<head>', '<head><meta name="csrf-token" content="tok">'),
                        { url: 'http://localhost/issues', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => {
    const call = { url, opts };
    calls.push(call);
    return Promise.resolve(handler(call, calls.length));
  };
  w.RedmineFriendlyInlineEdit = CFG;
  w.eval(CORE);
  w.eval(LIST);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const updates = [];
  w.document.addEventListener('rf:issue-row-updated', (e) => updates.push(e.detail));
  return { w, d: w.document, calls, updates };
}

const td = (d, id, cls) => d.querySelector(`tr#issue-${id} td.${cls}`);
function dbl(w, el) { el.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true })); }
function key(w, el, k) { el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); }

const subjectEditor = { field: 'subject', editable: true, value: 'Old', lock_version: 4, required: true, html: '<a href="/issues/579">Old</a>' };
const statusEditor = { field: 'status_id', editable: true, value: 1, lock_version: 4, required: true, html: 'New',
                       options: [{ value: 1, label: 'New' }, { value: 2, label: 'In progress' }] };

test('marks the issue table', () => {
  const { d } = load(() => res(200, subjectEditor));
  assert.equal(d.querySelector('table.issues').getAttribute('data-rf-inline'), '1');
});

test('double-click opens a text editor with the server value', async () => {
  const { w, d, calls } = load(() => res(200, subjectEditor));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  assert.equal(calls[0].url, '/friendly/issues/579/inline/subject?context=list');
  assert.equal(calls[0].opts.method, 'GET');
  const input = td(d, 579, 'subject').querySelector('input.rf-ie-input');
  assert.ok(input);
  assert.equal(input.value, 'Old');
  assert.equal(input.maxLength, 255);
  assert.ok(input.required);
  assert.equal(d.querySelector('.rf-ie-toast'), null);
});

test('Enter saves, PATCH carries value and GET lock_version, cell and row classes are swapped', async () => {
  const { w, d, calls, updates } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor)
    : res(200, { value: 'New', html: '<a href="/issues/579">New</a>', row_classes: 'issue tracker-1 status-2 priority-2 priority-default', lock_version: 5 }));
  const tr = d.querySelector('tr#issue-579');
  tr.classList.add('context-menu-selection');
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'New';
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(calls[1].opts.headers['X-CSRF-Token'], 'tok');
  assert.equal(decodeURIComponent(calls[1].opts.body), 'issue[subject]=New&issue[lock_version]=4');
  assert.equal(td(d, 579, 'subject').textContent, 'New');
  assert.ok(tr.classList.contains('status-2') && !tr.classList.contains('status-1'));
  assert.ok(tr.classList.contains('hascontextmenu') && tr.classList.contains('context-menu-selection') && tr.classList.contains('odd'));
  assert.deepEqual({ ...updates.at(-1) }, { field: 'subject', issueId: '579' });
});

test('unchanged value sends nothing and restores the cell with an update event', async () => {
  const { w, d, calls, updates } = load(() => res(200, subjectEditor));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  key(w, td(d, 579, 'subject').querySelector('input'), 'Enter');
  await tick();
  assert.equal(calls.length, 1);
  assert.equal(td(d, 579, 'subject').innerHTML, subjectEditor.html);
  assert.equal(updates.length, 1);
});

test('Esc cancels and fires the update event', async () => {
  const { w, d, calls, updates } = load(() => res(200, subjectEditor));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'Changed';
  key(w, input, 'Escape');
  await tick();
  assert.equal(calls.length, 1);
  assert.ok(!td(d, 579, 'subject').querySelector('input'));
  assert.equal(updates.length, 1);
});

test('blur on subject saves', async () => {
  const { w, d, calls } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor)
    : res(200, { value: 'B', html: 'B', row_classes: 'issue', lock_version: 5 }));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'B';
  input.dispatchEvent(new w.FocusEvent('blur'));
  await tick(); await tick();
  assert.equal(calls[1].opts.method, 'PATCH');
});

test('select change saves immediately; editor locked during save', async () => {
  let release;
  const { w, d, calls } = load((c) => c.opts.method === 'GET' ? res(200, statusEditor)
    : new Promise((r) => { release = () => r(res(200, { value: 2, html: 'In progress', row_classes: 'issue status-2', lock_version: 5 })); }));
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  const sel = td(d, 579, 'status').querySelector('select');
  assert.deepEqual([...sel.options].map((o) => o.value), ['1', '2']);
  sel.value = '2';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  await tick();
  assert.ok(sel.disabled);
  assert.equal(calls.filter((c) => c.opts.method === 'PATCH').length, 1);
  release();
  await tick(); await tick();
  assert.equal(td(d, 579, 'status').textContent, 'In progress');
});

test('GET for another cell waits for a running PATCH on the same row', async () => {
  let release;
  const order = [];
  const { w, d, calls } = load((c) => {
    order.push(`${c.opts.method} ${c.url}`);
    if (c.opts.method === 'PATCH') return new Promise((r) => { release = () => r(res(200, { value: 'N', html: 'N', row_classes: 'issue', lock_version: 5 })); });
    return res(200, c.url.includes('/subject') ? subjectEditor : { ...statusEditor, lock_version: 5 });
  });
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'N';
  key(w, input, 'Enter');
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  assert.equal(order.length, 2, 'status GET not sent while PATCH runs');
  release();
  await tick(); await tick(); await tick(); await tick();
  assert.equal(order[2], 'GET /friendly/issues/579/inline/status_id?context=list');
  assert.equal(calls.length, 3);
});

test('not editable shows the reason and leaves the cell', async () => {
  const { w, d } = load(() => res(200, { field: 'due_date', editable: false, reason: 'Nope', html: 'x', lock_version: 1 }));
  const before = td(d, 579, 'due_date').innerHTML;
  dbl(w, td(d, 579, 'due_date'));
  await tick(); await tick();
  assert.equal(td(d, 579, 'due_date').innerHTML, before);
  assert.match(d.querySelector('.rf-ie-toast').textContent, /Nope/);
});

test('409 shows fresh cell and offers overwrite with the new lock_version', async () => {
  let n = 0;
  const { w, d, calls } = load((c) => {
    if (c.opts.method === 'GET') return res(200, subjectEditor);
    n++;
    return n === 1 ? res(409, { code: 'conflict', errors: ['c'], value: 'Theirs', html: 'Theirs', lock_version: 9 })
      : res(200, { value: 'Mine', html: 'Mine', row_classes: 'issue', lock_version: 10 });
  });
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'Mine';
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(td(d, 579, 'subject').textContent, 'Theirs');
  const toast = d.querySelector('.rf-ie-toast');
  assert.match(toast.textContent, /CONFLICT/);
  toast.querySelector('button.rf-ie-act').click();
  await tick(); await tick(); await tick();
  assert.equal(decodeURIComponent(calls.at(-1).opts.body), 'issue[subject]=Mine&issue[lock_version]=9');
  assert.equal(td(d, 579, 'subject').textContent, 'Mine');
});

test('422 validation restores and shows messages; status offers Open issue', async () => {
  const { w, d } = load((c) => c.opts.method === 'GET' ? res(200, statusEditor)
    : res(422, { code: 'validation', errors: ['Due date cannot be blank'], open_issue: true }));
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  const sel = td(d, 579, 'status').querySelector('select');
  sel.value = '2';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  await tick(); await tick(); await tick();
  assert.equal(td(d, 579, 'status').innerHTML, statusEditor.html);
  const toast = d.querySelector('.rf-ie-toast');
  assert.match(toast.textContent, /Due date cannot be blank/);
  assert.match(toast.querySelector('button.rf-ie-act').textContent, /OPEN/);
});

test('empty 403 / 422 from core means expired session', async () => {
  for (const status of [403, 422, 401]) {
    const { w, d } = load(() => res(status, null, { text: '' }));
    dbl(w, td(d, 579, 'subject'));
    await tick(); await tick();
    assert.match(d.querySelector('.rf-ie-toast').textContent, /EXPIRED/, `status ${status}`);
  }
});

test('structured 403 shows the server message, not expired', async () => {
  const { w, d } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor) : res(403, { code: 'forbidden', errors: ['No way'] }));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'Z';
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.match(d.querySelector('.rf-ie-toast').textContent, /No way/);
});

test('network failure restores and offers retry', async () => {
  const { w, d } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor) : Promise.reject(new Error('net')));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'Q';
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(td(d, 579, 'subject').innerHTML, subjectEditor.html);
  assert.match(d.querySelector('.rf-ie-toast button.rf-ie-act').textContent, /RETRY/);
});

test('clicks inside the editor do not reach the document (row selection)', async () => {
  const { w, d } = load(() => res(200, subjectEditor));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  let reached = 0;
  d.addEventListener('click', () => reached++);
  d.addEventListener('mousedown', () => reached++);
  const input = td(d, 579, 'subject').querySelector('input');
  input.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true }));
  input.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.equal(reached, 0);
});

test('assignee options: blank, me, users, groups in optgroup', async () => {
  const { w, d } = load(() => res(200, { field: 'assigned_to_id', editable: true, value: null, lock_version: 1, required: false, html: '',
    options: [{ value: null, label: '' }, { value: 2, label: '<< me >>' }, { value: 3, label: 'Dave' }, { value: 10, label: 'IS', group: true }] }));
  dbl(w, td(d, 579, 'assigned_to'));
  await tick(); await tick();
  const sel = td(d, 579, 'assigned_to').querySelector('select');
  assert.deepEqual([...sel.options].map((o) => o.value), ['', '2', '3', '10']);
  assert.equal(sel.querySelector('optgroup').label, 'GROUPS');
  assert.equal(sel.value, '');
});

test('assignee link: click navigates after delay, double-click does not, ctrl-click immediately', async () => {
  const { w, d } = load(() => res(200, { field: 'assigned_to_id', editable: false, reason: 'r', html: '', lock_version: 1 }));
  const a = td(d, 579, 'assigned_to').querySelector('a');
  const seen = [];
  a.addEventListener('click', (e) => { seen.push(e.detail); });
  const late = [];
  d.querySelector('table.issues').addEventListener('click', (e) => late.push(e.defaultPrevented));
  d.addEventListener('click', (e) => e.preventDefault());
  a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  assert.equal(late[0], true, 'first click deferred');
  await wait(300);
  assert.deepEqual(seen, [1, 0], 'synthetic click after the delay');
  seen.length = 0;
  a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
  await wait(300);
  assert.deepEqual(seen, [1, 2], 'no navigation on double-click');
  seen.length = 0; late.length = 0;
  a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ctrlKey: true }));
  assert.equal(late[0], false, 'ctrl-click not deferred');
  await wait(300);
  assert.deepEqual(seen, [1]);
});

test('toast has status role', async () => {
  const { w, d } = load(() => res(200, { field: 'due_date', editable: false, reason: 'Nope', html: 'x', lock_version: 1 }));
  dbl(w, td(d, 579, 'due_date'));
  await tick(); await tick();
  assert.equal(d.querySelector('.rf-ie-toast').getAttribute('role'), 'status');
});

const dateEditor = { field: 'due_date', editable: true, value: '2026-01-01', lock_version: 2, required: false, html: '2026-01-01' };
const dateLoad = () => load((c) => c.opts.method === 'GET' ? res(200, dateEditor)
  : res(200, { value: '2026-02-02', html: '2026-02-02', row_classes: 'issue', lock_version: 3 }));
const patches = (calls) => calls.filter((c) => c.opts.method === 'PATCH').length;

test('date: change event does not save, Enter does', async () => {
  const { w, d, calls } = dateLoad();
  dbl(w, td(d, 579, 'due_date'));
  await tick(); await tick();
  const input = td(d, 579, 'due_date').querySelector('input');
  assert.equal(input.type, 'date');
  input.value = '2026-02-02';
  input.dispatchEvent(new w.Event('change', { bubbles: true }));
  await tick();
  assert.equal(patches(calls), 0);
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(patches(calls), 1);
  assert.equal(td(d, 579, 'due_date').textContent, '2026-02-02');
});

test('date: blur with a changed value saves, unchanged restores without request', async () => {
  let r = dateLoad();
  dbl(r.w, td(r.d, 579, 'due_date'));
  await tick(); await tick();
  let input = td(r.d, 579, 'due_date').querySelector('input');
  input.value = '2026-02-02';
  input.dispatchEvent(new r.w.FocusEvent('blur'));
  await tick(); await tick();
  assert.equal(patches(r.calls), 1);
  r = dateLoad();
  dbl(r.w, td(r.d, 579, 'due_date'));
  await tick(); await tick();
  input = td(r.d, 579, 'due_date').querySelector('input');
  input.dispatchEvent(new r.w.FocusEvent('blur'));
  await tick();
  assert.equal(patches(r.calls), 0);
  assert.equal(td(r.d, 579, 'due_date').innerHTML, dateEditor.html);
});

test('restore clears rf-has-av and data-rf-st', async () => {
  const { w, d } = load(() => res(200, subjectEditor));
  const cell = td(d, 579, 'subject');
  cell.classList.add('rf-has-av');
  cell.setAttribute('data-rf-st', 'x');
  dbl(w, cell);
  await tick(); await tick();
  assert.ok(!cell.hasAttribute('data-rf-st') && !cell.classList.contains('rf-has-av'));
  key(w, cell.querySelector('input'), 'Escape');
  await tick();
  assert.ok(!cell.hasAttribute('data-rf-st') && !cell.classList.contains('rf-has-av'));
});

test('opening a second editor commits an open subject editor', async () => {
  const { w, d, calls } = load((c) => c.opts.method === 'GET' ? res(200, c.url.includes('/subject') ? subjectEditor : statusEditor)
    : res(200, { value: 'N', html: 'N', row_classes: 'issue', lock_version: 5 }));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  td(d, 579, 'subject').querySelector('input').value = 'N';
  dbl(w, td(d, 575, 'status'));
  await tick(); await tick(); await tick();
  assert.equal(patches(calls), 1);
});

test('Enter then blur sends exactly one PATCH', async () => {
  const { w, d, calls } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor)
    : res(200, { value: 'N', html: 'N', row_classes: 'issue', lock_version: 5 }));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'N';
  key(w, input, 'Enter');
  input.dispatchEvent(new w.FocusEvent('blur'));
  await tick(); await tick(); await tick();
  assert.equal(patches(calls), 1);
});

test('409 and 422 paths fire the row-updated event', async () => {
  let r = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor) : res(409, { code: 'conflict', errors: ['c'], value: 'T', html: 'T', lock_version: 9 }));
  dbl(r.w, td(r.d, 579, 'subject'));
  await tick(); await tick();
  let input = td(r.d, 579, 'subject').querySelector('input');
  input.value = 'M';
  key(r.w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(r.updates.length, 1);
  r = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor) : res(422, { code: 'validation', errors: ['bad'] }));
  dbl(r.w, td(r.d, 579, 'subject'));
  await tick(); await tick();
  input = td(r.d, 579, 'subject').querySelector('input');
  input.value = 'M';
  key(r.w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.equal(r.updates.length, 1);
});

test('date: partially typed (badInput) cancels without a request', async () => {
  const { w, d, calls } = dateLoad();
  dbl(w, td(d, 579, 'due_date'));
  await tick(); await tick();
  const input = td(d, 579, 'due_date').querySelector('input');
  Object.defineProperty(input, 'validity', { value: { badInput: true } });
  input.value = '';
  key(w, input, 'Enter');
  await tick(); await tick();
  assert.equal(patches(calls), 0);
  assert.equal(td(d, 579, 'due_date').innerHTML, dateEditor.html);
});

test('date: year outside 1900..9999 cancels with a toast and no request', async () => {
  const { w, d, calls } = dateLoad();
  dbl(w, td(d, 579, 'due_date'));
  await tick(); await tick();
  const input = td(d, 579, 'due_date').querySelector('input');
  input.value = '0002-10-20';
  key(w, input, 'Enter');
  await tick(); await tick();
  assert.equal(patches(calls), 0);
  assert.equal(td(d, 579, 'due_date').innerHTML, dateEditor.html);
  assert.match(d.querySelector('.rf-ie-toast').textContent, /ERR/);
});

test('read-only and failed GET keep data-rf-st', async () => {
  let r = load(() => res(200, { field: 'due_date', editable: false, reason: 'Nope', html: 'x', lock_version: 1 }));
  let cell = td(r.d, 579, 'due_date');
  cell.setAttribute('data-rf-st', 'x');
  dbl(r.w, cell);
  await tick(); await tick();
  assert.equal(cell.getAttribute('data-rf-st'), 'x');
  r = load(() => res(500, null, { text: '' }));
  cell = td(r.d, 579, 'subject');
  cell.setAttribute('data-rf-st', 'x');
  dbl(r.w, cell);
  await tick(); await tick();
  assert.equal(cell.getAttribute('data-rf-st'), 'x');
});

test('409 applies row_classes from the conflict body', async () => {
  const { w, d } = load((c) => c.opts.method === 'GET' ? res(200, subjectEditor)
    : res(409, { code: 'conflict', errors: ['c'], value: 'T', html: 'T', lock_version: 9, row_classes: 'issue status-5' }));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  input.value = 'Mine';
  key(w, input, 'Enter');
  await tick(); await tick(); await tick();
  assert.ok(d.querySelector('tr#issue-579').classList.contains('status-5'));
});

test('editor has an aria-label from the column header; contextmenu does not bubble', async () => {
  const { w, d } = load(() => res(200, subjectEditor));
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  const input = td(d, 579, 'subject').querySelector('input');
  assert.equal(input.getAttribute('aria-label'), 'Predmet');
  let reached = 0;
  d.addEventListener('contextmenu', () => reached++);
  input.dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true }));
  assert.equal(reached, 0);
});

function fakeSelect2(w) {
  const log = [];
  const handlers = {};
  const jq = () => {
    const api = {
      select2(arg) { log.push(arg === undefined || typeof arg === 'object' ? 'init' : arg); return api; },
      on(ev, fn) { handlers[ev] = fn; return api; }
    };
    return api;
  };
  jq.fn = { select2() {} };
  w.jQuery = jq;
  return { log, handlers };
}

test('editor floats over the cell and keeps the original content for layout', async () => {
  const { w, d } = load(() => res(200, statusEditor));
  const cell = td(d, 579, 'status');
  const before = cell.textContent;
  dbl(w, cell);
  await tick(); await tick();
  const box = cell.querySelector('.rf-ie-box');
  assert.ok(box && box.querySelector('select.rf-ie-input'));
  assert.ok(cell.textContent.includes(before.trim()), 'original content stays (hidden) to keep the column width');
});

test('select2 is used when present: select2:select saves, no native change listener', async () => {
  const { w, d, calls } = load((c) => c.opts.method === 'GET' ? res(200, statusEditor)
    : res(200, { value: 2, html: 'In progress', row_classes: 'issue status-2', lock_version: 5 }));
  const s2 = fakeSelect2(w);
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  assert.deepEqual(s2.log, ['init', 'open']);
  const sel = td(d, 579, 'status').querySelector('select');
  sel.value = '2';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  await tick();
  assert.equal(calls.filter((c) => c.opts.method === 'PATCH').length, 0, 'native change ignored');
  s2.handlers['select2:select']();
  await tick(); await tick(); await tick();
  assert.equal(decodeURIComponent(calls.at(-1).opts.body), 'issue[status_id]=2&issue[lock_version]=4');
  assert.ok(s2.log.includes('close'));
  assert.equal(td(d, 579, 'status').textContent, 'In progress');
});

test('select2 closed without a choice cancels', async () => {
  const { w, d, calls, updates } = load(() => res(200, statusEditor));
  const s2 = fakeSelect2(w);
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  s2.handlers['select2:close']();
  await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.ok(!td(d, 579, 'status').querySelector('select'));
  assert.equal(updates.length, 1);
});

test('select editor width follows the longest label, 8em..24em', async () => {
  const { w, d } = load((c) => c.url.includes('/status_id') ? res(200, statusEditor)
    : res(200, { field: 'assigned_to_id', editable: true, value: null, lock_version: 1, required: false, html: '',
      options: [{ value: null, label: '(unassigned)' }, { value: 3, label: 'A very very long assignee name that goes on and on' }] }));
  dbl(w, td(d, 579, 'status'));
  await tick(); await tick();
  assert.equal(td(d, 579, 'status').querySelector('.rf-ie-box').style.minWidth, '10em', 'In progress = 11 chars -> 10em');
  key(w, td(d, 579, 'status').querySelector('select'), 'Escape');
  dbl(w, td(d, 579, 'assigned_to'));
  await tick(); await tick();
  assert.equal(td(d, 579, 'assigned_to').querySelector('.rf-ie-box').style.minWidth, '24em');
});

test('select2 rendered value has no title tooltip', async () => {
  const { w, d } = load(() => res(200, statusEditor));
  const s2 = fakeSelect2(w);
  const cell = td(d, 579, 'status');
  const origInit = w.jQuery;
  w.jQuery = (el) => {
    const api = origInit(el);
    const sel = api.select2;
    api.select2 = (arg) => {
      if (arg === undefined || typeof arg === 'object') {
        const r = d.createElement('span');
        r.className = 'select2-selection__rendered';
        r.title = 'New';
        el.parentNode.appendChild(r);
      }
      return sel.call(api, arg);
    };
    return api;
  };
  w.jQuery.fn = origInit.fn;
  dbl(w, cell);
  await tick(); await tick();
  assert.ok(s2.log.includes('open'));
  assert.equal(cell.querySelector('.select2-selection__rendered').hasAttribute('title'), false);
});

test('description update fills the block row cell when present, no-op otherwise', async () => {
  const { w, d } = load(() => res(200, subjectEditor));
  const tr = d.querySelector('tr#issue-579');
  const block = d.createElement('tr');
  block.innerHTML = '<td colspan="5" class="description"><p>old</p></td>';
  tr.after(block);
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '579', field: 'description', html: '<p>new</p>', lock_version: 9 } }));
  assert.equal(block.querySelector('td.description').innerHTML, '<p>new</p>');
  const other = d.querySelector('tr#issue-575');
  const snap = () => [other.outerHTML, other.nextElementSibling ? other.nextElementSibling.outerHTML : null];
  const before = snap();
  const errors = [];
  w.addEventListener('error', (e) => errors.push(e.error || e.message));
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '575', field: 'description', html: '<p>x</p>', lock_version: 9 } }));
  assert.deepEqual(snap(), before);
  assert.deepEqual(errors, []);
});

test('an update for an issue not in the list is ignored', () => {
  const { w, d } = load(() => res(200, subjectEditor));
  const before = d.querySelector('table.issues').innerHTML;
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '99999', field: 'subject', html: 'X', row_classes: 'issue', lock_version: 1 } }));
  assert.equal(d.querySelector('table.issues').innerHTML, before);
});

test('double-click asks to discard a dirty editor first; refusing keeps it', async () => {
  const { w, d, calls } = load(() => res(200, subjectEditor));
  let dirty = true, asked = 0, answer = false;
  w.RfInlineEdit.isDirty = () => dirty;
  w.confirm = (m) => { asked++; assert.equal(m, 'DISCARD ANY'); return answer; };
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  assert.equal(asked, 1);
  assert.equal(calls.length, 0);
  answer = true;
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  assert.equal(asked, 2);
  assert.equal(calls.length, 1);
  dirty = false;
  key(w, td(d, 579, 'subject').querySelector('input'), 'Escape');
  dbl(w, td(d, 579, 'subject'));
  await tick(); await tick();
  assert.equal(asked, 2, 'clean -> no confirm');
});

function withCf(h) {
  const tr = h.d.querySelector('tr#issue-579');
  const cell = h.d.createElement('td');
  cell.className = 'cf_7 string';
  cell.textContent = 'old';
  tr.appendChild(cell);
  const block = h.d.createElement('tr');
  block.innerHTML = '<td colspan="9" class="cf_8 text">block</td>';
  tr.parentNode.insertBefore(block, tr.nextSibling);
  const th = h.d.createElement('th');
  th.className = 'cf_7';
  th.textContent = 'Zakaznik';
  h.d.querySelector('table.issues thead tr').appendChild(th);
  return { cell, block };
}

test('double-click on priority begins priority_id with context=list', async () => {
  const { w, d, calls } = load(() => res(200, { field: 'priority_id', editable: true, value: 2, lock_version: 4, options: [{ value: 2, label: 'Normal' }] }));
  dbl(w, td(d, 579, 'priority'));
  await tick(); await tick();
  assert.equal(calls[0].url, '/friendly/issues/579/inline/priority_id?context=list');
});

test('new columns map to their fields', async () => {
  for (const [cls, field] of [['done_ratio', 'done_ratio'], ['start_date', 'start_date'], ['fixed_version', 'fixed_version_id'], ['category', 'category_id']]) {
    const h = load(() => res(200, { field, editable: true, value: null, lock_version: 4, options: [] }));
    const cell = h.d.createElement('td');
    cell.className = cls;
    h.d.querySelector('tr#issue-579').appendChild(cell);
    dbl(h.w, cell);
    await tick(); await tick();
    assert.equal(h.calls[0].url, '/friendly/issues/579/inline/' + field + '?context=list');
  }
});

test('double-click on a custom field cell begins cf_N', async () => {
  const h = load(() => res(200, { field: 'cf_7', editable: true, value: 'old', lock_version: 4, input_kind: 'text' }));
  const { cell } = withCf(h);
  dbl(h.w, cell);
  await tick(); await tick();
  assert.equal(h.calls[0].url, '/friendly/issues/579/inline/cf_7?context=list');
});

test('rf:issue-updated for cf_7 fills the custom field cell', () => {
  const h = load(() => res(200, subjectEditor));
  const { cell } = withCf(h);
  h.d.dispatchEvent(new h.w.CustomEvent('rf:issue-updated', { detail: { issueId: '579', field: 'cf_7', html: 'NEW', row_classes: 'issue', lock_version: 5 } }));
  assert.equal(cell.textContent, 'NEW');
  assert.equal(h.updates.at(-1).field, 'cf_7');
});

test('a full-width custom field block row is not editable', async () => {
  const h = load(() => res(200, subjectEditor));
  const { block } = withCf(h);
  dbl(h.w, block.querySelector('td'));
  await tick(); await tick();
  assert.equal(h.calls.length, 0);
});
