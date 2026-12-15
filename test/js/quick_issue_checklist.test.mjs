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
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_support.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));
const ticks = async (n = 6) => { for (let i = 0; i < n; i++) await tick(); };
const json = (status, body) => ({ ok: status < 300, status, text: () => Promise.resolve(JSON.stringify(body)) });
const CFG = {
  currentUserId: 1, afterCreate: 'stay', features: { popup: true },
  urls: { bootstrap: '/b', create: '/c', draft: '/d', newIssue: '/issues/new' },
  i18n: { title: 'T', subject: 'S', project: 'P', tracker: 'Tr', description: 'D', checklist: 'CL', checklistHint: 'H',
    more: 'M', assignee: 'A', unassigned: 'U', fullForm: 'F', create: 'C', cancel: 'X', error: 'E', created: 'OK' }
};
const boot = (pid, editable, extra = {}) => ({ projects: [{ id: 1, name: 'One' }, { id: 2, name: 'Two' }],
  trackers: [{ id: 3, name: 'Bug' }], assignable_users: [], defaults: { tracker_id: 3 },
  selected_project_id: pid, checklist_editable: editable, ...extra });

function page(handler) {
  const dom = new JSDOM('<!doctype html><head><meta name="csrf-token" content="tok"></head><body><a class="rf-new-issue" href="/issues/new">+</a></body>',
    { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts }, calls.length)); };
  w.RedmineFriendlySupportConfig = CFG;
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const open = async () => { w.document.querySelector('a.rf-new-issue').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await ticks(); };
  return { w, d: w.document, calls, open };
}
const field = (d) => d.getElementById('rf-qi-checklist-field');
const body = (call) => new URLSearchParams(String(call.opts.body));

test('checklist field follows bootstrap checklist_editable', async () => {
  const { d, open } = page(() => json(200, boot(1, true)));
  await open();
  assert.equal(field(d).hidden, false);
});

test('hidden when the project does not allow checklists', async () => {
  const { d, open } = page(() => json(200, boot(1, false)));
  await open();
  assert.equal(field(d).hidden, true);
});

test('fallback project selection refetches bootstrap for that project', async () => {
  const { d, calls, open } = page(({ url }) => json(200, url === '/b' ? boot(null, false) : boot(1, true)));
  await open();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, '/b?project_id=1');
  assert.equal(field(d).hidden, false);
});

test('stale bootstrap response is ignored', async () => {
  const resolvers = [];
  const { w, d, open } = page(() => new Promise((r) => resolvers.push(r)));
  await open();
  resolvers[0](json(200, boot(1, true)));
  await ticks();
  const sel = d.getElementById('rf-qi-project');
  sel.value = '2'; sel.dispatchEvent(new w.Event('change'));
  sel.value = '1'; sel.dispatchEvent(new w.Event('change'));
  resolvers[2](json(200, boot(1, true)));
  await ticks();
  resolvers[1](json(200, boot(2, false)));
  await ticks();
  assert.equal(field(d).hidden, false);
});

test('create sends friendly_checklist[text], blocks double submit, clears after stay', async () => {
  let resolveCreate;
  const { d, calls, open } = page(({ url }) => (url === '/c' ? new Promise((r) => { resolveCreate = r; }) : json(200, boot(1, true))));
  await open();
  d.getElementById('rf-qi-subject').value = 'Subj';
  d.getElementById('rf-qi-checklist').value = 'a\nb';
  d.getElementById('rf-qi-checklist').style.height = '57px';
  d.getElementById('rf-qi-create').click();
  d.getElementById('rf-qi-create').click();
  const creates = calls.filter((c) => c.url === '/c');
  assert.equal(creates.length, 1);
  assert.equal(body(creates[0]).get('friendly_checklist[text]'), 'a\nb');
  resolveCreate(json(200, { ok: true, id: 9, issue_url: '/issues/9' }));
  await ticks();
  assert.equal(d.getElementById('rf-qi-checklist').value, '');
  assert.equal(d.getElementById('rf-qi-checklist').style.height, '');
  assert.equal(d.getElementById('rf-qi-create').disabled, false);
});

test('hidden checklist is not sent; draft carries checklist_text', async () => {
  const { w, d, calls, open } = page(({ url }) => (url === '/d' ? json(200, {}) : url === '/c' ? json(200, { ok: true, id: 1 }) : json(200, boot(1, false))));
  await open();
  d.getElementById('rf-qi-checklist').value = 'ignored';
  d.getElementById('rf-qi-create').click();
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/c')).has('friendly_checklist[text]'), false);
  field(d).hidden = false;
  d.getElementById('rf-qi-checklist').value = 'ignored';
  d.getElementById('rf-qi-full-form').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/d')).get('checklist_text'), 'ignored');
});

test('422 on checklist shows message in its slot', async () => {
  const { d, open } = page(({ url }) => (url === '/c' ? json(422, { ok: false, field_errors: { friendly_checklist: ['too long'] } }) : json(200, boot(1, true))));
  await open();
  d.getElementById('rf-qi-checklist').value = 'x';
  d.getElementById('rf-qi-create').click();
  await ticks();
  const err = d.getElementById('rf-qi-error-friendly_checklist');
  assert.equal(err.hidden, false);
  assert.equal(err.textContent, 'too long');
});

test('checklist input starts as one row and grows with content', async () => {
  const { w, d, open } = page(() => json(200, boot(1, true)));
  await open();
  const input = d.getElementById('rf-qi-checklist');
  assert.equal(input.getAttribute('rows'), '1');
  Object.defineProperty(input, 'scrollHeight', { configurable: true, value: 57 });
  input.value = 'a\nb';
  input.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(input.style.height, '57px');
});
