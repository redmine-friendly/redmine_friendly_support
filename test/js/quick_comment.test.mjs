import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_quick_comment.js (jsdom, inline RM 6.1.5 markup).
// Run: node --test test/js/quick_comment.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM, VirtualConsole } = require('jsdom');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_quick_comment.js'), 'utf8');

const BOX =
  '<div id="rfs-quick-comment" class="rfs-qc" data-order="ORDER" data-error="Chyba" data-discard="Zahodit?">' +
  '<button type="button" class="rfs-qc-trigger" aria-controls="rfs-qc-form" aria-expanded="false">Napsat</button>' +
  '<form id="rfs-qc-form" action="/issues/1" method="post">' +
  '<input type="hidden" name="_method" value="patch"><input type="hidden" name="authenticity_token" value="t">' +
  '<div class="rfs-qc-editor"><label class="rfs-qc-label" for="rfs_qc_notes">Komentar</label>' +
  '<textarea id="rfs_qc_notes" name="issue[notes]" class="wiki-edit"></textarea>' +
  '<div class="rfs-qc-actions"><button type="button" class="rfs-qc-cancel">Zrusit</button>' +
  '<button type="submit" class="rfs-qc-submit">Odeslat</button></div></div></form></div>';

const JOURNALS =
  '<div class="tabs"><ul><li><a id="tab-history" href="#">H</a></li><li><a id="tab-notes" class="selected" href="#">N</a></li>' +
  '<li><a id="tab-properties" href="#">P</a></li></ul></div>' +
  '<div id="tab-content-history" class="tab-content"><div id="change-1" class="journal has-notes"><p>one</p></div></div>';

function page({ order = 'desc', history = 'journals', head = false } = {}) {
  let hist = '';
  if (history === 'journals') hist = '<div id="history" class="journals">' + (head ? '<div class="rfs-il-hist-head">K</div>' : '') + JOURNALS + '</div>';
  if (history === 'empty') hist = '<div id="history" class="journals"><p class="nodata">nic</p></div>';
  return '<!doctype html><html><body><div id="content"><div class="issue details"><div class="subject">S</div>' +
    BOX.replace('ORDER', order) + '</div>' + hist + '</div></body></html>';
}

function load(opts = {}, before) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(String(e.message || e)));
  const dom = new JSDOM(page(opts), { url: 'http://localhost/issues/1', runScripts: 'outside-only', virtualConsole });
  const w = dom.window;
  w.fetch = () => new Promise(() => {});
  w.alert = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  if (before) before(w);
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const d = w.document;
  const box = d.getElementById('rfs-quick-comment');
  return {
    w, d, box, errors,
    hist: d.getElementById('history'),
    form: d.getElementById('rfs-qc-form'),
    textarea: d.getElementById('rfs_qc_notes'),
    trigger: box.querySelector('.rfs-qc-trigger'),
    submit: box.querySelector('.rfs-qc-submit'),
    cancel: box.querySelector('.rfs-qc-cancel')
  };
}
const key = (w, el, k, mods = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, mods)));
const type = (w, ta, v) => { ta.value = v; ta.dispatchEvent(new w.Event('input', { bubbles: true })); };
const submits = (form) => { const c = { n: 0 }; form.addEventListener('rfs-qc:submit', () => c.n++); return c; };
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const collapsed = (box) => box.classList.contains('rfs-qc-collapsed');

test('places box first in history for desc', () => {
  const { hist, box } = load({ order: 'desc' });
  assert.equal(hist.firstElementChild, box);
});

test('places box after .rfs-il-hist-head for desc', () => {
  const { hist, box } = load({ order: 'desc', head: true });
  assert.equal(hist.querySelector('.rfs-il-hist-head').nextElementSibling, box);
});

test('places box last in history for asc', () => {
  const { hist, box } = load({ order: 'asc' });
  assert.equal(hist.lastElementChild, box);
});

test('places box in empty history (p.nodata)', () => {
  const { hist, box } = load({ order: 'desc', history: 'empty' });
  assert.equal(hist.firstElementChild, box);
  assert.ok(hist.querySelector('p.nodata'));
});

test('keeps box in place without #history', () => {
  const { d, box } = load({ history: 'none' });
  assert.equal(box.parentNode, d.querySelector('div.issue.details'));
  assert.ok(collapsed(box));
});

test('starts collapsed with submit disabled', () => {
  const { box, submit } = load();
  assert.ok(collapsed(box));
  assert.equal(submit.disabled, true);
});

test('trigger click expands and focuses textarea', () => {
  const { d, box, trigger, textarea } = load();
  trigger.click();
  assert.ok(!collapsed(box));
  assert.equal(d.activeElement, textarea);
});

test('trigger aria-expanded follows state', () => {
  const { trigger, cancel } = load();
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  trigger.click();
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  cancel.click();
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
});

test('cancel on empty collapses without confirm', () => {
  const { w, box, trigger, cancel } = load();
  let asked = 0;
  w.confirm = () => { asked++; return true; };
  trigger.click();
  cancel.click();
  assert.ok(collapsed(box));
  assert.equal(asked, 0);
});

test('Escape in textarea on empty collapses', () => {
  const { w, box, trigger, textarea } = load();
  trigger.click();
  key(w, textarea, 'Escape');
  assert.ok(collapsed(box));
});

test('cancel with content asks and keeps on refuse', () => {
  const { w, box, trigger, cancel, textarea, submit } = load();
  const msgs = [];
  trigger.click();
  type(w, textarea, 'hello');
  w.confirm = (m) => { msgs.push(m); return false; };
  cancel.click();
  assert.ok(!collapsed(box));
  assert.equal(textarea.value, 'hello');
  w.confirm = (m) => { msgs.push(m); return true; };
  cancel.click();
  assert.equal(textarea.value, '');
  assert.ok(collapsed(box));
  assert.equal(submit.disabled, true);
  assert.deepEqual(msgs, ['Zahodit?', 'Zahodit?']);
});

test('screenshot-only content enables submit', () => {
  const { w, trigger, textarea, submit } = load();
  trigger.click();
  type(w, textarea, '<p><img src="x"></p>');
  assert.equal(submit.disabled, false);
  type(w, textarea, '<p>&nbsp; </p>');
  assert.equal(submit.disabled, true);
});

test('textarea Ctrl+Enter and Cmd+Enter request submit only with content', () => {
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    const { w, form, trigger, textarea } = load();
    const c = submits(form);
    trigger.click();
    key(w, textarea, 'Enter', mod);
    assert.equal(c.n, 0);
    type(w, textarea, 'x');
    key(w, textarea, 'Enter');
    assert.equal(c.n, 0);
    key(w, textarea, 'Enter', mod);
    assert.equal(c.n, 1);
  }
});

test('native form submit is prevented and routed through requestSubmit', () => {
  const { w, form, trigger, textarea } = load();
  const c = submits(form);
  trigger.click();
  type(w, textarea, 'x');
  const ev = new w.Event('submit', { cancelable: true });
  form.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(c.n, 1);
});

function fakeQuill(w) {
  const root = w.document.createElement('div');
  root.innerHTML = '<p><br></p>';
  const q = { root, handlers: [], focused: 0, cleared: 0,
    on(ev, fn) { this.handlers.push([ev, fn]); },
    setText(t) { this.cleared++; root.innerHTML = '<p><br></p>'; },
    focus() { this.focused++; } };
  return q;
}

test('Quill: Ctrl+Enter on quill root and Esc are bound once', async () => {
  const t = load();
  t.w.fetch = () => Promise.reject(new Error('x'));
  const { w, form, trigger, textarea, box, cancel } = t;
  const q = fakeQuill(w);
  textarea.quillEditor = q;
  textarea.parentNode.appendChild(q.root);
  const c = submits(form);
  trigger.click();
  assert.equal(q.focused, 1);
  key(w, q.root, 'Escape');
  assert.ok(collapsed(box));
  trigger.click();
  assert.equal(q.handlers.filter((h) => h[0] === 'text-change').length, 1);
  q.root.innerHTML = '<p>hi</p>';
  q.handlers[0][1]();
  assert.equal(t.submit.disabled, false);
  key(w, q.root, 'Enter', { ctrlKey: true });
  assert.equal(c.n, 1);
  await flush();
  w.confirm = () => true;
  cancel.click();
  assert.equal(q.cleared, 1);
  assert.ok(collapsed(box));
});

test('Quill mounted later is bound on focusin inside the box', () => {
  const { w, form, textarea } = load();
  const q = fakeQuill(w);
  textarea.quillEditor = q;
  textarea.parentNode.appendChild(q.root);
  const c = submits(form);
  q.root.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  q.root.innerHTML = '<p>hi</p>';
  key(w, q.root, 'Enter', { metaKey: true });
  assert.equal(c.n, 1);
});

function fakeCk(w) {
  const ev = {};
  const ed = { name: 'rfs_qc_notes', data: '', focused: 0, ev,
    on(n, fn) { (ev[n] = ev[n] || []).push(fn); },
    fire(n, data) { let r; (ev[n] || []).forEach((fn) => { const o = { data, cancel() { this.c = true; } }; fn(o); if (o.c) r = false; }); return r; },
    focus() { this.focused++; },
    updated: 0,
    updateElement() { this.updated++; },
    getData() { return this.data; },
    setData(v) { this.data = v; } };
  w.CKEDITOR = { instances: { rfs_qc_notes: ed }, on() {}, CTRL: 1114112 };
  return ed;
}

test('CKEditor path: focus, change, Ctrl+Enter key, Esc, setData', async () => {
  let ed;
  const { w, form, trigger, box, submit, cancel } = load({}, (w) => { ed = fakeCk(w); w.fetch = () => Promise.reject(new Error('x')); });
  const c = submits(form);
  trigger.click();
  assert.equal(ed.focused, 1);
  ed.data = '<p>hi</p>';
  ed.fire('change');
  assert.equal(submit.disabled, false);
  ed.fire('key', { keyCode: 1114112 + 13 });
  assert.equal(c.n, 1);
  await flush();
  w.confirm = () => true;
  ed.fire('key', { keyCode: 27 });
  assert.equal(ed.data, '');
  assert.ok(collapsed(box));
  assert.equal(cancel.disabled, false);
});

test('CKEditor instance created later binds on instanceReady', () => {
  let ready;
  const { w, form, trigger } = load({}, (w) => {
    w.CKEDITOR = { instances: {}, on(n, fn) { if (n === 'instanceReady') ready = fn; }, CTRL: 1114112 };
  });
  const ed = fakeCk(w);
  w.CKEDITOR.on = () => {};
  ready({ editor: { name: 'other', on() { throw new Error('bound other'); } } });
  ready({ editor: ed });
  const c = submits(form);
  trigger.click();
  ed.data = 'x';
  ed.fire('key', { keyCode: 1114112 + 13 });
  assert.equal(c.n, 1);
});

test('dynamic edit duplicate is removed', async () => {
  const { w, d, box } = load();
  const card = d.querySelector('div.issue.details');
  card.innerHTML = '<div class="subject">S2</div>' + BOX.replace('ORDER', 'desc');
  await new Promise((r) => setTimeout(r));
  const all = d.querySelectorAll('.rfs-qc');
  assert.equal(all.length, 1);
  assert.equal(all[0], box);
  assert.equal(box.parentNode.id, 'history');
  assert.ok(card.querySelector('.subject'));
});

test('init runs once even if DOMContentLoaded fires twice', () => {
  const { w, d, form, trigger, textarea } = load();
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  const c = submits(form);
  trigger.click();
  type(w, textarea, 'x');
  key(w, textarea, 'Enter', { ctrlKey: true });
  assert.equal(c.n, 1);
});

function fakeCk5(w, textarea) {
  const editable = w.document.createElement('div');
  editable.setAttribute('contenteditable', 'true');
  textarea.parentNode.appendChild(editable);
  const ed = { data: '', handlers: [], _redmineInitialData: 'init',
    getData() { return this.data; },
    model: { document: { on(n, fn) { ed.handlers.push([n, fn]); } } } };
  const api = { focused: [], setCalls: [],
    editorFor(id) { return id === 'rfs_qc_notes' ? ed : undefined; },
    focus(id) { this.focused.push(id); return true; },
    setData(id, v) { this.setCalls.push([id, v]); ed.data = v; return Promise.resolve(); } };
  w.RedmineCKEditor = api;
  return { ed, api, editable };
}

test('CKEditor 5: expand focuses via RedmineCKEditor.focus and binds change:data once', () => {
  const { w, trigger, textarea, submit, cancel } = load();
  const { ed, api } = fakeCk5(w, textarea);
  trigger.click();
  assert.deepEqual(api.focused, ['rfs_qc_notes']);
  w.confirm = () => true;
  cancel.click();
  trigger.click();
  assert.equal(ed.handlers.filter((h) => h[0] === 'change:data').length, 1);
  ed.data = '<p>hi</p>';
  ed.handlers[0][1]();
  assert.equal(submit.disabled, false);
});

test('CKEditor 5: cancel with content clears via setData and resets initial data', () => {
  const { w, box, trigger, textarea, cancel, submit } = load();
  const { ed, api } = fakeCk5(w, textarea);
  trigger.click();
  ed.data = '<p>hi</p>';
  let msg = null;
  w.confirm = (m) => { msg = m; return true; };
  cancel.click();
  assert.equal(msg, 'Zahodit?');
  assert.deepEqual(api.setCalls, [['rfs_qc_notes', '']]);
  assert.equal(ed._redmineInitialData, '');
  assert.ok(collapsed(box));
  assert.equal(submit.disabled, true);
});

test('CKEditor 5: Ctrl+Enter from contenteditable child submits once and is prevented', () => {
  const { w, form, trigger, textarea } = load();
  const { ed, editable } = fakeCk5(w, textarea);
  const c = submits(form);
  let inner = 0;
  editable.addEventListener('keydown', () => inner++);
  trigger.click();
  ed.data = '<p>x</p>';
  const ev = new w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true });
  editable.dispatchEvent(ev);
  assert.equal(c.n, 1);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(inner, 0);
});

test('Escape already handled inside the editor (defaultPrevented) does nothing', () => {
  const { w, box, trigger, textarea } = load();
  const { editable } = fakeCk5(w, textarea);
  let asked = 0;
  w.confirm = () => { asked++; return true; };
  editable.addEventListener('keydown', (e) => e.preventDefault());
  trigger.click();
  key(w, editable, 'Escape');
  assert.ok(!collapsed(box));
  assert.equal(asked, 0);
  key(w, textarea, 'Escape');
  assert.ok(collapsed(box));
});

test('CKEditor 5 instance created after init is bound on focusin', () => {
  const { w, form, textarea, submit } = load();
  const { ed, editable } = fakeCk5(w, textarea);
  const c = submits(form);
  editable.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  assert.equal(ed.handlers.length, 1);
  ed.data = 'y';
  ed.handlers[0][1]();
  assert.equal(submit.disabled, false);
  key(w, editable, 'Enter', { metaKey: true });
  assert.equal(c.n, 1);
});

const journal = (id, notes = true) => '<div id="change-' + id + '" class="journal' + (notes ? ' has-notes' : '') + '"><p>j' + id + '</p></div>';
const respPage = (ids) => '<!doctype html><html><body><div id="content"><div id="history" class="journals"><div class="tabs"></div>' +
  '<div id="tab-content-history" class="tab-content">' + ids.map((i) => journal(i)).join('') + '</div></div></div></body></html>';

function server(w, replies) {
  const calls = [];
  w.fetch = (url, init) => {
    calls.push({ url, init });
    const r = replies.length > 1 ? replies.shift() : replies[0];
    return Promise.resolve({ ok: r.ok !== false, status: r.status || 200, text: () => Promise.resolve(r.html) });
  };
  return calls;
}
function compose(t, v = 'hello') {
  t.trigger.click();
  type(t.w, t.textarea, v);
}
const ids = (d) => [...d.querySelectorAll('#tab-content-history div[id^="change-"]')].map((n) => n.id);
const sendNow = (t) => t.form.dispatchEvent(new t.w.Event('submit', { cancelable: true }));

test('desc inserts new journals before the first existing, in order', async () => {
  const t = load({ order: 'desc' });
  server(t.w, [{ html: respPage([3, 2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.deepEqual(ids(t.d), ['change-3', 'change-2', 'change-1']);
  assert.equal(t.hist.firstElementChild, t.box);
  assert.deepEqual(t.errors, []);
});

test('asc appends new journals', async () => {
  const t = load({ order: 'asc' });
  server(t.w, [{ html: respPage([1, 2, 3]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.deepEqual(ids(t.d), ['change-1', 'change-2', 'change-3']);
  assert.equal(t.hist.lastElementChild, t.box);
  assert.deepEqual(t.errors, []);
});

test('no duplicates when response repeats existing journals', async () => {
  const t = load({ order: 'desc' });
  server(t.w, [{ html: respPage([2, 1]) }, { html: respPage([4, 3, 2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  compose(t, 'again');
  sendNow(t);
  await flush();
  assert.deepEqual(ids(t.d), ['change-4', 'change-3', 'change-2', 'change-1']);
  assert.equal(t.d.querySelectorAll('[id="change-2"]').length, 1);
});

test('first comment reloads the page', async () => {
  const t = load({ order: 'desc', history: 'empty' });
  server(t.w, [{ html: respPage([1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.ok(t.errors.some((e) => /navigation/i.test(e)), 'reload not attempted: ' + t.errors.join('|'));
  assert.equal(t.d.querySelectorAll('div[id^="change-"]').length, 0);
});

test('switches to notes when history content is hidden', async () => {
  const t = load();
  const tc = t.d.getElementById('tab-content-history');
  tc.style.display = 'none';
  t.d.getElementById('tab-notes').classList.remove('selected');
  let clicked = 0;
  t.d.getElementById('tab-notes').addEventListener('click', (e) => { e.preventDefault(); clicked++; });
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.equal(clicked, 1);
});

test('switches from properties tab to notes', async () => {
  const t = load();
  t.d.getElementById('tab-notes').classList.remove('selected');
  t.d.getElementById('tab-properties').classList.add('selected');
  let clicked = 0;
  t.d.getElementById('tab-notes').addEventListener('click', (e) => { e.preventDefault(); clicked++; });
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.equal(clicked, 1);
});

test('success clears, unchecks private, collapses, re-enables', async () => {
  const t = load();
  t.form.insertAdjacentHTML('beforeend', '<input type="checkbox" id="rfs_qc_private" name="issue[private_notes]" value="1" checked>');
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  assert.equal(t.submit.disabled, true);
  assert.equal(t.cancel.disabled, true);
  await flush();
  assert.equal(t.textarea.value, '');
  assert.equal(t.d.getElementById('rfs_qc_private').checked, false);
  assert.ok(collapsed(t.box));
  assert.equal(t.submit.disabled, true);
  assert.equal(t.cancel.disabled, false);
});

test('new journal is highlighted for 2 s and scrolled into view', async (tt) => {
  const t = load();
  const seen = [];
  t.w.HTMLElement.prototype.scrollIntoView = function (o) { seen.push([this.id, o && o.block]); };
  server(t.w, [{ html: respPage([3, 2, 1]) }]);
  tt.mock.timers.enable({ apis: ['setTimeout'] });
  compose(t);
  sendNow(t);
  await flush();
  const n2 = t.d.getElementById('change-2');
  const n3 = t.d.getElementById('change-3');
  assert.ok(n3.classList.contains('rfs-qc-new') && n2.classList.contains('rfs-qc-new'));
  assert.ok(!t.d.getElementById('change-1').classList.contains('rfs-qc-new'));
  assert.deepEqual(seen, [['change-3', 'nearest']]);
  tt.mock.timers.tick(1999);
  assert.ok(n3.classList.contains('rfs-qc-new'));
  tt.mock.timers.tick(1);
  assert.ok(!n3.classList.contains('rfs-qc-new') && !n2.classList.contains('rfs-qc-new'));
});

test('two consecutive successful submits both send', async () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }, { html: respPage([3, 2, 1]) }]);
  compose(t, 'a');
  sendNow(t);
  await flush();
  compose(t, 'b');
  sendNow(t);
  await flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(ids(t.d), ['change-3', 'change-2', 'change-1']);
});

test('quill pending upload blocks submit', async () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  const c = submits(t.form);
  compose(t);
  t.form.__quillPendingUploads = 1;
  sendNow(t);
  await flush();
  assert.equal(calls.length, 0);
  assert.equal(c.n, 0);
  t.form.__quillPendingUploads = 0;
  sendNow(t);
  assert.equal(calls.length, 1);
});

test('validation error shows errorExplanation text and keeps draft', async () => {
  const t = load();
  const msgs = [];
  t.w.alert = (m) => msgs.push(m);
  server(t.w, [{ html: '<html><body><div id="errorExplanation"><ul><li>Field X cannot be blank</li></ul></div>' + respPage([1]) + '</body></html>' }]);
  compose(t, 'keep me');
  sendNow(t);
  await flush();
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /Field X cannot be blank/);
  assert.equal(t.textarea.value, 'keep me');
  assert.equal(t.submit.disabled, false);
  assert.equal(t.cancel.disabled, false);
  assert.ok(!collapsed(t.box));
  assert.deepEqual(ids(t.d), ['change-1']);
});

test('422 and login page keep draft', async () => {
  for (const reply of [{ ok: false, status: 422, html: 'bad' }, { html: '<html><body><form id="login-form"></form></body></html>' }]) {
    const t = load();
    const msgs = [];
    t.w.alert = (m) => msgs.push(m);
    server(t.w, [reply]);
    compose(t, 'keep me');
    sendNow(t);
    await flush();
    assert.deepEqual(msgs, ['Chyba']);
    assert.equal(t.textarea.value, 'keep me');
    assert.equal(t.submit.disabled, false);
    assert.equal(t.cancel.disabled, false);
  }
});

test('network failure keeps draft', async () => {
  const t = load();
  const msgs = [];
  t.w.alert = (m) => msgs.push(m);
  t.w.fetch = () => Promise.reject(new Error('offline'));
  compose(t, 'keep me');
  sendNow(t);
  await flush();
  assert.deepEqual(msgs, ['Chyba']);
  assert.equal(t.textarea.value, 'keep me');
  assert.equal(t.submit.disabled, false);
});

test('double submit sends one request', async () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  sendNow(t);
  key(t.w, t.textarea, 'Enter', { ctrlKey: true });
  await flush();
  assert.equal(calls.length, 1);
});

test('screenshot-only comment is sent', async () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t, '<p><img src="/a.png"></p>');
  sendNow(t);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.body.get('issue[notes]'), '<p><img src="/a.png"></p>');
});

test('Ctrl+Enter submits from textarea', async () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  key(t.w, t.textarea, 'Enter', { ctrlKey: true });
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(ids(t.d), ['change-2', 'change-1']);
});

test('request carries _method=patch and authenticity_token', () => {
  const t = load();
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t, 'x');
  sendNow(t);
  const { url, init } = calls[0];
  assert.equal(String(url), 'http://localhost/issues/1');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(init.headers.Accept, 'text/html');
  assert.ok(init.body instanceof t.w.FormData);
  assert.equal(init.body.get('_method'), 'patch');
  assert.equal(init.body.get('authenticity_token'), 't');
  assert.equal(init.body.get('issue[notes]'), 'x');
});

test('CKEditor 4 updateElement is called before sending', () => {
  let ed;
  const t = load({}, (w) => { ed = fakeCk(w); });
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  t.trigger.click();
  ed.data = '<p>hi</p>';
  ed.fire('key', { keyCode: 1114112 + 13 });
  assert.equal(ed.updated, 1);
  assert.equal(calls.length, 1);
});

test('first note on an issue with only property changes (no notes tab) reloads', async () => {
  const t = load();
  const n = t.d.getElementById('tab-notes');
  n.parentNode.parentNode.removeChild(n.parentNode);
  t.d.getElementById('tab-history').classList.add('selected');
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.ok(t.errors.some((e) => /navigation/i.test(e)), 'reload not attempted: ' + t.errors.join('|'));
  assert.deepEqual(ids(t.d), ['change-1']);
});

test('CKEditor 5: failed submit marks the kept draft dirty again', async () => {
  const t = load();
  const { ed } = fakeCk5(t.w, t.textarea);
  server(t.w, [{ ok: false, status: 422, html: 'bad' }]);
  t.trigger.click();
  ed.data = '<p>draft</p>';
  ed.handlers[0][1]();
  ed._redmineInitialData = '<p>draft</p>';
  sendNow(t);
  await flush();
  assert.equal(ed.data, '<p>draft</p>');
  assert.equal(ed._redmineInitialData, '');
  assert.equal(t.submit.disabled, false);
});

test('CKEditor 5: first-comment reload clears the editor first (no leave-page prompt)', async () => {
  const t = load({ history: 'empty' });
  const { ed, api } = fakeCk5(t.w, t.textarea);
  server(t.w, [{ html: respPage([1]) }]);
  t.trigger.click();
  ed.data = '<p>first</p>';
  ed.handlers[0][1]();
  key(t.w, t.textarea, 'Enter', { ctrlKey: true });
  await flush();
  assert.ok(t.errors.some((e) => /navigation/i.test(e)), 'reload not attempted: ' + t.errors.join('|'));
  assert.deepEqual(api.setCalls, [['rfs_qc_notes', '']]);
  assert.equal(ed._redmineInitialData, '');
});

test('exception during insertion re-enables the box', async () => {
  const t = load();
  t.w.document.importNode = () => { throw new Error('boom'); };
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t, 'x');
  sendNow(t);
  assert.equal(t.submit.disabled, true);
  await flush();
  assert.equal(t.submit.disabled, false);
  assert.equal(t.cancel.disabled, false);
  assert.equal(t.textarea.value, 'x');
});

test('success moves focus back to the trigger without scrolling', async () => {
  const t = load();
  const opts = [];
  const orig = t.trigger.focus.bind(t.trigger);
  t.trigger.focus = (o) => { opts.push(o); orig(o); };
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  assert.equal(t.d.activeElement, t.textarea);
  sendNow(t);
  await flush();
  assert.equal(t.d.activeElement, t.trigger);
  assert.equal(JSON.stringify(opts), '[{"preventScroll":true}]');
});

test('reload path resets busy and collapses (box usable if the user stays)', async () => {
  const t = load({ history: 'empty' });
  server(t.w, [{ html: respPage([1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.ok(t.errors.some((e) => /navigation/i.test(e)), 'reload not attempted: ' + t.errors.join('|'));
  assert.ok(collapsed(t.box));
  assert.equal(t.cancel.disabled, false);
  assert.equal(t.submit.disabled, true);
  t.trigger.click();
  type(t.w, t.textarea, 'again');
  assert.equal(t.submit.disabled, false);
});

test('native submit does not reach document-level submit handlers', () => {
  const t = load();
  let reached = 0;
  t.d.addEventListener('submit', () => reached++);
  compose(t);
  const ev = new t.w.Event('submit', { bubbles: true, cancelable: true });
  t.form.dispatchEvent(ev);
  assert.equal(reached, 0);
  assert.equal(ev.defaultPrevented, true);
});

test('native submit still reaches listeners on the form itself (CKEditor 5 onSubmit)', () => {
  const t = load();
  let onForm = 0;
  t.form.addEventListener('submit', () => onForm++);
  compose(t);
  t.form.dispatchEvent(new t.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(onForm, 1);
});

test('CKEditor 4: success resets the dirty state after clearing', async () => {
  let ed;
  const t = load({}, (w) => { ed = fakeCk(w); });
  ed.resets = 0;
  ed.resetDirty = function () { this.resets++; assert.equal(this.data, ''); };
  ed.setData = function (v, o) { this.data = v; if (o && o.callback) o.callback(); };
  server(t.w, [{ html: respPage([2, 1]) }]);
  t.trigger.click();
  ed.data = '<p>hi</p>';
  ed.fire('key', { keyCode: 1114112 + 13 });
  await flush();
  assert.equal(ed.resets, 1);
  assert.equal(ed.data, '');
});

test('plain textarea: success clears jQuery changed flag', async () => {
  const t = load();
  const removed = [];
  t.w.jQuery = (el) => ({ removeData(k) { removed.push([el, k]); } });
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.deepEqual(removed, [[t.textarea, 'changed']]);
});

test('CKEditor 5: pending actions (image upload) block submit', async () => {
  const t = load();
  const { ed } = fakeCk5(t.w, t.textarea);
  const pa = { hasAny: true };
  ed.plugins = { has: (n) => n === 'PendingActions', get: (n) => (n === 'PendingActions' ? pa : null) };
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  const c = submits(t.form);
  t.trigger.click();
  ed.data = '<p>x</p>';
  sendNow(t);
  key(t.w, t.textarea, 'Enter', { ctrlKey: true });
  await flush();
  assert.equal(calls.length, 0);
  assert.equal(c.n, 0);
  pa.hasAny = false;
  sendNow(t);
  assert.equal(calls.length, 1);
});

test('CKEditor 5: change:data refresh uses model.hasContent, not getData', () => {
  const t = load();
  const { ed } = fakeCk5(t.w, t.textarea);
  const root = {};
  let content = false, gets = 0, hc = [];
  ed.getData = function () { gets++; return this.data; };
  ed.model.document.getRoot = () => root;
  ed.model.hasContent = (r, o) => { hc.push([r, o]); return content; };
  t.trigger.click();
  gets = 0;
  content = true;
  ed.handlers[0][1]();
  assert.equal(t.submit.disabled, false);
  content = false;
  ed.handlers[0][1]();
  assert.equal(t.submit.disabled, true);
  assert.equal(gets, 0);
  assert.equal(hc[hc.length - 1][0], root);
  assert.equal(JSON.stringify(hc[hc.length - 1][1]), '{"ignoreWhitespaces":true}');
});

test('CKEditor 5: submit guard still serializes (isEmpty) even if hasContent says content', async () => {
  const t = load();
  const { ed } = fakeCk5(t.w, t.textarea);
  ed.model.document.getRoot = () => ({});
  ed.model.hasContent = () => true;
  const calls = server(t.w, [{ html: respPage([2, 1]) }]);
  t.trigger.click();
  ed.data = '<p>&nbsp;</p>';
  sendNow(t);
  assert.equal(calls.length, 0);
});

test('success and discard remove uploaded attachment tokens from the form', async () => {
  const t = load();
  const token = '<span hidden data-ckeditor-attachment-id="9"><input type="hidden" name="attachments[ckeditor_9][token]" value="9.x"></span>';
  t.form.insertAdjacentHTML('beforeend', token);
  server(t.w, [{ html: respPage([2, 1]) }]);
  compose(t);
  sendNow(t);
  await flush();
  assert.equal(t.form.querySelector('[data-ckeditor-attachment-id]'), null);
  t.form.insertAdjacentHTML('beforeend', token);
  t.trigger.click();
  t.w.confirm = () => true;
  t.cancel.click();
  assert.equal(t.form.querySelector('[data-ckeditor-attachment-id]'), null);
});
