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
const BASE = {
  currentUserId: 1, afterCreate: 'stay', features: { popup: true },
  urls: { bootstrap: '/b', create: '/c', draft: '/d', newIssue: '/issues/new' },
  i18n: { title: 'T', subject: 'S', project: 'P', tracker: 'Tr', description: 'D', checklist: 'CL', checklistHint: 'H',
    more: 'M', assignee: 'A', unassigned: 'U', fullForm: 'F', create: 'C', cancel: 'X', error: 'E', created: 'OK',
    noProjects: 'NP', kindIssue: 'KI', kindPersonal: 'KP', plannedDate: 'PD', dueDate: 'DD',
    createdPersonal: 'OKP', openMyWork: 'MW' }
};
const PERSONAL = { url: '/my-work/tasks', listUrl: '/my-work/all', inboxUrl: '/my-work/inbox' };
const RECURRENCE = {
  modes: [{ id: 'none', name: 'No' }, { id: 'weekly', name: 'Weekly' }, { id: 'custom', name: 'Custom' }],
  units: [{ id: 'days', name: 'd' }, { id: 'weeks', name: 'w' }],
  i18n: { repeat: 'Repeat', every: 'every' }
};
const boot = (extra = {}) => ({ projects: [{ id: 1, name: 'One' }], trackers: [{ id: 3, name: 'Bug' }],
  assignable_users: [], defaults: { tracker_id: 3 }, selected_project_id: 1, checklist_editable: true, ...extra });

function page(cfg, handler, bodyClass = '') {
  const dom = new JSDOM(`<!doctype html><head><meta name="csrf-token" content="tok"></head><body class="${bodyClass}"><a class="rf-new-issue" href="/issues/new">+</a></body>`,
    { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  w.fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve(handler({ url, opts })); };
  w.RedmineFriendlySupportConfig = { ...BASE, ...cfg };
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const open = async () => { w.document.querySelector('a.rf-new-issue').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await ticks(); };
  return { w, d: w.document, calls, open };
}
const body = (call) => new URLSearchParams(String(call.opts.body));
const modal = (d) => d.querySelector('.rf-qi-modal');
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

test('without companions the popup has no kind toggle, dates or recurrence', async () => {
  const { d, open } = page({}, () => json(200, boot()));
  await open();
  assert.equal(d.getElementById('rf-qi-kind'), null);
  assert.equal(d.getElementById('rf-qi-planned-date'), null);
  assert.equal(d.getElementById('rf-qi-recurrence-mode'), null);
});

test('kind toggle switches mode class and pressed state', async () => {
  const { w, d, open } = page({ personalTask: PERSONAL }, () => json(200, boot()));
  await open();
  assert.equal(modal(d).classList.contains('rf-qi-mode-personal'), false);
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  assert.equal(modal(d).classList.contains('rf-qi-mode-personal'), true);
  assert.equal(d.querySelector('[data-rf-qi-kind="personal"]').getAttribute('aria-pressed'), 'true');
  assert.equal(d.querySelector('[data-rf-qi-kind="issue"]').getAttribute('aria-pressed'), 'false');
});

test('my work page defaults to personal kind', async () => {
  const { d, open } = page({ personalTask: PERSONAL }, () => json(200, boot()), 'controller-my_work action-show');
  await open();
  assert.equal(modal(d).classList.contains('rf-qi-mode-personal'), true);
});

test('personal submit posts task fields to my work and skips issue create', async () => {
  const { w, d, calls, open } = page({ personalTask: PERSONAL },
    ({ url }) => json(200, url === '/b' ? boot() : { ok: true, item: { id: 9 } }));
  await open();
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  d.getElementById('rf-qi-subject').value = 'Call';
  d.getElementById('rf-qi-description').value = 'note';
  d.getElementById('rf-qi-planned-date').value = '2026-10-20';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  const call = calls.find((c) => c.url === '/my-work/tasks');
  assert.ok(call);
  assert.equal(calls.some((c) => c.url === '/c'), false);
  const b = body(call);
  assert.equal(b.get('task[subject]'), 'Call');
  assert.equal(b.get('task[description]'), 'note');
  assert.equal(b.get('task[planned_date]'), '2026-10-20');
  assert.equal(b.has('task[due_date]'), false);
  assert.equal(call.opts.headers['X-CSRF-Token'], 'tok');
  const notice = d.getElementById('rf-qi-notice');
  assert.equal(notice.hidden, false);
  assert.equal(notice.querySelector('a').getAttribute('href'), '/my-work/all');
  assert.equal(d.getElementById('rf-qi-subject').value, '');
});

test('personal task without dates links to the inbox', async () => {
  const { w, d, open } = page({ personalTask: PERSONAL },
    ({ url }) => json(200, url === '/b' ? boot() : { ok: true }));
  await open();
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  d.getElementById('rf-qi-subject').value = 'Call';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  assert.equal(d.querySelector('#rf-qi-notice a').getAttribute('href'), '/my-work/inbox');
});

test('personal 422 shows my work errors in the form error slot', async () => {
  const { w, d, open } = page({ personalTask: PERSONAL },
    ({ url }) => (url === '/b' ? json(200, boot()) : json(422, { ok: false, errors: ['Subject is blank'] })));
  await open();
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  const err = d.getElementById('rf-qi-form-error');
  assert.equal(err.hidden, false);
  assert.equal(err.textContent, 'Subject is blank');
});

test('personal kind stays usable when the user has no addable project', async () => {
  const { w, d, open } = page({ personalTask: PERSONAL }, () => json(200, boot({ projects: [] })));
  await open();
  assert.equal(d.getElementById('rf-qi-create').disabled, true);
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  assert.equal(d.getElementById('rf-qi-create').disabled, false);
  assert.equal(d.getElementById('rf-qi-subject').disabled, false);
  click(w, d.querySelector('[data-rf-qi-kind="issue"]'));
  assert.equal(d.getElementById('rf-qi-create').disabled, true);
});

test('recurrence is sent with issue create only when chosen', async () => {
  const { w, d, calls, open } = page({ recurrence: RECURRENCE },
    ({ url }) => json(200, url === '/b' ? boot() : { ok: true, id: 5, issue_url: '/issues/5' }));
  await open();
  d.getElementById('rf-qi-subject').value = 'A';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/c')).has('friendly_recurrence[mode]'), false);

  const mode = d.getElementById('rf-qi-recurrence-mode');
  mode.value = 'custom'; mode.dispatchEvent(new w.Event('change'));
  assert.equal(d.getElementById('rf-qi-recurrence-custom').hidden, false);
  d.getElementById('rf-qi-recurrence-every').value = '2';
  d.getElementById('rf-qi-subject').value = 'B';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  const b = body(calls.filter((c) => c.url === '/c')[1]);
  assert.equal(b.get('friendly_recurrence[mode]'), 'custom');
  assert.equal(b.get('friendly_recurrence[every]'), '2');
  assert.equal(b.get('friendly_recurrence[unit]'), 'weeks');
  assert.equal(mode.value, 'none');
});

test('recurrence indicator mirrors the choice next to the more toggle', async () => {
  const { w, d, open } = page({ recurrence: RECURRENCE }, () => json(200, boot()));
  await open();
  const ind = d.getElementById('rf-qi-recurrence-indicator');
  assert.equal(ind.hidden, true);
  const mode = d.getElementById('rf-qi-recurrence-mode');
  mode.value = 'weekly'; mode.dispatchEvent(new w.Event('change'));
  assert.equal(ind.hidden, false);
  assert.equal(ind.textContent, 'Repeat: Weekly');
});

test('full form escalation carries the recurrence to the draft', async () => {
  const { w, d, calls, open } = page({ recurrence: RECURRENCE },
    ({ url }) => json(200, url === '/b' ? boot() : { redirect_url: '/projects/1/issues/new' }));
  await open();
  const mode = d.getElementById('rf-qi-recurrence-mode');
  mode.value = 'weekly'; mode.dispatchEvent(new w.Event('change'));
  click(w, d.getElementById('rf-qi-full-form'));
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/d')).get('friendly_recurrence[mode]'), 'weekly');
});

test('personal checklist field follows my work support, not the project', async () => {
  const { w, d, calls, open } = page({ personalTask: { ...PERSONAL, checklist: true } },
    ({ url }) => json(200, url === '/b' ? boot({ checklist_editable: false }) : { ok: true }));
  await open();
  const field = d.getElementById('rf-qi-checklist-field');
  assert.equal(field.hidden, true);
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  assert.equal(field.hidden, false);
  d.getElementById('rf-qi-subject').value = 'Pack';
  d.getElementById('rf-qi-checklist').value = 'Socks\nShoes';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/my-work/tasks')).get('task[checklist_text]'), 'Socks\nShoes');
  click(w, d.querySelector('[data-rf-qi-kind="issue"]'));
  assert.equal(field.hidden, true);
});

test('personal mode hides the checklist when my work has no checklist support', async () => {
  const { w, d, calls, open } = page({ personalTask: PERSONAL },
    ({ url }) => json(200, url === '/b' ? boot({ checklist_editable: true }) : { ok: true }));
  await open();
  const field = d.getElementById('rf-qi-checklist-field');
  assert.equal(field.hidden, false);
  d.getElementById('rf-qi-checklist').value = 'Socks';
  click(w, d.querySelector('[data-rf-qi-kind="personal"]'));
  assert.equal(field.hidden, true);
  d.getElementById('rf-qi-subject').value = 'Pack';
  click(w, d.getElementById('rf-qi-create'));
  await ticks();
  assert.equal(body(calls.find((c) => c.url === '/my-work/tasks')).has('task[checklist_text]'), false);
});

test('personal checklist field comes before the dates', async () => {
  const { d, open } = page({ personalTask: { ...PERSONAL, checklist: true } }, () => json(200, boot()));
  await open();
  const field = d.getElementById('rf-qi-checklist-field');
  const dates = d.getElementById('rf-qi-planned-date').closest('.rf-qi-personal-only');
  assert.equal(field.nextElementSibling, dates);
});
