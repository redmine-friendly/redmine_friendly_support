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
const CORE = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit.js'), 'utf8');
const CFG = { url: '/friendly/issues/__ID__/inline/__FIELD__', i18n: { readonly: 'RO', conflict: 'C', overwrite: 'O', expired: 'E', error: 'ERR', retry: 'R', openIssue: 'OP', groups: 'G', close: 'X', save: 'SV', cancel: 'CN', discard: 'D' } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const res = (status, body) => ({ ok: status < 300, status, redirected: false, text: () => Promise.resolve(JSON.stringify(body)) });

function page(handler) {
  const dom = new JSDOM('<!doctype html><head><meta name="csrf-token" content="tok"></head><body><div id="a">A</div><div id="b">B</div></body>', { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts }, calls.length)); };
  w.RedmineFriendlySupportConfig = {};
  w.RedmineFriendlyInlineEdit = CFG;
  w.eval(CORE);
  const events = [];
  w.document.addEventListener('rf:issue-updated', (e) => events.push({ ...e.detail }));
  return { w, d: w.document, calls, events };
}
const subj = { field: 'subject', editable: true, value: 'S', lock_version: 3, required: true, html: 'S' };

test('two quick begin() calls create only one editor (generation token)', async () => {
  const pending = [];
  const { w, d } = page(() => new Promise((r) => { pending.push(r); }));
  let restoredA = 0;
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('a'), layout: 'flow', restore() { restoredA++; } });
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('b'), layout: 'flow', restore() {} });
  pending[0](res(200, subj));
  await tick(); await tick(); await tick();
  pending[1](res(200, subj));
  await tick(); await tick(); await tick();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 1);
  assert.ok(d.querySelector('#b .rf-ie-box'));
  assert.equal(d.querySelector('#a .rf-ie-box'), null);
  assert.equal(restoredA, 0, 'stale GET must not open (and later restore) an editor on #a');
});

test('cancelOpen() before the GET resolves opens no editor', async () => {
  let release;
  const { w, d } = page(() => new Promise((r) => { release = r; }));
  const host = d.getElementById('a');
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host, layout: 'flow', restore() {} });
  w.RfInlineEdit.cancelOpen();
  release(res(200, subj));
  await tick(); await tick(); await tick();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  assert.equal(host.hasAttribute('aria-busy'), false);
});

test('a stale GET does not clear aria-busy of a newer begin on the same host', async () => {
  const pending = [];
  const { w, d } = page(() => new Promise((r) => { pending.push(r); }));
  const host = d.getElementById('a');
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host, layout: 'flow', restore() {} });
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host, layout: 'flow', restore() {} });
  pending[0](res(200, subj));
  await tick(); await tick(); await tick();
  assert.equal(host.getAttribute('aria-busy'), 'true');
  pending[1](res(200, subj));
  await tick(); await tick(); await tick();
  assert.equal(host.hasAttribute('aria-busy'), false);
  assert.equal(d.querySelectorAll('#a .rf-ie-box').length, 1);
});

test('detached host gets no editor', async () => {
  const { w, d } = page(() => res(200, subj));
  const host = d.getElementById('a');
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host, layout: 'flow', restore() {} });
  host.remove();
  await tick(); await tick();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('success dispatches rf:issue-updated with drawer data and records lastLock', async () => {
  const { w, d, events } = page((c) => c.opts.method === 'GET' ? res(200, subj)
    : res(200, { value: 'N', html: 'N', drawer_html: '<h2 data-rf-slot="subject">N</h2>', drawer_fields: { subject: 'x' }, row_classes: 'issue', lock_version: 4 }));
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('a'), layout: 'flow', restore() {} });
  await tick(); await tick();
  const input = d.querySelector('.rf-ie-box input');
  input.value = 'N';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await tick(); await tick(); await tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].drawer_html, '<h2 data-rf-slot="subject">N</h2>');
  assert.equal(events[0].conflict, false);
  assert.equal(w.RfInlineEdit.lastLock['1'], 4);
});

test('Escape inside the box does not reach document', async () => {
  const { w, d } = page(() => res(200, subj));
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('a'), layout: 'flow', restore() {} });
  await tick(); await tick();
  let reached = 0;
  d.addEventListener('keydown', () => reached++);
  d.querySelector('.rf-ie-box input').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(reached, 0);
});

test('drawer and list edits of the same issue are serialized (per-issue queue)', async () => {
  let release;
  const order = [];
  const { w, d } = page((c) => {
    order.push(c.opts.method + ' ' + c.url);
    if (c.opts.method === 'PATCH') return new Promise((r) => { release = () => r(res(200, { value: 'N', html: 'N', lock_version: 4 })); });
    return res(200, { ...subj, lock_version: order.length > 2 ? 4 : 3 });
  });
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('a'), layout: 'flow', restore() {} });
  await tick(); await tick();
  const input = d.querySelector('.rf-ie-box input');
  input.value = 'N';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  w.RfInlineEdit.begin({ issueId: '1', field: 'subject', host: d.getElementById('b'), layout: 'flow', restore() {} });
  await tick(); await tick();
  assert.equal(order.length, 2);
  release();
  await tick(); await tick(); await tick(); await tick();
  assert.equal(order.length, 3);
});

const flush = async () => { for (let i = 0; i < 5; i++) await tick(); };
const MULTI = '<select name="issue[custom_field_values][5][]" multiple><option value="a" selected>a</option><option value="b">b</option></select><input type="hidden" name="issue[custom_field_values][5][]" value="">';
const CK = '<textarea id="rf_ie_description" name="issue[description]">x</textarea><script>window.CKEDITOR={instances:{rf_ie_description:{element:{$:document.getElementById("rf_ie_description")},updateElement(){window.upd=(window.upd||0)+1},destroy(){window.destroyed=(window.destroyed||0)+1}}}}</script>';
const cf = (html, kind) => ({ field: 'cf_5', editable: true, input_html: html, input_kind: kind || 'block', lock_version: 3, html: 'V' });
function start(w, d, field, extra) {
  w.RfInlineEdit.begin({ issueId: '1', field, host: d.getElementById('a'), layout: 'flow', restore() {}, ...extra });
}

test('context is sent on GET and PATCH', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, subj) : res(200, { value: 'N', html: 'N', lock_version: 4 }));
  start(w, d, 'subject', { context: 'detail' });
  await flush();
  assert.equal(calls[0].url, '/friendly/issues/1/inline/subject?context=detail');
  const input = d.querySelector('.rf-ie-box input');
  input.value = 'N';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await flush();
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.ok(calls[1].url.endsWith('?context=detail'));
});

test('server html editor posts pairs', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(MULTI)) : res(200, { value: 'a, b', html: 'a, b', lock_version: 4 }));
  start(w, d, 'cf_5', { context: 'detail' });
  await flush();
  d.querySelector('.rf-ie-box option[value="b"]').selected = true;
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 2);
  const body = calls[1].opts.body;
  assert.ok(body.includes('issue%5Bcustom_field_values%5D%5B5%5D%5B%5D=a'));
  assert.ok(body.includes('issue%5Bcustom_field_values%5D%5B5%5D%5B%5D=b'));
  assert.ok(body.includes('issue%5Block_version%5D=3'));
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('deselect all sends only the blank hidden value', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(MULTI)) : res(200, { value: '', html: '', lock_version: 4 }));
  start(w, d, 'cf_5');
  await flush();
  d.querySelector('.rf-ie-box option[value="a"]').selected = false;
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls[1].opts.body, 'issue%5Bcustom_field_values%5D%5B5%5D%5B%5D=&issue%5Block_version%5D=3');
});

test('unchanged save closes without PATCH', async () => {
  const { w, d, calls } = page(() => res(200, cf(CK, 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.ok(d.querySelector('.rf-ie-box textarea'));
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 1);
  assert.ok(w.upd >= 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('inline script in input_html runs once', async () => {
  const html = '<input name="issue[custom_field_values][5]" value="x"><script>window.ran=(window.ran||0)+1</script><script>window.order=(window.ran===1)</script>';
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(html, 'inline')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  start(w, d, 'cf_5');
  await flush();
  assert.equal(w.ran, 1);
  assert.equal(w.order, true);
  const input = d.querySelector('.rf-ie-box input');
  input.value = 'y';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await flush();
  assert.equal(calls[1].opts.body, 'issue%5Bcustom_field_values%5D%5B5%5D=y&issue%5Block_version%5D=3');
  assert.equal(w.ran, 1);
});

test('error keeps the html editor open with its content', async () => {
  const html = '<textarea name="issue[custom_field_values][5]">old</textarea>';
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(html)) : Promise.reject(new Error('net')));
  start(w, d, 'cf_5');
  await flush();
  d.querySelector('.rf-ie-box textarea').value = 'new';
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 2);
  assert.ok(d.querySelector('#a .rf-ie-box'));
  assert.equal(d.querySelector('.rf-ie-box textarea').value, 'new');
  assert.equal(w.RfInlineEdit.isDirty(), true);
});

test('close destroys CKEditor instances in the box', async () => {
  const { w, d } = page(() => res(200, cf(CK, 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  d.querySelector('.rf-ie-box .rf-ie-cancel').click();
  await flush();
  assert.equal(w.destroyed, 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('overlay non-inline html editor is a popover', async () => {
  const { w, d } = page(() => res(200, cf(MULTI)));
  start(w, d, 'cf_5', { layout: 'overlay', context: 'list' });
  await flush();
  assert.ok(d.querySelector('.rf-ie-box').classList.contains('rf-ie-pop'));
});

const FAKE = (status) => '<textarea id="rf_ie_description" name="issue[description]">x</textarea><script>(function(){var ta=document.getElementById("rf_ie_description");var h={};var i={status:"' + status + '",data:"x",element:{$:ta},updateElement(){ta.value=this.data},destroy(){window.destroyed=(window.destroyed||0)+1},focus(){window.ckFocus=(window.ckFocus||0)+1},on(n,f){h[n]=f},once(n,f){h[n]=f}};window.ckFire=function(){i.data="<p>x</p>\\n";i.status="ready";h.instanceReady&&h.instanceReady({})};window.ckKey=function(c){var n=0;h.key({data:{keyCode:c},cancel(){n++}});return n};window.CKEDITOR={CTRL:0x110000,instances:{rf_ie_description:i}}})()</script>';

test('CKEditor normalizing on deferred ready is not dirty', async () => {
  const { w, d, calls } = page(() => res(200, cf(FAKE('loading'), 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  w.ckFire();
  assert.equal(w.RfInlineEdit.isDirty(), false);
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('src script runs before following inline scripts', async () => {
  const html = '<input name="issue[custom_field_values][5]" value="x"><script src="/lib.js"></script><script>window.after=(window.after||0)+1</script>';
  const { w, d } = page(() => res(200, cf(html)));
  start(w, d, 'cf_5');
  await flush();
  assert.equal(w.after, undefined);
  const s = d.querySelector('.rf-ie-box script[src]');
  assert.ok(s);
  s.dispatchEvent(new w.Event('load'));
  s.dispatchEvent(new w.Event('error'));
  await flush();
  assert.equal(w.after, 1);
});

test('CKEditor key Esc cancels and Ctrl+Enter saves', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(FAKE('ready'), 'editor')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.equal(w.ckFocus, 1);
  assert.equal(w.ckKey(27), 1);
  await flush();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  start(w, d, 'description', { context: 'detail' });
  await flush();
  w.CKEDITOR.instances.rf_ie_description.data = 'y';
  assert.equal(w.ckKey(0x110000 + 13), 1);
  await flush();
  assert.equal(calls.at(-1).opts.method, 'PATCH');
  assert.ok(calls.at(-1).opts.body.startsWith('issue%5Bdescription%5D=y&'));
});

test('detail description without input_html does not throw', async () => {
  const { w, d } = page(() => res(200, { field: 'description', editable: true, value: 'x', lock_version: 3 }));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  assert.equal(d.querySelector('.rf-ie-toast').textContent.startsWith('RO'), true);
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function ck5(w, { delay = 20 } = {}) {
  const instances = new Map();
  const log = { destroyed: [], focused: [], keys: {} };
  w.RedmineCKEditor = {
    instances,
    replace(id) {
      return new Promise((r) => setTimeout(() => {
        const ta = w.document.getElementById(id);
        if (!ta) return r();
        const ed = {
          sourceElement: ta, data: '<p>' + ta.value + '</p>',
          getData() { return this.data; },
          _redmineFlush() { ta.value = this.data; return this.data; },
          keystrokes: { set(k, fn) { log.keys[k] = fn; } },
          editing: { view: { focus() { log.focused.push(id); } } }
        };
        ed._redmineInitialData = ed.getData();
        instances.set(id, ed);
        r(ed);
      }, delay));
    },
    destroy(id) { log.destroyed.push(id); instances.delete(id); return Promise.resolve(); },
    focus(id) { const e = instances.get(id); if (!e) return false; e.editing.view.focus(); return true; }
  };
  return log;
}
const CK5 = '<textarea id="rf_ie_description" class="wiki-edit" name="issue[description]">x</textarea><script>RedmineCKEditor.replace("rf_ie_description", {})</script>';

test('CKEditor 5: unchanged save after async ready sends no PATCH and destroys the editor', async () => {
  const { w, d, calls } = page(() => res(200, cf(CK5, 'editor')));
  const log = ck5(w);
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  assert.ok(w.RedmineCKEditor.instances.has('rf_ie_description'));
  assert.equal(w.RfInlineEdit.isDirty(), false);
  assert.deepEqual(log.focused, ['rf_ie_description']);
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  assert.deepEqual(log.destroyed, ['rf_ie_description']);
});

test('CKEditor 5: edited content is flushed, posted, and baseline reset before destroy', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(CK5, 'editor')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  const log = ck5(w);
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  const ed = w.RedmineCKEditor.instances.get('rf_ie_description');
  ed.data = '<p>new</p>';
  assert.equal(w.RfInlineEdit.isDirty(), true);
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 2);
  assert.ok(calls[1].opts.body.startsWith('issue%5Bdescription%5D=' + encodeURIComponent('<p>new</p>') + '&'));
  assert.equal(ed._redmineInitialData, '<p>new</p>');
  assert.deepEqual(log.destroyed, ['rf_ie_description']);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('CKEditor 5: Esc keystroke cancels, Ctrl+Enter saves, close destroys', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(CK5, 'editor')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  const log = ck5(w);
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  let n = 0;
  log.keys.Esc({}, () => n++);
  assert.equal(n, 1);
  await flush();
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  assert.deepEqual(log.destroyed, ['rf_ie_description']);
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  w.RedmineCKEditor.instances.get('rf_ie_description').data = 'y';
  log.keys['Ctrl+Enter']({}, () => n++);
  assert.equal(n, 2);
  await flush();
  assert.equal(calls.at(-1).opts.method, 'PATCH');
  assert.ok(calls.at(-1).opts.body.startsWith('issue%5Bdescription%5D=y&'));
});

test('CKEditor 5: dirty Esc asks to discard; declining keeps the editor', async () => {
  const { w, d } = page(() => res(200, cf(CK5, 'editor')));
  const log = ck5(w);
  let asked = 0;
  w.confirm = () => { asked++; return false; };
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  w.RedmineCKEditor.instances.get('rf_ie_description').data = '<p>z</p>';
  log.keys.Esc({}, () => {});
  await flush();
  assert.equal(asked, 1);
  assert.ok(d.querySelector('.rf-ie-box'));
  assert.deepEqual(log.destroyed, []);
});

test('CKEditor 5: a handled Esc keydown bubbling to the box does not cancel twice', async () => {
  const { w, d } = page(() => res(200, cf(CK5, 'editor')));
  const log = ck5(w);
  let asked = 0;
  w.confirm = () => { asked++; return false; };
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  w.RedmineCKEditor.instances.get('rf_ie_description').data = '<p>z</p>';
  const ta = d.getElementById('rf_ie_description');
  ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') log.keys.Esc({}, () => e.preventDefault()); });
  ta.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await flush();
  assert.equal(asked, 1);
  assert.ok(d.querySelector('.rf-ie-box'));
});

test('CKEditor 5: content changed before the ready poll is still dirty and posted', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(CK5, 'editor')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  ck5(w, { delay: 5 });
  const m = w.RedmineCKEditor.instances, set = m.set.bind(m);
  m.set = (id, ed) => { set(id, ed); ed.data = '<p>fast</p>'; return m; };
  start(w, d, 'description', { context: 'detail' });
  await flush();
  await wait(150);
  const ed = m.get('rf_ie_description');
  assert.equal(ed._redmineInitialData, '<p>x</p>');
  assert.equal(w.RfInlineEdit.isDirty(), true);
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.ok(calls[1].opts.body.startsWith('issue%5Bdescription%5D=' + encodeURIComponent('<p>fast</p>') + '&'));
});

test('save before the baseline exists sends content that differs from the server value', async () => {
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(FAKE('loading'), 'editor')) : res(200, { value: 'y', html: 'y', lock_version: 4 }));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  w.CKEDITOR.instances.rf_ie_description.data = 'changed';
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 2);
  assert.ok(calls[1].opts.body.startsWith('issue%5Bdescription%5D=changed&'));
});

test('save before the baseline exists with server content closes without PATCH', async () => {
  const { w, d, calls } = page(() => res(200, cf(FAKE('loading'), 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('start_date uses a date input;a bad year cancels without PATCH; blur commits', async () => {
  const sd = { field: 'start_date', editable: true, value: '2026-10-16', lock_version: 3, html: '16.10.2026' };
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, sd) : res(200, { value: '2026-10-20', html: '20.10.2026', lock_version: 4 }));
  start(w, d, 'start_date', { context: 'detail' });
  await flush();
  let input = d.querySelector('.rf-ie-box input');
  assert.equal(input.type, 'date');
  input.value = '0202-10-16';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
  start(w, d, 'start_date', { context: 'detail' });
  await flush();
  input = d.querySelector('.rf-ie-box input');
  input.value = '2026-10-20';
  input.dispatchEvent(new w.Event('blur'));
  await flush();
  assert.equal(calls.at(-1).opts.method, 'PATCH');
  assert.ok(calls.at(-1).opts.body.startsWith('issue%5Bstart_date%5D=2026-10-20&'));
});

test('editorHeight sets the CK5 css variable on the box and on the editor view element', async () => {
  const { w, d } = page(() => res(200, cf(CK5, 'editor')));
  ck5(w);
  const el = d.createElement('div');
  const m = w.RedmineCKEditor.instances, set = m.set.bind(m);
  m.set = (k, v) => { v.ui = { view: { element: el } }; return set(k, v); };
  start(w, d, 'description', { context: 'detail', editorHeight: 333 });
  await flush();
  assert.equal(d.querySelector('.rf-ie-box').firstChild.style.getPropertyValue('--redmine-ckeditor-height'), '333px');
  assert.equal(el.style.getPropertyValue('--redmine-ckeditor-height'), '');
  await wait(150);
  assert.equal(el.style.getPropertyValue('--redmine-ckeditor-height'), '333px');
});

test('editorHeight resizes a CKEditor 4 instance after instanceReady', async () => {
  const { w, d } = page(() => res(200, cf(FAKE('loading'), 'editor')));
  start(w, d, 'description', { context: 'detail', editorHeight: 250 });
  await flush();
  const calls = [];
  w.CKEDITOR.instances.rf_ie_description.resize = (...a) => calls.push(a);
  assert.deepEqual(calls, []);
  w.ckFire();
  assert.deepEqual(calls, [['100%', 250, true]]);
});

test('editorHeight sets the height of a plain wiki textarea', async () => {
  const html = '<textarea id="rf_ie_description" class="wiki-edit" name="issue[description]">x</textarea>';
  const { w, d } = page(() => res(200, cf(html, 'editor')));
  start(w, d, 'description', { context: 'detail', editorHeight: 180 });
  await flush();
  assert.equal(d.querySelector('.rf-ie-box textarea').style.height, '180px');
});

test('without editorHeight nothing is sized', async () => {
  const html = '<textarea id="rf_ie_description" class="wiki-edit" name="issue[description]">x</textarea>';
  const { w, d } = page(() => res(200, cf(html, 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.equal(d.querySelector('.rf-ie-box textarea').style.height, '');
});

test('detail description marks the editor body as attachments host when allowed', async () => {
  const { w, d } = page(() => res(200, { ...cf(CK, 'editor'), attachments: true }));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.ok(d.querySelector('.rf-ie-box .rf-ie-fields[data-redmine-attachments]'));
});

test('editor body is not an attachments host without permission', async () => {
  const { w, d } = page(() => res(200, cf(CK, 'editor')));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  assert.equal(d.querySelector('.rf-ie-box [data-redmine-attachments]'), null);
});

test('uploaded attachment tokens are sent with the description', async () => {
  const { w, d, calls } = page(() => res(200, { ...cf(CK, 'editor'), attachments: true }));
  start(w, d, 'description', { context: 'detail' });
  await flush();
  d.querySelector('.rf-ie-box .rf-ie-fields').insertAdjacentHTML('beforeend',
    '<span hidden data-ckeditor-attachment-id="7"><input type="hidden" name="attachments[ckeditor_7][token]" value="7.abc"></span>');
  d.querySelector('.rf-ie-box .rf-ie-save').click();
  await flush();
  assert.ok(calls[1] && /attachments%5Bckeditor_7%5D%5Btoken%5D=7.abc/.test(calls[1].opts.body), calls[1] && calls[1].opts.body);
});

test('preview tab inside the inline editor loads the preview', async () => {
  const html = '<div class="jstBlock"><div class="jstTabs tabs"><ul><li><a href="#" class="tab-edit selected">E</a></li><li><a href="#" class="tab-preview" data-url="/preview/text">P</a></li></ul></div><div class="jstEditor"><textarea class="wiki-edit" id="rf_ie_description" name="issue[description]">a &amp; b</textarea><div class="wiki wiki-preview hidden"></div></div></div>';
  const { w, d, calls } = page((c) => c.opts.method === 'GET' ? res(200, cf(html, 'editor'))
    : { ok: true, status: 200, redirected: false, text: () => Promise.resolve('<p>rendered</p>') });
  start(w, d, 'description', { context: 'detail' });
  await flush();
  let bubbled = 0;
  d.body.addEventListener('click', () => bubbled++);
  d.querySelector('.rf-ie-box a.tab-preview').click();
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, '/preview/text');
  assert.equal(calls[1].opts.method, 'POST');
  assert.equal(calls[1].opts.body, 'text=a%20%26%20b');
  assert.equal(calls[1].opts.headers['X-CSRF-Token'], 'tok');
  assert.equal(d.querySelector('.rf-ie-box .wiki-preview').innerHTML, '<p>rendered</p>');
  assert.equal(bubbled, 0);
});
