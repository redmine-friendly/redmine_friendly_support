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
const DRAWER_JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit_drawer.js'), 'utf8');
const CFG = { url: '/friendly/issues/__ID__/inline/__FIELD__', i18n: { readonly: 'RO', conflict: 'C', overwrite: 'O', expired: 'E', error: 'ERR', retry: 'R', openIssue: 'OP', groups: 'G', close: 'X', discard: 'DISCARD' } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const ticks = async (n = 4) => { for (let i = 0; i < n; i++) await tick(); };
const res = (status, body) => ({ ok: status < 300, status, redirected: false, text: () => Promise.resolve(JSON.stringify(body)) });

const DRAWER = `
<div id="rf-drawer" class="rf-drawer-open"><div class="rf-drawer-panel">
 <div class="rf-drawer-inner" data-issue-id="7" data-lock-version="3">
  <div class="rf-drawer-head"><span class="rf-drawer-badge rf-status-1" data-rf-slot="status_id" data-rf-field="status_id" tabindex="0" role="button">New</span></div>
  <div class="rf-drawer-scroll">
   <h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject" tabindex="0" role="button">Title</h2>
   <div class="rf-drawer-card"><div class="rf-drawer-card-label">A</div><div class="rf-drawer-card-value" data-rf-slot="assigned_to_id" data-rf-field="assigned_to_id" tabindex="0" role="button"><div class="rf-drawer-assignee"><span class="rf-avatar" data-name="Ann Lee"></span><a href="/users/5" class="rf-drawer-assignee-name">Ann Lee</a></div></div></div>
   <div class="rf-drawer-card"><div class="rf-drawer-card-label">D</div><div class="rf-drawer-card-value" data-rf-slot="due_date">x</div></div>
   <div class="rf-drawer-desc-field" data-rf-slot="description" data-rf-field="description" data-rf-mode="rich" tabindex="0" role="button"><div class="rf-drawer-desc"><p>Body <a href="https://x.cz">link</a></p></div></div>
  </div></div></div></div>`;

const subj = { field: 'subject', editable: true, value: 'Title', lock_version: 3, required: true, html: 'Title' };

function page(handler, { html, list } = {}) {
  const body = html || `<!doctype html><head><meta name="csrf-token" content="tok"></head><body>${DRAWER}</body>`;
  const dom = new JSDOM(body, { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts }, calls.length)); };
  w.RedmineFriendlySupportConfig = {};
  w.RedmineFriendlyInlineEdit = CFG;
  w.eval(CORE);
  if (list) w.eval(LIST);
  w.eval(DRAWER_JS);
  if (list) w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document, calls };
}
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const open = (w, el) => el.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
const key = (w, el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const slot = (d, f) => d.querySelector(`[data-rf-slot="${f}"]`);

test('double click on an editable field opens an editor (GET for that field)', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  open(w, slot(d, 'subject'));
  await ticks();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/issues/7/inline/subject');
  assert.equal(calls[0].opts.method, 'GET');
  const box = slot(d, 'subject').querySelector('.rf-ie-box.rf-ie-flow');
  assert.ok(box, 'flow editor box in the title');
  assert.ok(slot(d, 'subject').classList.contains('rf-ie-editing'));
  const texts = [...slot(d, 'subject').childNodes].filter((n) => n.nodeType === 3 && n.nodeValue.trim());
  assert.equal(texts.length, 0, 'direct text is wrapped so CSS can hide it while editing');
  assert.equal(slot(d, 'subject').querySelector(':scope > span:not(.rf-ie-box)').textContent, 'Title');
});

test('Enter and Space on a focused field open the editor', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  const enter = new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  slot(d, 'subject').dispatchEvent(enter);
  assert.equal(enter.defaultPrevented, true);
  await ticks();
  assert.ok(slot(d, 'subject').querySelector('.rf-ie-box'));
  key(w, slot(d, 'status_id'), ' ');
  key(w, slot(d, 'assigned_to_id'), 'a');
  await ticks();
  assert.deepEqual(calls.map((c) => c.url), ['/friendly/issues/7/inline/subject', '/friendly/issues/7/inline/status_id']);
});

test('single click on a field does not open an editor (text stays selectable)', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  click(w, slot(d, 'subject'));
  click(w, slot(d, 'description'));
  await ticks();
  assert.equal(calls.length, 0);
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 0);
});

test('double click on a link inside a field does not open an editor', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  open(w, d.querySelector('.rf-drawer-assignee-name'));
  open(w, d.querySelector('.rf-drawer-desc a'));
  await ticks();
  assert.equal(calls.length, 0);
});

test('a field without data-rf-field does not open', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  open(w, slot(d, 'due_date'));
  key(w, slot(d, 'due_date'), 'Enter');
  await ticks();
  assert.equal(calls.length, 0);
});

test('description in full_form mode does not open an editor', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  slot(d, 'description').setAttribute('data-rf-mode', 'full_form');
  open(w, slot(d, 'description'));
  await ticks();
  assert.equal(calls.length, 0);
});

test('Escape in the editor does not reach the drawer (document keydown not fired)', async () => {
  const { w, d } = page(() => res(200, subj));
  open(w, slot(d, 'subject'));
  await ticks();
  const input = slot(d, 'subject').querySelector('.rf-ie-input');
  assert.ok(input);
  let reached = 0;
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') reached++; });
  key(w, input, 'Escape');
  assert.equal(reached, 0);
  assert.equal(slot(d, 'subject').querySelector('.rf-ie-box'), null);
  assert.equal(slot(d, 'subject').classList.contains('rf-ie-editing'), false);
  assert.equal(slot(d, 'subject').textContent, 'Title');
});

test('rf:issue-updated replaces all slots from drawer_fields and updates data-lock-version', () => {
  const { w, d } = page(() => res(200, subj));
  const fired = [];
  d.addEventListener('rf:drawer-field-updated', (e) => fired.push({ field: e.detail.field, target: e.target }));
  const badge = '<span data-rf-slot="status_id" class="rf-drawer-badge rf-status-2">Done</span>';
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: {
    issueId: '7', field: 'status_id', drawer_html: badge,
    drawer_fields: { status_id: badge, subject: '<h2 class="rf-drawer-title" data-rf-slot="subject">Title</h2>' },
    lock_version: 5 } }));
  assert.ok(slot(d, 'status_id').classList.contains('rf-status-2'));
  assert.equal(slot(d, 'status_id').textContent, 'Done');
  assert.equal(slot(d, 'subject').hasAttribute('data-rf-field'), false);
  assert.equal(d.querySelector('.rf-drawer-inner').getAttribute('data-lock-version'), '5');
  assert.equal(fired.length, 2);
  assert.ok(fired.every((f) => f.target.isConnected && f.target.getAttribute('data-rf-slot') === f.field));
});

test('rf:issue-updated falls back to drawer_html for the edited field', () => {
  const { w, d } = page(() => res(200, subj));
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: {
    issueId: '7', field: 'subject', drawer_html: '<h2 class="rf-drawer-title" data-rf-slot="subject">New title</h2>', lock_version: 4 } }));
  assert.equal(slot(d, 'subject').textContent, 'New title');
});

test('rf:issue-updated for another issue is ignored', () => {
  const { w, d } = page(() => res(200, subj));
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: {
    issueId: '8', field: 'subject', drawer_html: '<h2 data-rf-slot="subject">Other</h2>',
    drawer_fields: { subject: '<h2 data-rf-slot="subject">Other</h2>' }, lock_version: 9 } }));
  assert.equal(slot(d, 'subject').textContent, 'Title');
  assert.equal(d.querySelector('.rf-drawer-inner').getAttribute('data-lock-version'), '3');
});

test('rf:issue-updated without drawer fragments (list context) reloads the open drawer, keeps the lock', () => {
  const { w, d } = page(() => res(200, subj));
  const reloads = [];
  d.addEventListener('rf:drawer-reload', (e) => reloads.push(e.detail));
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '7', field: 'priority_id', html: 'High', lock_version: 6 } }));
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].issueId, '7');
  assert.equal(d.querySelector('.rf-drawer-inner').getAttribute('data-lock-version'), '3');
  assert.equal(slot(d, 'subject').textContent, 'Title');
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '8', field: 'priority_id', html: 'High', lock_version: 6 } }));
  assert.equal(reloads.length, 1, 'other issue ignored');
});

test('rf:issue-updated without drawer fragments and a dirty drawer editor: no reload, lock untouched (stale check heals later)', () => {
  const { w, d } = page(() => res(200, subj));
  const reloads = [];
  d.addEventListener('rf:drawer-reload', (e) => reloads.push(e.detail));
  w.RfInlineEdit.isDirty = () => true;
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: { issueId: '7', field: 'priority_id', html: 'High', lock_version: 6 } }));
  assert.equal(reloads.length, 0);
  assert.equal(d.querySelector('.rf-drawer-inner').getAttribute('data-lock-version'), '3');
});

test('rf:drawer-loaded with an older data-lock-version than lastLock dispatches rf:drawer-reload', () => {
  const { w, d } = page(() => res(200, subj));
  const reloads = [];
  d.addEventListener('rf:drawer-reload', (e) => reloads.push(e.detail));
  d.querySelector('.rf-drawer-panel').dispatchEvent(new w.CustomEvent('rf:drawer-loaded'));
  assert.equal(reloads.length, 0, 'no known lock -> no reload');
  w.RfInlineEdit.lastLock['7'] = 3;
  d.querySelector('.rf-drawer-panel').dispatchEvent(new w.CustomEvent('rf:drawer-loaded'));
  assert.equal(reloads.length, 0, 'same lock -> no reload');
  w.RfInlineEdit.lastLock['7'] = 9;
  d.querySelector('.rf-drawer-panel').dispatchEvent(new w.CustomEvent('rf:drawer-loaded'));
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].issueId, '7');
});

test('a successful save in the drawer replaces the slot and fires rf:drawer-field-updated', async () => {
  const { w, d, calls } = page((c) => (c.opts.method === 'GET' ? res(200, subj) : res(200, {
    field: 'subject', value: 'New', html: 'New', lock_version: 4,
    drawer_html: '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject" tabindex="0" role="button">New</h2>',
    drawer_fields: { subject: '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject" tabindex="0" role="button">New</h2>' } })));
  const fired = [];
  d.addEventListener('rf:drawer-field-updated', (e) => fired.push(e.detail.field));
  open(w, slot(d, 'subject'));
  await ticks();
  const input = slot(d, 'subject').querySelector('.rf-ie-input');
  input.value = 'New';
  key(w, input, 'Enter');
  await ticks(6);
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(slot(d, 'subject').textContent, 'New');
  assert.equal(slot(d, 'subject').classList.contains('rf-ie-editing'), false);
  assert.equal(d.querySelector('.rf-drawer-inner').getAttribute('data-lock-version'), '4');
  assert.deepEqual(fired, ['subject']);
});

test('opening another field while the description is dirty asks and aborts on "no"', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  let asked = 0;
  w.confirm = () => { asked++; return false; };
  w.RfInlineEdit.isDirty = () => true;
  open(w, slot(d, 'subject'));
  await ticks();
  assert.equal(asked, 1);
  assert.equal(calls.length, 0);
  w.confirm = () => true;
  open(w, slot(d, 'subject'));
  await ticks();
  assert.equal(calls.length, 1);
});

test('rf:drawer-before-replace: kept dirty edit cancels the event, clean or confirmed calls cancelOpen', () => {
  const { w, d } = page(() => res(200, subj));
  let cancelled = 0;
  w.RfInlineEdit.cancelOpen = () => { cancelled++; };
  const fire = () => {
    const ev = new w.CustomEvent('rf:drawer-before-replace', { bubbles: true, cancelable: true, detail: { kind: 'close' } });
    d.getElementById('rf-drawer').dispatchEvent(ev);
    return ev;
  };
  w.RfInlineEdit.isDirty = () => true;
  w.confirm = () => false;
  assert.equal(fire().defaultPrevented, true);
  assert.equal(cancelled, 0);
  w.confirm = () => true;
  assert.equal(fire().defaultPrevented, false);
  assert.equal(cancelled, 1);
  w.RfInlineEdit.isDirty = () => false;
  assert.equal(fire().defaultPrevented, false);
  assert.equal(cancelled, 2);
});

test('Enter/Space with modifiers or auto-repeat do not open an editor', async () => {
  const { w, d, calls } = page(() => res(200, subj));
  const f = slot(d, 'subject');
  for (const init of [{ key: 'Enter', repeat: true }, { key: 'Enter', ctrlKey: true }, { key: ' ', metaKey: true }, { key: 'Enter', altKey: true }]) {
    f.dispatchEvent(new w.KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
  }
  await ticks();
  assert.equal(calls.length, 0);
});

test('a slot being edited is skipped on rf:issue-updated and refreshed after cancel', async () => {
  const { w, d } = page(() => res(200, subj));
  open(w, slot(d, 'subject'));
  await ticks();
  const host = slot(d, 'subject');
  assert.ok(host.querySelector('.rf-ie-box'));
  d.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: {
    issueId: '7', field: 'status_id', lock_version: 6,
    drawer_fields: { subject: '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject">Fresh</h2>' } } }));
  assert.equal(slot(d, 'subject'), host, 'editing slot not replaced');
  assert.ok(host.querySelector('.rf-ie-box'));
  key(w, host.querySelector('.rf-ie-input'), 'Escape');
  assert.equal(slot(d, 'subject').textContent, 'Fresh');
  assert.equal(slot(d, 'subject').querySelector('.rf-ie-box'), null);
});

test('Escape inside a select2 dropdown closes only the editor, not the drawer', async () => {
  const { w, d } = page(() => res(200, subj));
  const dd = d.createElement('span');
  dd.className = 'select2-container select2-container--open';
  dd.innerHTML = '<span class="select2-dropdown"><input class="select2-search__field"></span>';
  d.body.appendChild(dd);
  const inp = dd.querySelector('input');
  let seenAtTarget = 0, seenAtDoc = 0;
  inp.addEventListener('keydown', () => { seenAtTarget++; });
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') seenAtDoc++; });
  key(w, inp, 'Escape');
  assert.equal(seenAtDoc, 1, 'no editor open -> event reaches document');
  open(w, slot(d, 'subject'));
  await ticks();
  assert.ok(d.querySelector('#rf-drawer .rf-ie-box'));
  key(w, inp, 'Escape');
  assert.equal(seenAtTarget, 2, 'select2 still receives Escape');
  assert.equal(seenAtDoc, 1, 'document handler does not see it while a drawer editor is open');
});

test('drawer save also updates the list row behind (list adapter loaded)', async () => {
  const html = FIX.replace('<head>', '<head><meta name="csrf-token" content="tok">')
    .replace('</body>', DRAWER.replace('data-issue-id="7"', 'data-issue-id="579"') + '</body>');
  const { w, d, calls } = page((c) => (c.opts.method === 'GET'
    ? res(200, { ...subj, value: 'test dilci', html: '<a href="/issues/579">test dilci</a>' })
    : res(200, { field: 'subject', value: 'Renamed', html: '<a href="/issues/579">Renamed</a>', lock_version: 4,
                 row_classes: 'issue tracker-1 status-1 priority-2 priority-default',
                 drawer_html: '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject">Renamed</h2>',
                 drawer_fields: { subject: '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject">Renamed</h2>' } })), { html, list: true });
  open(w, d.querySelector('#rf-drawer [data-rf-slot="subject"]'));
  await ticks();
  assert.equal(calls[0].url, '/friendly/issues/579/inline/subject');
  const input = d.querySelector('#rf-drawer [data-rf-slot="subject"] .rf-ie-input');
  input.value = 'Renamed';
  key(w, input, 'Enter');
  await ticks(6);
  assert.equal(d.querySelector('tr#issue-579 td.subject').textContent, 'Renamed');
  assert.equal(d.querySelector('#rf-drawer [data-rf-slot="subject"]').textContent, 'Renamed');
});

const DI18N = { save: 'SAVE', cancel: 'CANCEL', bold: 'BOLD', italic: 'ITALIC', bullets: 'BUL', numbers: 'NUM', link: 'LINK', linkUrl: 'URL', unsupported: 'UNSUP' };
Object.assign(CFG.i18n, DI18N);
const descGet = { field: 'description', editable: true, value: '<p>Body <b>x</b></p>', mode: 'rich', lock_version: 3, required: false, html: '<p>Body <strong>x</strong></p>' };
const descSaved = { field: 'description', value: '<p>New</p>', html: '<p>New</p>', lock_version: 4,
  drawer_html: '<div class="rf-drawer-desc-field" data-rf-slot="description" data-rf-field="description" data-rf-mode="rich"><div class="rf-drawer-desc"><p>New</p></div></div>' };
const descPage = (get = descGet) => page((c) => (c.opts.method === 'GET' ? res(200, get) : res(200, descSaved)));
async function openDesc(w, d) {
  open(w, slot(d, 'description'));
  await ticks();
  return slot(d, 'description').querySelector('.rf-ie-desc');
}
const patchBody = (c) => new URLSearchParams(c.opts.body);
const ckey = (w, el, init) => el.dispatchEvent(new w.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const toastText = (d) => { const t = d.querySelector('.rf-ie-toast'); return t && !t.hidden ? t.textContent : ''; };

test('description rich: opens contenteditable with the GET value, toolbar and Save/Cancel; Save sends canonical HTML', async () => {
  const { w, d, calls } = descPage();
  const ed = await openDesc(w, d);
  assert.ok(ed, 'description editor');
  assert.equal(calls[0].url, '/friendly/issues/7/inline/description');
  const rich = ed.querySelector('div[contenteditable=true]');
  assert.ok(rich);
  assert.equal(rich.innerHTML, '<p>Body <strong>x</strong></p>');
  assert.equal(ed.querySelectorAll('.rf-ie-tools button').length, 5);
  assert.deepEqual([...ed.querySelectorAll('.rf-ie-tools button')].map((b) => b.getAttribute('aria-label') || b.textContent), ['BOLD', 'ITALIC', 'BUL', 'NUM', 'LINK']);
  assert.equal(ed.querySelector('.rf-ie-save').textContent, 'SAVE');
  assert.equal(ed.querySelector('.rf-ie-cancel').textContent, 'CANCEL');
  rich.innerHTML = '<div>New <b>one</b></div>\n<div><br></div>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(patchBody(calls[1]).get('issue[description]'), '<p>New <strong>one</strong></p>');
  assert.equal(patchBody(calls[1]).get('issue[lock_version]'), '3');
  assert.equal(slot(d, 'description').textContent, 'New');
});

for (const mod of ['ctrlKey', 'metaKey']) {
  test(`description rich: ${mod}+Enter saves`, async () => {
    const { w, d, calls } = descPage();
    const ed = await openDesc(w, d);
    const rich = ed.querySelector('.rf-ie-rich');
    rich.innerHTML = '<p>Changed</p>';
    ckey(w, rich, { key: 'Enter', [mod]: true });
    await ticks(6);
    assert.equal(calls.length, 2);
    assert.equal(patchBody(calls[1]).get('issue[description]'), '<p>Changed</p>');
  });
}

test('description rich: blur does not save; plain Enter does not save', async () => {
  const { w, d, calls } = descPage();
  const ed = await openDesc(w, d);
  const rich = ed.querySelector('.rf-ie-rich');
  rich.innerHTML = '<p>Changed</p>';
  rich.dispatchEvent(new w.FocusEvent('blur'));
  rich.dispatchEvent(new w.FocusEvent('focusout', { bubbles: true }));
  ckey(w, rich, { key: 'Enter' });
  await ticks(6);
  assert.equal(calls.length, 1);
  assert.ok(slot(d, 'description').querySelector('.rf-ie-desc'));
});

test('description rich: Cancel and Escape restore without a request; unchanged Save sends nothing', async () => {
  const { w, d, calls } = descPage();
  let ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Changed</p>';
  click(w, ed.querySelector('.rf-ie-cancel'));
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  assert.equal(slot(d, 'description').classList.contains('rf-ie-editing'), false);
  assert.equal(slot(d, 'description').querySelector('.rf-drawer-desc').textContent, 'Body link');
  ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Changed</p>';
  let reached = 0;
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') reached++; });
  ckey(w, ed.querySelector('.rf-ie-rich'), { key: 'Escape' });
  assert.equal(reached, 0, 'Escape does not reach the drawer');
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Body <strong>x</strong></p>\n';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.deepEqual(calls.map((c) => c.opts.method), ['GET', 'GET', 'GET']);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
});

test('description rich: toolbar buttons run execCommand and keep focus (mousedown prevented)', async () => {
  const { w, d } = descPage();
  const cmds = [];
  w.document.execCommand = (c, ui, v) => { cmds.push([c, v]); return true; };
  const ed = await openDesc(w, d);
  const btns = [...ed.querySelectorAll('.rf-ie-tools button')];
  for (const b of btns) {
    const md = new w.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    b.dispatchEvent(md);
    assert.equal(md.defaultPrevented, true, b.textContent);
  }
  for (const b of btns.slice(0, 4)) click(w, b);
  assert.deepEqual(cmds.filter((c) => c[0] !== 'defaultParagraphSeparator').map((c) => c[0]), ['bold', 'italic', 'insertUnorderedList', 'insertOrderedList']);
  assert.deepEqual(cmds.find((c) => c[0] === 'defaultParagraphSeparator'), ['defaultParagraphSeparator', 'p']);
});

test('description rich: Link opens a URL input; Enter restores the saved range and calls createLink', async () => {
  const { w, d } = descPage();
  const cmds = [];
  w.document.execCommand = (c, ui, v) => { cmds.push([c, v]); return true; };
  const ed = await openDesc(w, d);
  const rich = ed.querySelector('.rf-ie-rich');
  const range = w.document.createRange();
  range.selectNodeContents(rich.querySelector('strong'));
  const sel = w.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const added = [];
  const realAdd = sel.addRange.bind(sel);
  sel.addRange = (r) => { added.push(r.toString()); realAdd(r); };
  click(w, ed.querySelector('.rf-ie-link'));
  const url = ed.querySelector('.rf-ie-tools input.rf-ie-url');
  assert.ok(url, 'inline URL input');
  assert.equal(url.getAttribute('aria-label'), 'URL');
  sel.removeAllRanges();
  url.value = ' https://x.cz ';
  ckey(w, url, { key: 'Enter' });
  assert.deepEqual(added, ['x'], 'saved range restored before createLink');
  assert.deepEqual(cmds.at(-1), ['createLink', 'https://x.cz']);
  assert.equal(ed.querySelector('.rf-ie-url'), null);
  assert.ok(slot(d, 'description').querySelector('.rf-ie-desc'), 'editor still open');
});

test('description rich: invalid link scheme does not call createLink and shows the unsupported toast', async () => {
  const { w, d } = descPage();
  const cmds = [];
  w.document.execCommand = (c, ui, v) => { cmds.push([c, v]); return true; };
  const ed = await openDesc(w, d);
  click(w, ed.querySelector('.rf-ie-link'));
  const url = ed.querySelector('.rf-ie-url');
  url.value = 'javascript:x';
  ckey(w, url, { key: 'Enter' });
  assert.equal(cmds.some((c) => c[0] === 'createLink'), false);
  assert.match(toastText(d), /UNSUP/);
  assert.ok(ed.querySelector('.rf-ie-url'), 'URL input stays for correction');
  ckey(w, url, { key: 'Escape' });
  assert.equal(ed.querySelector('.rf-ie-url'), null, 'Escape closes only the URL input');
  assert.ok(slot(d, 'description').querySelector('.rf-ie-desc'), 'editor still open');
});

function richEvent(w, type, props) {
  const e = new w.Event(type, { bubbles: true, cancelable: true });
  for (const k in props) Object.defineProperty(e, k, { value: props[k] });
  return e;
}
const dt = (html, text) => ({ getData: (t) => (t === 'text/html' ? html : t === 'text/plain' ? text : '') });

test('description rich: paste, drop and beforeinput with HTML insert plain text only', async () => {
  const { w, d } = descPage();
  const ed = await openDesc(w, d);
  const rich = ed.querySelector('.rf-ie-rich');
  rich.innerHTML = '<p>A</p>';
  const p = richEvent(w, 'paste', { clipboardData: dt('<b>x</b>', 'x') });
  rich.dispatchEvent(p);
  assert.equal(p.defaultPrevented, true);
  assert.equal(rich.querySelector('b, strong'), null);
  assert.ok(rich.textContent.includes('x'));
  const dr = richEvent(w, 'drop', { dataTransfer: dt('<i>y</i>', 'y') });
  rich.dispatchEvent(dr);
  assert.equal(dr.defaultPrevented, true);
  assert.equal(rich.querySelector('i, em'), null);
  assert.ok(rich.textContent.includes('y'));
  const bi = richEvent(w, 'beforeinput', { inputType: 'insertFromPaste', dataTransfer: dt('<u>z</u>', 'z') });
  rich.dispatchEvent(bi);
  assert.equal(bi.defaultPrevented, true);
  assert.equal(rich.querySelector('u'), null);
  assert.ok(rich.textContent.includes('z'));
  const typed = richEvent(w, 'beforeinput', { inputType: 'insertText', data: 'q', dataTransfer: null });
  rich.dispatchEvent(typed);
  assert.equal(typed.defaultPrevented, false);
});

test('description rich: paste uses the selection range when insertText is unavailable', async () => {
  const { w, d } = descPage();
  const ed = await openDesc(w, d);
  const rich = ed.querySelector('.rf-ie-rich');
  rich.innerHTML = '<p>AB</p>';
  const r = w.document.createRange();
  r.setStart(rich.querySelector('p').firstChild, 1);
  r.collapse(true);
  w.getSelection().removeAllRanges();
  w.getSelection().addRange(r);
  rich.dispatchEvent(richEvent(w, 'paste', { clipboardData: dt('<b>x</b>', 'x') }));
  assert.equal(rich.querySelector('p').textContent, 'AxB');
});

test('description rich: unsupported content on Save -> toast, no request, editor stays open', async () => {
  const { w, d, calls } = descPage();
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p><span style="color:red">x</span></p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(calls.length, 1);
  assert.match(toastText(d), /UNSUP/);
  assert.ok(slot(d, 'description').querySelector('.rf-ie-desc'));
});

test('description dirty guard with rf:drawer-before-replace', async () => {
  const { w, d } = descPage();
  const fire = () => {
    const ev = new w.CustomEvent('rf:drawer-before-replace', { bubbles: true, cancelable: true, detail: { kind: 'close' } });
    d.getElementById('rf-drawer').dispatchEvent(ev);
    return ev;
  };
  let asked = 0;
  w.confirm = () => { asked++; return true; };
  await openDesc(w, d);
  assert.equal(w.RfInlineEdit.isDirty(), false);
  assert.equal(fire().defaultPrevented, false);
  assert.equal(asked, 0, 'unchanged editor -> no confirm');
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Body <b>x</b> typed</p>';
  assert.equal(w.RfInlineEdit.isDirty(), true);
  w.confirm = () => { asked++; return false; };
  assert.equal(fire().defaultPrevented, true);
  assert.equal(asked, 1);
  assert.ok(slot(d, 'description').querySelector('.rf-ie-desc'), 'editor stays');
  w.confirm = () => { asked++; return true; };
  assert.equal(fire().defaultPrevented, false);
  assert.equal(asked, 2);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null, 'editor closed');
});

test('description text mode: textarea with the raw value, Save verbatim, Ctrl+Enter saves', async () => {
  const get = { ...descGet, mode: 'text', value: 'h1. Title\n\n*bold* <b>x</b>' };
  const { w, d, calls } = descPage(get);
  slot(d, 'description').setAttribute('data-rf-mode', 'text');
  let ed = await openDesc(w, d);
  assert.equal(ed.querySelector('.rf-ie-tools'), null);
  assert.equal(ed.querySelector('[contenteditable]'), null);
  let ta = ed.querySelector('textarea.rf-ie-text');
  assert.equal(ta.value, get.value);
  ta.value += ' <span style="x">ok</span>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(patchBody(calls[1]).get('issue[description]'), get.value + ' <span style="x">ok</span>');
  ed = await openDesc(w, d);
  ta = ed.querySelector('textarea.rf-ie-text');
  ta.value = 'other';
  ckey(w, ta, { key: 'Enter', ctrlKey: true });
  await ticks(6);
  assert.equal(calls.at(-1).opts.method, 'PATCH');
  assert.equal(patchBody(calls.at(-1)).get('issue[description]'), 'other');
});

test('description full_form: click does nothing', async () => {
  const { w, d, calls } = descPage();
  slot(d, 'description').setAttribute('data-rf-mode', 'full_form');
  open(w, slot(d, 'description'));
  key(w, slot(d, 'description'), 'Enter');
  await ticks();
  assert.equal(calls.length, 0);
});

function failPage(patch) {
  let n = 0;
  const p = page((c) => (c.opts.method === 'GET' ? res(200, descGet) : patch(++n)));
  const updates = [];
  p.d.addEventListener('rf:issue-updated', (e) => updates.push(e.detail));
  return { ...p, updates };
}

test('description: 422 keeps the editor open with the typed content, toast, no rf:issue-updated', async () => {
  const { w, d, calls, updates } = failPage(() => res(422, { code: 'value', errors: ['Bad value'] }));
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(calls[1].opts.method, 'PATCH');
  const host = slot(d, 'description');
  assert.equal(host.querySelector('.rf-ie-desc'), ed, 'same editor stays');
  assert.equal(ed.querySelector('.rf-ie-rich').innerHTML, '<p>Typed</p>');
  assert.ok(host.classList.contains('rf-ie-editing'));
  assert.equal(host.hasAttribute('aria-busy'), false);
  assert.match(toastText(d), /Bad value/);
  assert.equal(updates.length, 0);
  assert.equal(w.RfInlineEdit.isDirty(), true, 'still dirty -> drawer guard protects it');
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed again</p>';
  ckey(w, ed.querySelector('.rf-ie-rich'), { key: 'Enter', ctrlKey: true });
  await ticks(6);
  assert.equal(calls.length, 3, 'can save again');
  assert.equal(patchBody(calls[2]).get('issue[description]'), '<p>Typed again</p>');
  ckey(w, ed.querySelector('.rf-ie-rich'), { key: 'Escape' });
  assert.equal(host.querySelector('.rf-ie-desc'), null, 'Escape still cancels after an error');
});

test('description: network error keeps the editor, Retry resends and succeeds', async () => {
  const { w, d, calls, updates } = failPage((n) => (n === 1 ? res(503, {}) : res(200, descSaved)));
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), ed);
  assert.equal(ed.querySelector('.rf-ie-rich').innerHTML, '<p>Typed</p>');
  assert.equal(updates.length, 0);
  const retry = d.querySelector('.rf-ie-toast .rf-ie-act');
  assert.equal(retry.textContent, 'R');
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed more</p>';
  click(w, retry);
  await ticks(6);
  assert.equal(calls.length, 3);
  assert.equal(patchBody(calls[2]).get('issue[description]'), '<p>Typed more</p>', 'Retry sends the current content');
  assert.equal(updates.length, 1);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  assert.equal(slot(d, 'description').textContent, 'New');
});

test('description: rejected fetch (offline) also keeps the editor', async () => {
  const { w, d } = failPage(() => { throw new Error('offline'); });
  w.fetch = ((orig) => (url, opts) => (opts.method === 'PATCH' ? Promise.reject(new Error('offline')) : orig(url, opts)))(w.fetch);
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), ed);
  assert.equal(toastText(d).includes('ERR'), true);
});

test('description: 409 keeps the editor and typed text, refreshes other slots, Overwrite re-saves current content with the new lock', async () => {
  const subjHtml = '<h2 class="rf-drawer-title" data-rf-slot="subject" data-rf-field="subject">Changed elsewhere</h2>';
  const descHtml = '<div class="rf-drawer-desc-field" data-rf-slot="description" data-rf-field="description" data-rf-mode="rich"><p>Server</p></div>';
  const conflict = { code: 'conflict', errors: ['C'], ...descSaved, html: '<p>Server</p>', lock_version: 5,
    drawer_html: descHtml, drawer_fields: { subject: subjHtml, description: descHtml } };
  const { w, d, calls, updates } = failPage((n) => (n === 1 ? res(409, conflict) : res(200, descSaved)));
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  const host = slot(d, 'description');
  assert.equal(host.querySelector('.rf-ie-desc'), ed, 'same editor stays');
  assert.equal(ed.querySelector('.rf-ie-rich').innerHTML, '<p>Typed</p>');
  assert.ok(host.classList.contains('rf-ie-editing'));
  assert.equal(host.hasAttribute('aria-busy'), false);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].conflict, true);
  assert.equal(slot(d, 'subject').textContent, 'Changed elsewhere', 'other slots refresh');
  assert.equal(w.RfInlineEdit.isDirty(), true);
  const act = d.querySelector('.rf-ie-toast .rf-ie-act');
  assert.equal(act.textContent, 'O');
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed later</p>';
  click(w, act);
  await ticks(6);
  assert.equal(calls.length, 3);
  assert.equal(patchBody(calls[2]).get('issue[description]'), '<p>Typed later</p>');
  assert.equal(patchBody(calls[2]).get('issue[lock_version]'), '5');
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  assert.equal(slot(d, 'description').textContent, 'New');
  assert.equal(w.RfInlineEdit.isDirty(), false);
});

test('description: Escape after a 409 restores the fresh server slot', async () => {
  const descHtml = '<div class="rf-drawer-desc-field" data-rf-slot="description" data-rf-field="description" data-rf-mode="rich"><p>Server</p></div>';
  const conflict = { code: 'conflict', errors: ['C'], ...descSaved, html: '<p>Server</p>', lock_version: 5, drawer_html: descHtml, drawer_fields: { description: descHtml } };
  const { w, d } = failPage(() => res(409, conflict));
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  ckey(w, ed.querySelector('.rf-ie-rich'), { key: 'Escape' });
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  assert.equal(slot(d, 'description').textContent, 'Server');
});

function busyPage() {
  let resolve;
  const p = page((c) => {
    if (c.opts.method === 'GET') return res(200, c.url.endsWith('/subject') ? subj : descGet);
    return new Promise((r) => { resolve = r; });
  });
  return { ...p, finish: (v) => resolve(v) };
}

test('description: during an in-flight save the editor counts as dirty and another field asks first', async () => {
  const { w, d, calls, finish } = busyPage();
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks();
  assert.equal(calls.at(-1).opts.method, 'PATCH');
  assert.equal(w.RfInlineEdit.isDirty(), true, 'busy save is dirty');
  let asked = 0;
  w.confirm = () => { asked++; return false; };
  open(w, slot(d, 'subject'));
  await ticks();
  assert.equal(asked, 1);
  assert.equal(calls.length, 2, 'refused -> no GET for subject');
  const ev = new w.CustomEvent('rf:drawer-before-replace', { bubbles: true, cancelable: true, detail: { kind: 'close' } });
  d.getElementById('rf-drawer').dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true, 'busy save blocks drawer replace when refused');
  finish(res(422, { code: 'value', errors: ['Bad'] }));
  await ticks(6);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), ed, 'kept after the failure');
  assert.equal(w.RfInlineEdit.isDirty(), true);
});

test('description: confirming another field during an in-flight save drops the kept editor (one editor only)', async () => {
  const { w, d, calls, finish } = busyPage();
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks();
  w.confirm = () => true;
  open(w, slot(d, 'subject'));
  await ticks();
  assert.equal(calls.length, 2, 'subject GET waits behind the running PATCH');
  finish(res(422, { code: 'value', errors: ['Bad'] }));
  await ticks(6);
  assert.equal(calls.at(-1).url, '/friendly/issues/7/inline/subject');
  assert.equal(d.querySelectorAll('.rf-ie-box').length, 1, 'only the subject editor');
  assert.ok(slot(d, 'subject').querySelector('.rf-ie-box'));
  assert.equal(slot(d, 'description').querySelector('.rf-ie-desc'), null);
  assert.equal(slot(d, 'description').classList.contains('rf-ie-editing'), false);
  assert.equal(w.RfInlineEdit.isDirty(), false);
});

test('description: GET with mode full_form shows the unsupported toast and refreshes the slot', async () => {
  const fresh = '<div class="rf-drawer-desc-field" data-rf-slot="description" data-rf-mode="full_form"><a class="rf-drawer-desc-full" href="/issues/7/edit">Full</a></div>';
  const { w, d } = descPage({ ...descGet, mode: 'full_form', drawer_html: fresh });
  open(w, slot(d, 'description'));
  await ticks();
  assert.equal(d.querySelector('.rf-ie-desc, .rf-ie-box'), null);
  assert.match(toastText(d), /UNSUP/);
  assert.equal(slot(d, 'description').getAttribute('data-rf-mode'), 'full_form');
  assert.ok(slot(d, 'description').querySelector('.rf-drawer-desc-full'));
  assert.equal(w.RfInlineEdit.isDirty(), false);
});

test('description: a pending valid URL is applied before Save; an invalid one blocks Save', async () => {
  const { w, d, calls } = descPage();
  const cmds = [];
  w.document.execCommand = (c, ui, v) => { cmds.push([c, v]); return true; };
  let ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Changed</p>';
  click(w, ed.querySelector('.rf-ie-link'));
  ed.querySelector('.rf-ie-url').value = 'javascript:x';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks(6);
  assert.equal(calls.length, 1, 'invalid pending URL blocks Save');
  assert.match(toastText(d), /UNSUP/);
  assert.ok(ed.querySelector('.rf-ie-url'));
  ckey(w, ed.querySelector('.rf-ie-url'), { key: 'Enter', ctrlKey: true });
  await ticks(6);
  assert.equal(calls.length, 1, 'Ctrl+Enter in the URL input with an invalid URL also blocks');
  ed.querySelector('.rf-ie-url').value = 'https://ok.cz';
  ckey(w, ed.querySelector('.rf-ie-url'), { key: 'Enter', ctrlKey: true });
  await ticks(6);
  assert.deepEqual(cmds.filter((c) => c[0] === 'createLink'), [['createLink', 'https://ok.cz']]);
  assert.equal(calls.length, 2, 'Ctrl+Enter applies the link and saves');
});

test('description: empty URL + Enter unlinks the saved selection', async () => {
  const { w, d } = descPage();
  const cmds = [];
  w.document.execCommand = (c, ui, v) => { cmds.push([c, v]); return true; };
  const ed = await openDesc(w, d);
  click(w, ed.querySelector('.rf-ie-link'));
  ed.querySelector('.rf-ie-url').value = '  ';
  ckey(w, ed.querySelector('.rf-ie-url'), { key: 'Enter' });
  assert.equal(cmds.at(-1)[0], 'unlink');
  assert.equal(ed.querySelector('.rf-ie-url'), null);
});

test('description: a GET value the client refuses -> unsupported toast and the editor is cancelled', async () => {
  const { w, d, calls } = descPage({ ...descGet, value: '<p style="x">a</p>' });
  open(w, slot(d, 'description'));
  await ticks();
  assert.match(toastText(d), /UNSUP/);
  assert.equal(slot(d, 'description').querySelector('.rf-ie-box'), null);
  assert.equal(slot(d, 'description').classList.contains('rf-ie-editing'), false);
  assert.equal(calls.length, 1);
});

for (const value of ['<img src=x onerror=alert(1)>', '<p><a href="javascript:x">y</a></p>', '<p>a</p><script>alert(1)</script>']) {
  test(`description: XSS-shaped GET value never reaches the live editor DOM: ${value}`, async () => {
    const { w, d } = descPage({ ...descGet, value });
    const seen = [];
    new w.MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => seen.push(n)))).observe(d.body, { childList: true, subtree: true });
    open(w, slot(d, 'description'));
    await ticks();
    await ticks();
    assert.equal(d.querySelector('img, script, a[href^="javascript"]'), null);
    assert.equal(seen.some((n) => n.nodeType === 1 && (n.matches('img, script, a[href^="javascript"]') || n.querySelector('img, script, a[href^="javascript"]'))), false);
    assert.equal(slot(d, 'description').querySelector('.rf-ie-box'), null);
  });
}

test('description: an error after the drawer content was replaced does not resurrect a detached editor', async () => {
  let resolve;
  const { w, d } = page((c) => (c.opts.method === 'GET' ? res(200, descGet) : new Promise((r) => { resolve = r; })));
  const ed = await openDesc(w, d);
  ed.querySelector('.rf-ie-rich').innerHTML = '<p>Typed</p>';
  click(w, ed.querySelector('.rf-ie-save'));
  await ticks();
  d.querySelector('.rf-drawer-inner').remove();
  resolve(res(422, { code: 'value', errors: ['Bad'] }));
  await ticks(6);
  assert.equal(w.RfInlineEdit.isDirty(), false);
});

test('toast layer sits above the drawer (10000) and below the select2 dropdown (10003)', () => {
  const css = readFileSync(path.resolve(HERE, '../../assets/stylesheets/friendly_inline_edit.css'), 'utf8');
  const z = Number(/\.rf-ie-toast\{[^}]*z-index:(\d+)/.exec(css)[1]);
  assert.ok(z > 10000 && z < 10003, String(z));
});
