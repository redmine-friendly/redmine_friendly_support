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
const DETAIL = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit_detail.js'), 'utf8');
const I18N = { readonly: 'RO', conflict: 'C', overwrite: 'O', expired: 'E', error: 'ERR', retry: 'R', discard: 'DISCARD', discardAny: 'DISCARD ANY', addDescription: 'ADD DESC', save: 'S', cancel: 'X' };
const tick = () => new Promise((r) => setTimeout(r, 0));
const ticks = async (n = 4) => { for (let i = 0; i < n; i++) await tick(); };
const res = (status, body) => ({ ok: status < 300, status, redirected: false, text: () => Promise.resolve(JSON.stringify(body)) });

const ATTRS = `
<div class="attributes">
 <div class="splitcontent"><div class="splitcontentleft">
  <div class="status attribute"><div class="label">Status:</div><div class="value">New</div></div>
  <div class="priority attribute"><div class="label">Priority:</div><div class="value">Normal</div></div>
  <div class="assigned-to attribute"><div class="label">Assignee:</div><div class="value"><a class="user active" href="/users/2">John Smith</a></div></div>
  <div class="category attribute"><div class="label">Category:</div><div class="value">-</div></div>
  <div class="fixed-version attribute"><div class="label">Target version:</div><div class="value">-</div></div>
 </div><div class="splitcontentleft">
  <div class="start-date attribute"><div class="label">Start date:</div><div class="value">2026-10-01</div></div>
  <div class="due-date attribute"><div class="label">Due date:</div><div class="value">2026-10-20</div></div>
  <div class="progress attribute"><div class="label">% Done:</div><div class="value"><table class="progress"></table><p class="percent">0%</p></div></div>
  <div class="estimated-hours attribute"><div class="label">Estimated time:</div><div class="value">1 h</div></div>
 </div></div>
 <div class="splitcontent"><div class="splitcontentleft">
  <div class="cf_2 attribute"><div class="label">Searchable field:</div><div class="value">x</div></div>
 </div></div>
</div>`;

const DESC = `<hr />
<div class="description"><div class="contextual"></div><p><strong>Description</strong></p>
 <div id="issue_description_wiki" class="wiki"><p>Body <a href="/x">link</a></p></div></div>`;

const FULL = `<div class="cf_5 attribute"><hr /><p><strong>Long text</strong></p><div class="value"><div class="wiki"><p>long</p></div></div></div>`;

function body({ desc = true, layout = false } = {}) {
  const head = `<div class="avatar-with-child"><img class="gravatar" alt="old"></div>
   <div data-controller="sticky-issue-header"><div class="subject"><div><h3>Cannot print recipes</h3></div></div>
   <div id="sticky-issue-header" class="issue"><span class="subject">Cannot print recipes</span></div></div>
   <p class="author">Added by x.</p>`;
  const rest = (desc ? DESC : '') + FULL + '<span class="rf-ie-fw-end" hidden></span>';
  const top = '<div class="contextual"><a class="icon icon-edit" href="/issues/1/edit">Edit</a></div><h2 class="inline-block">Bug #1</h2><span class="badge badge-status-open">open</span>';
  const tail = `<div id="history" class="journals"><div class="tabs"><ul>
   <li><a id="tab-history" href="/issues/1?tab=history">History</a></li>
   <li><a id="tab-notes" class="selected" href="/issues/1?tab=notes">Notes</a></li></ul></div>
   <div class="tab-content" id="tab-content-history"><div id="change-10" class="journal has-notes">old</div></div></div>
   <div id="update" style="display:none;"><form id="issue-form"><div id="all_attributes"><p>old form</p></div>
   <input type="hidden" name="issue[lock_version]" id="issue_lock_version" value="3"></form></div>`;
  if (layout) {
    return `<div id="content">${top}<div class="issue tracker-1 status-1 priority-4 details rfs-il rf-meta"><div class="rfs-il-main">${head}${rest}</div><aside class="rfs-il-aside">${ATTRS}</aside></div>${tail}</div>`;
  }
  return `<div id="content">${top}<div class="issue tracker-1 status-1 priority-4 details rf-meta">${head}${ATTRS}${rest}</div>${tail}</div>`;
}

async function page(handler, { desc, layout, detail, extraHead = '', before } = {}) {
  const html = `<!doctype html><head><meta name="csrf-token" content="tok">${extraHead}</head><body>${body({ desc, layout })}</body>`;
  const dom = new JSDOM(html, { url: 'http://localhost/issues/1', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts }, calls.length)); };
  w.RedmineFriendlyInlineEdit = { url: '/friendly/issues/__ID__/inline/__FIELD__', i18n: I18N,
    detail: Object.assign({ issueId: 1, editable: ALL, reverseComments: false }, detail || {}) };
  if (before) before(w);
  w.eval(CORE);
  w.eval(DETAIL);
  await ready(w);
  return { w, d: w.document, calls };
}
const ready = (w) => new Promise((r) => (w.document.readyState === 'loading' ? w.document.addEventListener('DOMContentLoaded', () => r()) : r()));
const dbl = (w, el) => el.dispatchEvent(new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
const key = (w, el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const val = (d, cls) => d.querySelector(`.attributes .attribute.${cls} .value`);
const ALL = ['subject', 'description', 'status_id', 'priority_id', 'assigned_to_id', 'category_id', 'fixed_version_id',
  'start_date', 'due_date', 'done_ratio', 'cf_2', 'cf_5'];
const prio = { field: 'priority_id', editable: true, value: '4', lock_version: 3, options: [{ value: '4', label: 'Normal' }, { value: '5', label: 'High' }] };

test('dblclick on priority value begins priority_id with context=detail', async () => {
  const { w, d, calls } = await page(() => res(200, prio));
  dbl(w, val(d, 'priority'));
  await ticks();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/friendly/issues/1/inline/priority_id?context=detail');
  assert.equal(calls[0].opts.method, 'GET');
  const box = val(d, 'priority').querySelector('.rf-ie-box.rf-ie-flow');
  assert.ok(box, 'flow editor box in the value');
  assert.equal(box.querySelector('select').getAttribute('aria-label'), 'Priority');
});

test('targets get tabindex and rf-ie-target with the mapped field', async () => {
  const { d } = await page(() => res(200, prio));
  const map = { status: 'status_id', priority: 'priority_id', 'assigned-to': 'assigned_to_id', category: 'category_id',
    'fixed-version': 'fixed_version_id', 'start-date': 'start_date', 'due-date': 'due_date', progress: 'done_ratio', cf_2: 'cf_2' };
  for (const [cls, field] of Object.entries(map)) {
    const v = val(d, cls);
    assert.ok(v.classList.contains('rf-ie-target'), cls);
    assert.equal(v.getAttribute('tabindex'), '0', cls);
    assert.equal(v.getAttribute('data-rf-ie-field'), field, cls);
  }
  assert.equal(val(d, 'estimated-hours').classList.contains('rf-ie-target'), false);
  assert.equal(d.querySelector('div.subject h3').getAttribute('data-rf-ie-field'), 'subject');
  assert.equal(d.querySelector('#sticky-issue-header .subject').classList.contains('rf-ie-target'), false);
  assert.equal(d.querySelector('#issue_description_wiki').getAttribute('data-rf-ie-field'), 'description');
  assert.equal(d.querySelector('div.cf_5.attribute > .value').getAttribute('data-rf-ie-field'), 'cf_5');
});

test('only fields in the editable list become targets', async () => {
  const { w, d, calls } = await page(() => res(200, prio), { detail: { editable: ['status_id', 'cf_5'] } });
  assert.ok(val(d, 'status').classList.contains('rf-ie-target'));
  assert.equal(d.querySelector('div.cf_5.attribute > .value').getAttribute('data-rf-ie-field'), 'cf_5');
  for (const cls of ['priority', 'assigned-to', 'category', 'fixed-version', 'start-date', 'due-date', 'progress', 'cf_2']) {
    assert.equal(val(d, cls).classList.contains('rf-ie-target'), false, cls);
    assert.equal(val(d, cls).hasAttribute('tabindex'), false, cls);
  }
  assert.equal(d.querySelector('div.subject h3').classList.contains('rf-ie-target'), false);
  assert.equal(d.querySelector('#issue_description_wiki').classList.contains('rf-ie-target'), false);
  dbl(w, val(d, 'priority'));
  await ticks();
  assert.equal(calls.length, 0);
});

test('empty editable list marks nothing and shows no description placeholder', async () => {
  const { d } = await page(() => res(200, prio), { desc: false, detail: { editable: [] } });
  assert.equal(d.querySelector('.rf-ie-target'), null);
  assert.equal(d.querySelector('[tabindex]'), null);
  assert.equal(d.querySelector('.rf-ie-desc-add'), null);
});

test('full-width custom field under rfs-il-main is a target too', async () => {
  const { d } = await page(() => res(200, prio), { layout: true });
  assert.equal(d.querySelector('.rfs-il-main > div.cf_5.attribute > .value').getAttribute('data-rf-ie-field'), 'cf_5');
  assert.equal(val(d, 'priority').getAttribute('data-rf-ie-field'), 'priority_id');
});

test('dblclick on a link inside a value does not begin', async () => {
  const { w, d, calls } = await page(() => res(200, prio));
  dbl(w, val(d, 'assigned-to').querySelector('a'));
  dbl(w, d.querySelector('#issue_description_wiki a'));
  await ticks();
  assert.equal(calls.length, 0);
});

test('Enter on a focused target begins; other keys do not', async () => {
  const { w, d, calls } = await page(() => res(200, prio));
  key(w, val(d, 'status'), 'a');
  const ev = new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  val(d, 'priority').dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  await ticks();
  assert.deepEqual(calls.map((c) => c.url), ['/friendly/issues/1/inline/priority_id?context=detail']);
});

test('dblclick on subject h3 begins subject; Escape restores the original content', async () => {
  const subj = { field: 'subject', editable: true, value: 'Cannot print recipes', lock_version: 3, required: true };
  const { w, d, calls } = await page(() => res(200, subj));
  const h3 = d.querySelector('div.subject h3');
  dbl(w, h3);
  await ticks();
  assert.equal(calls[0].url, '/friendly/issues/1/inline/subject?context=detail');
  const input = h3.querySelector('.rf-ie-input');
  assert.ok(input);
  assert.ok(h3.classList.contains('rf-ie-editing'));
  key(w, input, 'Escape');
  assert.equal(h3.querySelector('.rf-ie-box'), null);
  assert.equal(h3.classList.contains('rf-ie-editing'), false);
  assert.equal(h3.textContent, 'Cannot print recipes');
});

test('dirty open editor asks before another begin; declining keeps it', async () => {
  const { w, d, calls } = await page(() => res(200, prio));
  let asked = 0;
  w.RfInlineEdit.isDirty = () => true;
  w.confirm = () => { asked++; return false; };
  dbl(w, val(d, 'priority'));
  await ticks();
  assert.equal(asked, 1);
  assert.equal(calls.length, 0);
  w.confirm = () => true;
  dbl(w, val(d, 'priority'));
  await ticks();
  assert.equal(calls.length, 1);
});

test('placeholder when description is missing and editable; it begins description', async () => {
  const { w, d, calls } = await page(() => res(200, { field: 'description', editable: false }), { desc: false });
  const ph = d.querySelector('.rf-ie-desc-add');
  assert.ok(ph);
  assert.equal(ph.textContent, 'ADD DESC');
  assert.equal(ph.previousElementSibling, d.querySelector('.attributes'));
  assert.equal(ph.getAttribute('data-rf-ie-field'), 'description');
  assert.equal(ph.getAttribute('tabindex'), '0');
  dbl(w, ph);
  await ticks();
  assert.equal(calls[0].url, '/friendly/issues/1/inline/description?context=detail');
});

test('placeholder goes into rfs-il-main when the issue layout is on', async () => {
  const { d } = await page(() => res(200, prio), { desc: false, layout: true });
  const ph = d.querySelector('.rf-ie-desc-add');
  assert.ok(ph);
  assert.equal(ph.parentNode.className, 'rfs-il-main');
  assert.equal(ph.previousElementSibling.className, 'author');
});

test('no placeholder when description is not editable or already present', async () => {
  assert.equal((await page(() => res(200, prio), { desc: false, detail: { editable: ALL.filter((f) => f !== 'description') } })).d.querySelector('.rf-ie-desc-add'), null);
  assert.equal((await page(() => res(200, prio))).d.querySelector('.rf-ie-desc-add'), null);
});

test('no binding when a dynamic_edit script tag exists', async () => {
  const { w, d, calls } = await page(() => res(200, prio), { extraHead: '<script src="/plugin_assets/redmine_issue_dynamic_edit/javascripts/issue_dynamic_edit.js"></script>' });
  assert.equal(d.querySelector('.rf-ie-target'), null);
  dbl(w, val(d, 'priority'));
  await ticks();
  assert.equal(calls.length, 0);
});

test('no binding when dynamic_edit globals or fields exist', async () => {
  assert.equal((await page(() => res(200, prio), { before: (w) => { w._CONF_LISTENER_TYPE_VALUE = 'dblclick'; } })).d.querySelector('.rf-ie-target'), null);
  assert.equal((await page(() => res(200, prio), { before: (w) => { const s = w.document.createElement('span'); s.className = 'dynamicEditField'; w.document.body.appendChild(s); } })).d.querySelector('.rf-ie-target'), null);
});

test('no binding without detail config', async () => {
  const dom = new JSDOM(`<!doctype html><body>${body()}</body>`, { url: 'http://localhost/issues/1', runScripts: 'outside-only' });
  const w = dom.window;
  w.fetch = () => Promise.reject(new Error('x'));
  w.RedmineFriendlyInlineEdit = { url: '/x', i18n: I18N };
  w.eval(CORE);
  w.eval(DETAIL);
  await ready(w);
  assert.equal(w.document.querySelector('.rf-ie-target'), null);
});

const NEW_ATTRS = `<div class="attributes"><div class="splitcontent"><div class="splitcontentleft">
  <div class="status attribute"><div class="label">Status:</div><div class="value">Closed</div></div>
  <div class="category attribute"><div class="label">Category:</div><div class="value">-</div></div>
 </div></div><form class="friendly-pin-toggle"></form></div>`;
const NEW_DESC = `<div class="description" data-controller="quote-reply"><div class="contextual"></div><p><strong>Description</strong></p>
 <div id="issue_description_wiki" class="wiki"><p>New body</p></div></div>`;
const NEW_FULL = `<div class="cf_5 attribute"><hr /><p><strong>Long text</strong></p><div class="value"><div class="wiki"><p>new long</p></div></div></div>`;
function frags(over = {}) {
  return Object.assign({ attributes: NEW_ATTRS, subject: '<div><h3>New &amp; subject</h3></div>', sticky_subject: 'New &amp; subject',
    description: NEW_DESC, full_width_cf: NEW_FULL, issue_classes: 'issue tracker-1 status-5 priority-4 closed',
    badge: '<span class="badge badge-status-closed">closed</span>', avatars: '<img class="gravatar" alt="new">',
    journal: '<div id="change-11" class="journal has-details">new</div>', form: '<p>new form</p>' }, over);
}
function emit(w, detail, extra = {}) {
  w.document.dispatchEvent(new w.CustomEvent('rf:issue-updated', { detail: Object.assign({ issueId: '1', field: 'status_id', lock_version: 7, conflict: false, detail }, extra) }));
}
function stubs(w) {
  const log = { history: [], forms: [], reloads: [] };
  w.showIssueHistory = (tab, url) => log.history.push([tab, url]);
  w.replaceIssueFormWith = (html) => { log.forms.push(html); };
  w.RfInlineEdit.reload = (u) => log.reloads.push(u || null);
  return log;
}

test('status change replaces attributes and keeps aside parent', async () => {
  const { w, d } = await page(() => res(200, prio), { layout: true });
  stubs(w);
  emit(w, frags());
  const attrs = d.querySelectorAll('.issue.details .attributes');
  assert.equal(attrs.length, 1);
  assert.equal(attrs[0].parentNode.className, 'rfs-il-aside');
  assert.equal(val(d, 'status').textContent, 'Closed');
  assert.equal(val(d, 'priority'), null);
  assert.equal(d.querySelector('.attributes form.friendly-pin-toggle'), null);
  assert.equal(val(d, 'status').getAttribute('data-rf-ie-field'), 'status_id');
});

test('root classes reconciled, rfs-il kept', async () => {
  const { w, d } = await page(() => res(200, prio), { layout: true });
  stubs(w);
  emit(w, frags());
  const cls = d.querySelector('#content > .issue.details').className.split(/\s+/).sort();
  assert.deepEqual(cls, ['closed', 'details', 'issue', 'priority-4', 'rf-meta', 'rfs-il', 'status-5', 'tracker-1']);
});

test('journal appended and notes tab filter re-applied', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  emit(w, frags());
  const ids = [...d.querySelectorAll('#tab-content-history > .journal')].map((j) => j.id);
  assert.deepEqual(ids, ['change-10', 'change-11']);
  assert.deepEqual(log.history, [['notes', 'http://localhost/issues/1?tab=notes']]);
  emit(w, frags());
  assert.equal(d.querySelectorAll('#change-11').length, 1);
});

test('journal is prepended with reverse comments; no filter call for non-history tabs', async () => {
  const { w, d } = await page(() => res(200, prio), { detail: { reverseComments: true } });
  const log = stubs(w);
  const sel = d.querySelector('#tab-notes');
  sel.id = 'tab-time_entries';
  emit(w, frags());
  assert.deepEqual([...d.querySelectorAll('#tab-content-history > .journal')].map((j) => j.id), ['change-11', 'change-10']);
  assert.deepEqual(log.history, []);
});

test('description null -> placeholder; string -> block replaces placeholder', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  emit(w, frags({ description: null }));
  assert.equal(d.querySelector('div.description'), null);
  const ph = d.querySelector('.rf-ie-desc-add');
  assert.ok(ph);
  assert.equal(ph.getAttribute('data-rf-ie-field'), 'description');
  assert.equal(ph.previousElementSibling.tagName, 'HR');
  assert.equal(d.querySelectorAll('.issue.details > hr').length, 1);
  emit(w, frags());
  assert.equal(d.querySelector('.rf-ie-desc-add'), null);
  assert.equal(d.querySelector('#issue_description_wiki').textContent.trim(), 'New body');
  assert.equal(d.querySelector('#issue_description_wiki').getAttribute('data-rf-ie-field'), 'description');
  assert.equal(d.querySelector('div.description').previousElementSibling.tagName, 'HR');
  assert.equal(d.querySelectorAll('.issue.details > hr').length, 1);
});

test('description string replaces the initial placeholder and gets one hr', async () => {
  const { w, d } = await page(() => res(200, prio), { desc: false });
  stubs(w);
  emit(w, frags());
  assert.equal(d.querySelector('.rf-ie-desc-add'), null);
  const desc = d.querySelector('div.description');
  assert.equal(desc.previousElementSibling.tagName, 'HR');
  assert.equal(desc.previousElementSibling.previousElementSibling, d.querySelector('.attributes'));
});

test('description null without edit permission removes the block and its hr', async () => {
  const { w, d } = await page(() => res(200, prio), { detail: { editable: ALL.filter((f) => f !== 'description') } });
  stubs(w);
  emit(w, frags({ description: null }));
  assert.equal(d.querySelector('div.description'), null);
  assert.equal(d.querySelector('.rf-ie-desc-add'), null);
  assert.equal(d.querySelectorAll('.issue.details > hr').length, 0);
});

test('full-width cf replaced before marker', async () => {
  const { w, d } = await page(() => res(200, prio), { layout: true });
  stubs(w);
  emit(w, frags({ full_width_cf: NEW_FULL + NEW_FULL.replace(/cf_5/g, 'cf_6') }));
  const fw = [...d.querySelectorAll('.issue.details div.attribute[class*="cf_"]')].filter((e) => !e.closest('.attributes'));
  assert.deepEqual(fw.map((e) => e.className), ['cf_5 attribute', 'cf_6 attribute']);
  assert.equal(fw[1].nextElementSibling.className, 'rf-ie-fw-end');
  assert.equal(fw[0].querySelector('.value').textContent, 'new long');
  assert.equal(fw[0].querySelector('.value').getAttribute('data-rf-ie-field'), 'cf_5');
  emit(w, frags({ full_width_cf: '' }));
  assert.equal([...d.querySelectorAll('.issue.details div.attribute[class*="cf_"]')].filter((e) => !e.closest('.attributes')).length, 0);
  emit(w, frags());
  assert.equal(d.querySelector('.rf-ie-fw-end').previousElementSibling.className, 'cf_5 attribute');
});

test('subject, sticky subject, avatars and badge updated', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  emit(w, frags());
  assert.equal(d.querySelector('div.subject h3').textContent, 'New & subject');
  assert.equal(d.querySelector('div.subject h3').getAttribute('data-rf-ie-field'), 'subject');
  assert.equal(d.querySelector('#sticky-issue-header .subject').textContent, 'New & subject');
  assert.equal(d.querySelector('.avatar-with-child img').alt, 'new');
  assert.equal(d.querySelectorAll('#content .badge').length, 1);
  assert.equal(d.querySelector('h2').nextElementSibling.className, 'badge badge-status-closed');
});

test('editable list from the PATCH detail updates marking on re-scan', async () => {
  const { w, d } = await page(() => res(200, prio), { desc: false });
  stubs(w);
  assert.ok(d.querySelector('.rf-ie-desc-add'));
  emit(w, frags({ editable: ['category_id'], description: null }));
  assert.equal(val(d, 'status').classList.contains('rf-ie-target'), false);
  assert.equal(val(d, 'status').hasAttribute('tabindex'), false);
  assert.equal(val(d, 'category').getAttribute('data-rf-ie-field'), 'category_id');
  assert.equal(d.querySelector('div.subject h3').classList.contains('rf-ie-target'), false);
  assert.equal(d.querySelector('div.cf_5.attribute > .value').classList.contains('rf-ie-target'), false);
  assert.equal(d.querySelector('.rf-ie-desc-add'), null);
  emit(w, frags({ editable: ['status_id', 'description'], description: null }));
  assert.equal(val(d, 'status').getAttribute('data-rf-ie-field'), 'status_id');
  assert.equal(val(d, 'category').classList.contains('rf-ie-target'), false);
  assert.ok(d.querySelector('.rf-ie-desc-add'));
});

test('rf:issue-detail-updated dispatched once with the root', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  const got = [];
  d.addEventListener('rf:issue-detail-updated', (e) => got.push(e.detail));
  emit(w, frags());
  emit(w, frags(), { issueId: '2' });
  assert.equal(got.length, 1);
  assert.equal(got[0].issueId, '1');
  assert.equal(got[0].root, d.querySelector('.issue.details'));
});

test('form closed -> #all_attributes refreshed and lock updated', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  emit(w, frags());
  assert.deepEqual(log.forms, []);
  assert.equal(d.getElementById('all_attributes').innerHTML, '<p>new form</p>');
  assert.equal(d.getElementById('issue_lock_version').value, '7');
  assert.equal(d.getElementById('update').hasAttribute('data-rf-stale'), false);
});

test('form open (body.rf-editing) -> not called, lock unchanged', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  d.body.classList.add('rf-editing');
  emit(w, frags());
  assert.deepEqual(log.forms, []);
  assert.equal(d.getElementById('all_attributes').innerHTML, '<p>old form</p>');
  assert.equal(d.getElementById('issue_lock_version').value, '3');
});

test('form shown by core (display block, rendered) -> not replaced', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  const u = d.getElementById('update');
  u.style.display = 'block';
  u.getClientRects = () => [{}];
  emit(w, frags());
  assert.equal(d.getElementById('all_attributes').innerHTML, '<p>old form</p>');
  assert.equal(d.getElementById('issue_lock_version').value, '3');
});

test('editor without CKEditor instance marks the form stale; edit click reloads', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  w.CKEDITOR = { instances: {} };
  emit(w, frags({ form: '<textarea id="issue_description" class="wiki-edit"></textarea>' }));
  assert.equal(d.getElementById('update').getAttribute('data-rf-stale'), '1');
  const a = d.querySelector('#content .contextual a.icon-edit');
  const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
  a.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual(log.reloads, ['http://localhost/issues/1/edit']);
});

test('edit click is untouched when the form is not stale', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  w.CKEDITOR = { instances: { issue_description: {} } };
  emit(w, frags({ form: '<textarea id="issue_description" class="wiki-edit"></textarea>' }));
  const a = d.querySelector('#content .contextual a.icon-edit');
  let seen = null;
  a.addEventListener('click', (e) => { seen = e.defaultPrevented; e.preventDefault(); });
  a.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(seen, false);
  assert.deepEqual(log.reloads, []);
});

test('detail null after a save reloads the page', async () => {
  const { w } = await page(() => res(200, prio));
  const log = stubs(w);
  emit(w, null);
  assert.deepEqual(log.reloads, [null]);
  emit(w, undefined);
  assert.deepEqual(log.reloads, [null]);
});

test('PATCH response detail flows through the core event into the page', async () => {
  const { w, d } = await page((r) => (r.opts.method === 'GET' ? res(200, prio)
    : res(200, { field: 'priority_id', value: '5', lock_version: 4, detail: frags() })));
  stubs(w);
  dbl(w, val(d, 'priority'));
  await ticks();
  const sel = val(d, 'priority').querySelector('select');
  sel.value = '5';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  await ticks();
  assert.equal(val(d, 'status').textContent, 'Closed');
  assert.equal(d.getElementById('issue_lock_version').value, '4');
});

test('PATCH network error restores the original value visibly', async () => {
  const { w, d } = await page((r) => (r.opts.method === 'GET' ? res(200, prio) : Promise.reject(new Error('net'))));
  stubs(w);
  const v = val(d, 'priority');
  dbl(w, v);
  await ticks();
  const sel = v.querySelector('select');
  sel.value = '5';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  await ticks();
  assert.equal(v.querySelector('.rf-ie-box'), null);
  assert.equal(v.classList.contains('rf-ie-editing'), false);
  assert.equal(v.hasAttribute('aria-busy'), false);
  assert.equal(v.textContent.trim(), 'Normal');
  assert.equal(d.getElementById('issue_lock_version').value, '3');
});

test('an open editor block is not replaced on a kept conflict', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  d.querySelector('#issue_description_wiki').classList.add('rf-ie-editing');
  emit(w, frags(), { conflict: true });
  assert.ok(d.querySelector('#issue_description_wiki.rf-ie-editing'));
  assert.equal(val(d, 'status').textContent, 'Closed');
});

test('discard confirm uses the generic text', async () => {
  const { w, d } = await page(() => res(200, prio));
  const msgs = [];
  w.RfInlineEdit.isDirty = () => true;
  w.confirm = (m) => { msgs.push(m); return false; };
  dbl(w, val(d, 'priority'));
  assert.deepEqual(msgs, ['DISCARD ANY']);
});

test('dynamic_edit global defined after load also blocks init', async () => {
  const dom = new JSDOM(`<!doctype html><body>${body()}</body>`, { url: 'http://localhost/issues/1', runScripts: 'outside-only' });
  const w = dom.window;
  Object.defineProperty(w.document, 'readyState', { configurable: true, get: () => 'loading' });
  w.fetch = () => Promise.reject(new Error('x'));
  w.RedmineFriendlyInlineEdit = { url: '/x', i18n: I18N, detail: { issueId: 1, editable: ALL } };
  w.eval(CORE);
  w.eval(DETAIL);
  w._CONF_LISTENER_TYPE_VALUE = 'dblclick';
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  assert.equal(w.document.querySelector('.rf-ie-target'), null);
});

test('hidden form refresh does not use core replaceIssueFormWith and takes server values', async () => {
  const { w, d } = await page(() => res(200, prio));
  const log = stubs(w);
  d.getElementById('all_attributes').innerHTML = '<select id="issue_status_id" name="issue[status_id]"><option value="1" selected>New</option><option value="5">Closed</option></select>';
  const html = '<select id="issue_status_id" name="issue[status_id]"><option value="1">New</option><option value="5" selected>Closed</option></select><script>window.rfFormRan = (window.rfFormRan || 0) + 1;</script>';
  emit(w, frags({ form: html }));
  assert.deepEqual(log.forms, []);
  assert.equal(d.getElementById('issue_status_id').value, '5');
  assert.equal(d.querySelectorAll('#all_attributes #issue_status_id').length, 1);
  assert.equal(w.rfFormRan, 1);
  assert.equal(d.getElementById('issue_lock_version').value, '7');
});

test('hidden form refresh goes through jQuery when present', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  const seen = [];
  w.jQuery = (el) => ({ empty() { seen.push(['empty', el.id]); el.innerHTML = ''; return this; }, append(h) { seen.push(['append', h]); el.innerHTML = h; return this; } });
  emit(w, frags());
  assert.deepEqual(seen, [['empty', 'all_attributes'], ['append', '<p>new form</p>']]);
});

test('detail null on a conflict with a dirty editor does not reload', async () => {
  const { w } = await page(() => res(200, prio));
  const log = stubs(w);
  w.RfInlineEdit.isDirty = () => true;
  emit(w, null, { conflict: true });
  assert.deepEqual(log.reloads, []);
  emit(w, null);
  assert.deepEqual(log.reloads, [null]);
});

test('missing issue_classes leaves root classes alone', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  emit(w, frags({ issue_classes: '' }));
  assert.equal(d.querySelector('#content > .issue.details').className, 'issue tracker-1 status-1 priority-4 details rf-meta');
});

test('default reload navigates to a url without reloading after it', async () => {
  const { w } = await page(() => res(200, prio));
  const R = w.RfInlineEdit;
  const calls = [];
  const loc = { assign: (u) => calls.push(['assign', u]), reload: () => calls.push(['reload']) };
  const fn = new w.Function('loc', 'R', 'var window = { location: loc }; return (' + R.reload.toString() + ');');
  const reload = fn(loc, R);
  reload('/issues/1/edit');
  reload();
  assert.deepEqual(calls, [['assign', '/issues/1/edit'], ['reload']]);
});

test('hidden form refresh destroys CKEditor 5 editors and does not mark stale', async () => {
  const { w, d } = await page(() => res(200, prio));
  stubs(w);
  const all = d.getElementById('all_attributes');
  all.innerHTML = '<textarea id="issue_description" class="wiki-edit"></textarea>';
  const destroyed = [];
  const instances = new Map([['issue_description', { sourceElement: all.firstChild, getData: () => 'a', _redmineInitialData: 'a' }]]);
  w.RedmineCKEditor = { instances, destroy(id) { destroyed.push(id); instances.delete(id); return Promise.resolve(); } };
  emit(w, frags({ form: '<textarea id="issue_description" class="wiki-edit"></textarea>' }));
  assert.deepEqual(destroyed, ['issue_description']);
  assert.ok(d.querySelector('#all_attributes textarea#issue_description'));
  assert.equal(d.getElementById('update').hasAttribute('data-rf-stale'), false);
});

function spyBegin(w) {
  const seen = [];
  const orig = w.RfInlineEdit.begin;
  w.RfInlineEdit.begin = (ctx) => { seen.push(ctx); return orig(ctx); };
  return seen;
}

test('description edit passes the rendered host height as editorHeight (min 100)', async () => {
  const { w, d } = await page(() => res(200, prio));
  const seen = spyBegin(w);
  const host = d.getElementById('issue_description_wiki');
  Object.defineProperty(host, 'offsetHeight', { configurable: true, value: 340 });
  dbl(w, host);
  await ticks();
  assert.equal(seen[0].editorHeight, 340);
  seen.length = 0;
  w.RfInlineEdit.cancelOpen();
  await ticks();
  Object.defineProperty(host, 'offsetHeight', { configurable: true, value: 40 });
  dbl(w, host);
  await ticks();
  assert.equal(seen[0].editorHeight, 100);
});

test('empty description placeholder passes editorHeight 100', async () => {
  const { w, d } = await page(() => res(200, prio), { desc: false });
  const seen = spyBegin(w);
  const ph = d.querySelector('.rf-ie-desc-add');
  Object.defineProperty(ph, 'offsetHeight', { configurable: true, value: 300 });
  dbl(w, ph);
  await ticks();
  assert.equal(seen[0].editorHeight, 100);
});
