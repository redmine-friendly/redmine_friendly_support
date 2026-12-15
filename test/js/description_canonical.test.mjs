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
const DRAWER_JS = readFileSync(path.resolve(HERE, '../../assets/javascripts/friendly_inline_edit_drawer.js'), 'utf8');
const VECTORS = JSON.parse(readFileSync(path.resolve(HERE, '../fixtures/friendly_description_vectors.json'), 'utf8'));

function page() {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  w.fetch = () => Promise.reject(new Error('no fetch'));
  w.RedmineFriendlyInlineEdit = { url: '/friendly/issues/__ID__/inline/__FIELD__', i18n: {} };
  w.eval(CORE);
  w.eval(DRAWER_JS);
  return { w };
}

test('client canonicalizer matches the shared vectors', () => {
  const { w } = page();
  assert.equal(typeof w.RfInlineEdit.canonicalize, 'function');
  for (const v of VECTORS) {
    if (v.error) assert.throws(() => w.RfInlineEdit.canonicalize(v.in), undefined, v.in);
    else assert.equal(w.RfInlineEdit.canonicalize(v.in), v.out, v.in);
  }
});

test('canonicalizer: length limit, href edge cases, whitespace class', () => {
  const { w } = page();
  const c = (h) => w.RfInlineEdit.canonicalize(h);
  assert.throws(() => c('a'.repeat(100001)));
  assert.equal(c('a'.repeat(100000)), 'a'.repeat(100000));
  assert.throws(() => c('<p><a href="\tjavascript:x">x</a></p>'));
  assert.throws(() => c('<p><a href="https://x\u007f">x</a></p>'));
  assert.equal(c('<p><a href=" https://x.cz ">x</a></p>'), '<p><a href=" https://x.cz ">x</a></p>');
  assert.throws(() => c('<p><a href=" //evil">x</a></p>'));
  assert.equal(c('<p><a href="HTTPS://x">x</a></p>'), '<p><a href="HTTPS://x">x</a></p>');
  assert.equal(c('<p><a href="">x</a></p>'), '<p><a href="">x</a></p>');
  assert.equal(c('<p><a href="https://x"></a></p>'), '<p><a href="https://x"></a></p>');
  assert.equal(c('<p><a title="t">x</a></p>'), '<p><a title="t">x</a></p>');
  assert.equal(c('<p>\u00a0</p><p>\ufeff\u200c\u200d</p>'), '');
  assert.equal(c('<p>\u3000</p>'), '<p>\u3000</p>');
  assert.equal(c('<p>a</p>\u00a0<p>b</p>'), '<p>a</p>\u00a0<p>b</p>');
  assert.equal(c('<li>a</li>'), '<li>a</li>');
  assert.throws(() => c('<p><div class="x">a</div></p>'));
  assert.throws(() => c('<p>a<?x y?></p>'));
  const pair = String.fromCharCode(0xd83d, 0xde00);
  assert.equal(c(pair.repeat(60000)), pair.repeat(60000), 'length counts code points like Ruby');
  assert.throws(() => c(pair.repeat(100001)));
  assert.throws(() => c('<p>a' + String.fromCharCode(0xd83d) + '</p>'), 'lone surrogate');
});
