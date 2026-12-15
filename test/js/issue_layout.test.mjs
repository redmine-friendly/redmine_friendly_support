import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Browser-side tests for friendly_issue_layout.js (jsdom + issue_show fixture
// from the sibling theme repo, override with RF_THEME_DIR).
// Run: node --test test/js/issue_layout.test.mjs
const HERE = path.dirname(fileURLToPath(import.meta.url));
const THEME = process.env.RF_THEME_DIR || path.resolve(HERE, '../../../redmine_friendly_theme');
const require = createRequire(path.join(THEME, 'package.json'));
const { JSDOM } = require('jsdom');
const FIX = readFileSync(path.join(THEME, 'test/fixtures/issue_show.html'), 'utf8');
const THEME_JS = readFileSync(path.join(THEME, 'javascripts/theme.js'), 'utf8');
const JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_issue_layout.js'), 'utf8');

const EXTRA_ATTRS =
  '<div class="attribute estimated-hours"><div class="label">Odhad:</div><div class="value">  </div></div>' +
  '<div class="attribute category"><div class="label">Kategorie:</div><div class="value">-</div></div>' +
  '<div class="attribute cf_9 string_cf"><div class="label">Plan:</div><div class="value"><span class="cf-widget"></span></div></div>';
const TAIL =
  '<div class="contextual"><a class="icon icon-edit" href="/issues/579/edit">Upravit</a></div>' +
  '<p class="other-formats">PDF</p><div id="context-menu" style="display:none"></div>';

function fixture({ notesSelected = true, notesTab = true } = {}) {
  let html = FIX.replace('<div class="attribute progress">', EXTRA_ATTRS + '<div class="attribute progress">');
  html = html.replace('<div id="update"', TAIL + '<div id="update"');
  if (!notesSelected) {
    html = html.replace('id="tab-notes" class="selected"', 'id="tab-notes"')
      .replace('id="tab-history">', 'id="tab-history" class="selected">');
  }
  if (!notesTab) html = html.replace(/<li><a href="#" id="tab-notes"[^<]*<\/a><\/li>/, '');
  return html;
}

function load({ theme = false, cfg = true, width = 1000, html, notesDefault = true, url = 'http://localhost/issues/579' } = {}) {
  const dom = new JSDOM(html || fixture(), { url, runScripts: 'outside-only' });
  const w = dom.window;
  w.matchMedia = () => ({ matches: true, addEventListener() {} });
  const content = w.document.getElementById('content');
  Object.defineProperty(content, 'clientWidth', { configurable: true, get: () => width });
  if (cfg) {
    w.RedmineFriendlyIssueLayout = { notesDefault, i18n: { aside: 'Vlastnosti', comments: 'Komentare', showHistory: 'Zobrazit historii', noComments: 'Zatim nic', showAll: 'Vse ({n})', showOpen: 'Jen otevrene' } };
  }
  if (theme) w.eval(THEME_JS);
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return { w, d: w.document, content };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('builds main + aside inside the issue card; the aside holds only the attributes', () => {
  const { d } = load();
  const card = d.querySelector('#content .issue.details');
  assert.ok(card.classList.contains('rfs-il'));
  const main = card.querySelector(':scope > .rfs-il-main');
  const aside = card.querySelector(':scope > aside.rfs-il-aside');
  assert.ok(main && aside);
  assert.equal(aside.getAttribute('aria-label'), 'Vlastnosti');
  assert.deepEqual([...aside.children].map((e) => e.className.split(' ')[0]), ['attributes']);
  assert.ok(main.querySelector('.subject') && main.querySelector('.description'));
  assert.ok(main.querySelector(':scope > #issue_tree') && main.querySelector(':scope > #relations'));
  assert.equal(card.children.length, 2);
  assert.ok(d.documentElement.classList.contains('rfs-il-on'));
});

test('plugin selectors scoped to the card still match', () => {
  const { d } = load();
  assert.ok(d.querySelector('div.issue.details .attributes .attribute'));
  assert.ok(d.querySelector('div.issue.details .description > p strong'));
  assert.ok(d.querySelector('div.issue.details div.subject h3'));
});

test('history, edit form, context menu and other formats stay where core put them', () => {
  const { d, content } = load();
  for (const sel of ['#history', '#update', '#context-menu', 'p.other-formats']) {
    assert.equal(d.querySelector(sel).parentNode, content, sel);
  }
});

function rowsHtml(states) {
  return states.map((st, i) => {
    const id = 900 + i;
    const cls = st === 'c' ? ' closed' : '';
    return `<tr class="issue issue-${id} hascontextmenu status-${st === 'c' ? 5 : 1}${cls}"><td class="checkbox"><input type="checkbox" value="${id}"></td><td class="subject"><a href="/issues/${id}">Ukol #${id}</a></td><td class="status">S</td><td class="done_ratio"><table class="progress"><tr><td></td></tr></table></td></tr>`;
  }).join('');
}
function withList(id, states) {
  const re = new RegExp(`(<div id="${id}">[\\s\\S]*?<table class="list issues odd-even">)[\\s\\S]*?(</table></form>)`);
  return (html) => html.replace(re, (_, a, b) => a + rowsHtml(states) + b);
}
const visible = (sec) => [...sec.querySelectorAll('tr.issue')].filter((tr) => !tr.classList.contains('rfs-il-hide') || sec.classList.contains('rfs-il-all'));

test('subtasks show only open ones, at most five, and a button reveals all', () => {
  const states = ['o', 'c', 'o', 'o', 'c', 'o', 'o', 'o', 'o'];
  const { d } = load({ html: withList('issue_tree', states)(fixture()) });
  const sec = d.getElementById('issue_tree');
  const shown = visible(sec);
  assert.equal(shown.length, 5);
  assert.ok(shown.every((tr) => !tr.classList.contains('closed')));
  assert.deepEqual(shown.map((tr) => tr.className.match(/issue-(\d+)/)[1]), ['900', '902', '903', '905', '906'], 'core order kept');
  const btn = sec.querySelector(':scope > button.rfs-il-more');
  assert.equal(btn.textContent, 'Vse (9)');
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
  btn.click();
  assert.equal(visible(sec).length, 9);
  assert.equal(btn.textContent, 'Jen otevrene');
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  btn.click();
  assert.equal(visible(sec).length, 5);
});

test('related issues follow the same rule; short open lists get no button', () => {
  const { d } = load({ html: withList('relations', ['o', 'c'])(withList('issue_tree', ['o', 'o'])(fixture())) });
  const rel = d.getElementById('relations');
  assert.equal(visible(rel).length, 1);
  assert.ok(rel.querySelector('button.rfs-il-more'));
  const tree = d.getElementById('issue_tree');
  assert.equal(visible(tree).length, 2);
  assert.equal(tree.querySelector('button.rfs-il-more'), null);
});

test('list limiting is re-applied when core re-renders the relations block', async () => {
  const { d } = load();
  const rel = d.getElementById('relations');
  rel.innerHTML = '<p><strong>R</strong></p><form><table class="list issues odd-even">' + rowsHtml(['c', 'c', 'o']) + '</table></form>';
  await tick();
  assert.equal(visible(rel).length, 1);
  assert.equal(rel.querySelectorAll('button.rfs-il-more').length, 1);
});

test('empty and dash values are hidden; values with elements are kept', () => {
  const { d } = load();
  const empty = (cls) => d.querySelector('.attribute.' + cls).classList.contains('rfs-il-empty');
  assert.ok(empty('estimated-hours'));
  assert.ok(empty('category'));
  assert.ok(!empty('cf_9'), 'element without text');
  assert.ok(!empty('progress'), 'progress bar');
  assert.ok(!empty('status'));
});

test('values wrapped by dynamic edit are judged by their rendered content', () => {
  const html = fixture()
    .replace('<div class="value">  </div>', '<div class="value"><span class="ide-rendered-value"> </span><span class="btn edit"></span></div>')
    .replace('<div class="value">Normalni</div>', '<div class="value"><span class="ide-rendered-value">Normalni</span><span class="btn edit"></span></div>');
  const { d } = load({ html });
  assert.ok(d.querySelector('.attribute.estimated-hours').classList.contains('rfs-il-empty'));
  assert.ok(!d.querySelector('.attribute.priority').classList.contains('rfs-il-empty'));
});

test('a later plugin menu is not hidden instead of the core duplicate', () => {
  const html = fixture().replace('<p class="other-formats">',
    '<div class="contextual rfx"><a class="icon icon-edit" href="/x">X</a></div><p class="other-formats">');
  const { content } = load({ html });
  const ctx = [...content.querySelectorAll(':scope > .contextual')];
  assert.equal(ctx.length, 3);
  assert.ok(ctx[1].classList.contains('rfs-il-dup'));
  assert.ok(!ctx[2].classList.contains('rfs-il-dup'));
});

test('only the bottom action menu is marked as duplicate', () => {
  const { d, content } = load();
  const ctx = [...content.querySelectorAll(':scope > .contextual')];
  assert.equal(ctx.length, 2);
  assert.ok(!ctx[0].classList.contains('rfs-il-dup'));
  assert.ok(ctx[1].classList.contains('rfs-il-dup'));
});

test('history tabs collapse when comments are selected and expand on click', () => {
  const { d } = load();
  const hist = d.getElementById('history');
  assert.ok(hist.classList.contains('rfs-il-hist-collapsed'));
  const head = hist.querySelector(':scope > .rfs-il-hist-head');
  assert.equal(hist.firstElementChild, head);
  assert.match(head.textContent, /Komentare/);
  const btn = head.querySelector('button.rfs-il-hist-toggle');
  assert.equal(btn.type, 'button');
  assert.equal(btn.textContent, 'Zobrazit historii');
  const tabHistory = d.getElementById('tab-history');
  let clicked = 0;
  tabHistory.addEventListener('click', () => { clicked += 1; });
  btn.click();
  assert.ok(!hist.classList.contains('rfs-il-hist-collapsed'));
  assert.equal(hist.querySelector('.rfs-il-hist-head'), null);
  assert.equal(clicked, 1, 'switches to the history tab');
  assert.equal(d.activeElement, tabHistory);
});

test('tabs stay visible when another tab is selected', () => {
  const { d } = load({ html: fixture({ notesSelected: false }) });
  assert.ok(!d.getElementById('history').classList.contains('rfs-il-hist-collapsed'));
  assert.equal(d.querySelector('.rfs-il-hist-head'), null);
});

const noNotes = () => fixture({ notesTab: false }).replace('id="tab-history">', 'id="tab-history" class="selected">');

test('without comments the history collapses into an empty comments section', () => {
  const { d } = load({ html: noNotes() });
  const hist = d.getElementById('history');
  assert.ok(hist.classList.contains('rfs-il-hist-collapsed'));
  assert.ok(hist.classList.contains('rfs-il-hist-empty'));
  assert.equal(hist.querySelector('.rfs-il-hist-none').textContent, 'Zatim nic');
  const tabHistory = d.getElementById('tab-history');
  let clicked = 0;
  tabHistory.addEventListener('click', () => { clicked += 1; });
  hist.querySelector('button.rfs-il-hist-toggle').click();
  assert.ok(!hist.classList.contains('rfs-il-hist-empty'));
  assert.equal(hist.querySelector('.rfs-il-hist-none'), null);
  assert.equal(clicked, 0, 'history tab already selected');
});

test('without comments the tabs stay when the user prefers another tab or the URL picks one', () => {
  for (const opts of [{ notesDefault: false }, { url: 'http://localhost/issues/579?tab=history' }]) {
    const { d } = load({ html: noNotes(), ...opts });
    assert.ok(!d.getElementById('history').classList.contains('rfs-il-hist-collapsed'), JSON.stringify(opts));
  }
});

test('wide class follows the content width', () => {
  assert.ok(load({ width: 1000 }).d.documentElement.classList.contains('rfs-il-wide'));
  assert.ok(!load({ width: 600 }).d.documentElement.classList.contains('rfs-il-wide'));
});

test('no config or no attributes means no change', () => {
  const a = load({ cfg: false }).d;
  assert.equal(a.querySelector('.rfs-il-main'), null);
  assert.ok(!a.documentElement.classList.contains('rfs-il-on'));
  const b = load({ html: fixture().replace('<div class="attributes">', '<div class="attrs-x">') }).d;
  assert.equal(b.querySelector('.rfs-il-main'), null);
});

test('running twice does not duplicate anything', () => {
  const { w, d } = load();
  w.eval(JS);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  assert.equal(d.querySelectorAll('.rfs-il-main').length, 1);
  assert.equal(d.querySelectorAll('.rfs-il-aside').length, 1);
  assert.equal(d.querySelectorAll('.rfs-il-hist-head').length, 1);
});

test('re-applies after the card is re-rendered via innerHTML (dynamic edit)', async () => {
  const fresh = new JSDOM(fixture()).window.document.querySelector('.issue.details').innerHTML;
  const { d } = load();
  const card = d.querySelector('.issue.details');
  card.innerHTML = fresh;
  await tick();
  assert.ok(card.querySelector(':scope > .rfs-il-main'));
  assert.ok(card.querySelector(':scope > .rfs-il-aside > .attributes'));
  assert.equal(card.children.length, 2);
  assert.ok(card.querySelector(':scope > .rfs-il-main > #issue_tree'));
});

test('with the theme: avatar and meta class are in the aside', () => {
  const { d } = load({ theme: true });
  const attrs = d.querySelector('.rfs-il-aside > .attributes');
  assert.ok(attrs.classList.contains('rf-meta'));
  assert.ok(attrs.querySelector('.attribute.assigned-to .value .rf-av'));
});

test('issue_layout re-marks empty on rf:issue-detail-updated', () => {
  const { w, d } = load();
  const card = d.querySelector('.issue.details');
  const attrs = card.querySelector('.rfs-il-aside > .attributes');
  const tmp = d.createElement('div');
  tmp.innerHTML = '<div class="attributes"><div class="attribute status"><div class="label">Stav:</div><div class="value">-</div></div>' +
    '<div class="attribute category"><div class="label">Kategorie:</div><div class="value">Web</div></div></div>';
  attrs.replaceWith(tmp.firstChild);
  d.dispatchEvent(new w.CustomEvent('rf:issue-detail-updated', { detail: { issueId: '579', root: card } }));
  assert.ok(card.querySelector('.rfs-il-aside > .attributes .attribute.status').classList.contains('rfs-il-empty'));
  assert.ok(!card.querySelector('.rfs-il-aside > .attributes .attribute.category').classList.contains('rfs-il-empty'));
  assert.equal(card.children.length, 2);
});
