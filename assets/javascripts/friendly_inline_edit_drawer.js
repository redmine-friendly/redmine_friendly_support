(function () {
  'use strict';
  var R = window.RfInlineEdit;
  if (!R) return;
  var stale = {};
  function root() { return document.querySelector('#rf-drawer .rf-drawer-inner'); }
  function wrapText(f) {
    for (var n = f.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3 || !n.nodeValue.trim()) continue;
      var s = document.createElement('span');
      f.replaceChild(s, n);
      s.appendChild(n);
      n = s;
    }
  }
  function startField(f) {
    var r = f.closest('.rf-drawer-inner');
    if (!r || f.classList.contains('rf-ie-editing') || f.getAttribute('aria-busy')) return;
    var field = f.getAttribute('data-rf-field');
    if (field === 'description' && f.getAttribute('data-rf-mode') === 'full_form') return;
    if (R.isDirty() && !window.confirm(R.cfg.i18n.discard)) return;
    wrapText(f);
    R.begin({ issueId: r.getAttribute('data-issue-id'), field: field, host: f, layout: 'flow', context: 'drawer',
      label: f.getAttribute('aria-label'),
      refresh: function (d) { if (r.isConnected) replaceSlot(r, field, d.drawer_html); },
      restore: function (html, updated) {
        var key = r.getAttribute('data-issue-id') + ':' + field, h = stale[key];
        delete stale[key];
        if (!updated && h != null && r.isConnected) replaceSlot(r, field, h);
      } });
  }
  document.addEventListener('dblclick', function (e) {
    var t = e.target;
    var f = t.closest && t.closest('#rf-drawer [data-rf-field]');
    if (!f || t.closest('a, input, button, .rf-ie-box')) return;
    startField(f);
  });
  document.addEventListener('keydown', function (e) {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var f = e.target;
    if (!f.matches || !f.matches('#rf-drawer [data-rf-field]')) return;
    e.preventDefault();
    startField(f);
  });
  function replaceSlot(r, field, html) {
    var old = r.querySelector('[data-rf-slot="' + field + '"]');
    if (!old || html == null) return;
    if (old.classList.contains('rf-ie-editing')) { stale[r.getAttribute('data-issue-id') + ':' + field] = html; return; }
    var t = document.createElement('template');
    t.innerHTML = String(html).trim();
    var neu = t.content.firstElementChild;
    if (!neu) return;
    old.replaceWith(neu);
    neu.dispatchEvent(new CustomEvent('rf:drawer-field-updated', { bubbles: true, detail: { field: field } }));
  }
  function guardEsc() {
    document.body.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !e.target.closest) return;
      if (!e.target.closest('.select2-dropdown, .select2-container')) return;
      if (document.querySelector('#rf-drawer .rf-ie-box')) e.stopPropagation();
    });
  }
  if (document.body) guardEsc();
  else document.addEventListener('DOMContentLoaded', guardEsc);
  document.addEventListener('rf:issue-updated', function (e) {
    var d = e.detail || {};
    var r = root();
    if (!r || r.getAttribute('data-issue-id') !== String(d.issueId)) return;
    if (!d.drawer_fields && d.drawer_html == null) {
      if (!R.isDirty()) document.dispatchEvent(new CustomEvent('rf:drawer-reload', { detail: { issueId: String(d.issueId) } }));
      return;
    }
    var fields = {}, k;
    for (k in (d.drawer_fields || {})) fields[k] = d.drawer_fields[k];
    if (fields[d.field] == null && d.drawer_html) fields[d.field] = d.drawer_html;
    for (k in fields) replaceSlot(r, k, fields[k]);
    if (d.lock_version != null) r.setAttribute('data-lock-version', String(d.lock_version));
  });
  document.addEventListener('rf:drawer-loaded', function () {
    var r = root();
    if (!r) return;
    var id = r.getAttribute('data-issue-id');
    var known = R.lastLock[id];
    var have = parseInt(r.getAttribute('data-lock-version'), 10);
    if (known != null && !isNaN(have) && have < known) {
      document.dispatchEvent(new CustomEvent('rf:drawer-reload', { detail: { issueId: id } }));
    }
  }, true);
  var BLOCK = /^(p|div|ul|ol|blockquote|li)$/, SPACE = /^[ \t\n\r\f]*$/, WS = /^[ \t\n\r\f]+|[ \t\n\r\f]+$/g;
  var ALIAS = { b: 'strong', i: 'em', div: 'p' }, parser;
  function no() { throw new Error('unsupported'); }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function okHref(v) {
    if (/[\x00-\x1f\x7f\\]/.test(v)) return false;
    v = v.replace(WS, '');
    var m = /^([a-zA-Z][a-zA-Z0-9+.\-]*):/.exec(v);
    return v.indexOf('//') !== 0 && (!m || /^(https?|mailto)$/i.test(m[1]));
  }
  function blank(h) { return h.indexOf('<a href') < 0 && !h.replace(/<[^>]*>/g, '').replace(/[ \t\n\r\f\u00a0\u200b\u200c\u200d\ufeff]/g, ''); }
  function edge(n) { return !n || (n.nodeType === 1 && BLOCK.test(n.localName)); }
  function ser(ns, par) { var o = ''; for (var i = 0; i < ns.length; i++) o += node(ns[i], par); return o; }
  function node(n, par) {
    if (n.nodeType === 3) return /^(#root|ul|ol|blockquote)$/.test(par) && SPACE.test(n.data) && edge(n.previousSibling) && edge(n.nextSibling) ? '' : esc(n.data);
    if (n.nodeType !== 1) no();
    var tag = n.localName, at = n.attributes, i, o = '';
    if (tag === 'div') {
      if (at.length || !/^(#root|blockquote|li)$/.test(par)) no();
      var kids = [], blocks = 0;
      for (i = 0; i < n.childNodes.length; i++) {
        var c = n.childNodes[i];
        if (c.nodeType === 3 && SPACE.test(c.data)) continue;
        kids.push(c);
        if (edge(c)) blocks++;
      }
      if (blocks) return blocks === kids.length ? ser(kids, par) : no();
    } else if (tag === 'span' || tag === 'font') {
      if (at.length || n.querySelector('p,div,ul,ol,blockquote,li')) no();
      return ser(n.childNodes, 'span');
    }
    var name = ALIAS[tag] || tag;
    if (!/^(p|br|strong|em|u|s|ul|ol|li|a|blockquote)$/.test(name)) no();
    for (i = 0; i < at.length; i++) if (name !== 'a' || !/^(href|title)$/.test(at[i].name)) no();
    if (n.hasAttribute('href')) o += okHref(n.getAttribute('href')) ? ' href="' + esc(n.getAttribute('href')) + '"' : no();
    if (n.hasAttribute('title')) o += ' title="' + esc(n.getAttribute('title')) + '"';
    if (name === 'br') return '<br>';
    var inner = ser(n.childNodes, name);
    if (/^(p|li|blockquote|ul|ol)$/.test(name) && blank(inner = inner.replace(/(?:<br>)+$/, ''))) return '';
    return '<' + name + o + '>' + inner + '</' + name + '>';
  }
  function canon(h) {
    if (h.length - (h.match(/[\ud800-\udbff][\udc00-\udfff]/g) || []).length > 100000) no();
    if (/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/.test(h)) no();
    h = h.replace(/^\ufeff+/, '');
    var b = (parser = parser || document.implementation.createHTMLDocument('')).body;
    b.innerHTML = h;
    try { return ser(b.childNodes, '#root'); } finally { b.innerHTML = ''; }
  }
  R.canonicalize = function (h) {
    var out = canon(h == null ? '' : String(h));
    for (var i = 0, nx; i < 2; i++, out = nx) if ((nx = canon(out)) === out) return blank(out) ? '' : out;
    no();
  };
  function mk(tag, cls, text, fn) {
    var e = document.createElement(tag);
    e.className = cls;
    if (text != null) e.textContent = text;
    if (fn) {
      e.type = 'button';
      e.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      e.addEventListener('click', fn);
    }
    return e;
  }
  function exec(c, v) { try { return document.execCommand(c, false, v); } catch (e) { return false; } }
  R.editors.description = function (d, api) {
    var t = R.cfg.i18n, text = d.mode === 'text', bad = false, init, area, tools, url, saved;
    var wrap = mk('div', 'rf-ie-desc');
    function val() { return text ? area.value : R.canonicalize(area.innerHTML); }
    function sel() { var s = window.getSelection(); return s && s.rangeCount && area.contains(s.getRangeAt(0).commonAncestorContainer) ? s : null; }
    function put(r) { var s = window.getSelection(); if (r && s) { s.removeAllRanges(); s.addRange(r); } }
    function plain(x) {
      if (exec('insertText', x)) return;
      var s = sel(), n = document.createTextNode(x || '');
      if (!s) return area.appendChild(n);
      var r = s.getRangeAt(0);
      r.deleteContents();
      r.insertNode(n);
      r.setStartAfter(n);
      r.collapse(true);
      put(r);
    }
    function closeUrl() { url.remove(); url = null; area.focus(); }
    function applyUrl() {
      var v = url.value.replace(WS, '');
      if (v && !okHref(v)) { R.toast(t.unsupported); return false; }
      closeUrl();
      put(saved);
      exec(v ? 'createLink' : 'unlink', v);
      return true;
    }
    function link() {
      if (!url) {
        var s = sel();
        saved = s && s.getRangeAt(0).cloneRange();
        url = mk('input', 'rf-ie-url');
        url.setAttribute('aria-label', t.linkUrl);
        url.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') closeUrl();
          else if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
          else applyUrl();
          e.preventDefault();
          e.stopPropagation();
        });
        tools.appendChild(url);
      }
      url.focus();
    }
    function save() {
      var v;
      if (url) {
        if (!url.value.replace(WS, '')) closeUrl();
        else if (!applyUrl()) return;
      }
      try { v = val(); } catch (e) { return R.toast(t.unsupported); }
      if (v === init) api.cancel(); else api.commit(v);
    }
    if (text) {
      area = mk('textarea', 'rf-ie-text');
      area.value = d.value == null ? '' : d.value;
      init = area.value;
    } else {
      tools = mk('div', 'rf-ie-tools');
      [['B', 'bold'], ['I', 'italic'], ['\u2022', 'bullets', 'insertUnorderedList'], ['1.', 'numbers', 'insertOrderedList']].forEach(function (c) {
        tools.appendChild(mk('button', 'rf-ie-tool', c[0], function () { exec(c[2] || c[1]); })).setAttribute('aria-label', t[c[1]]);
      });
      tools.appendChild(mk('button', 'rf-ie-tool rf-ie-link', t.link, link));
      wrap.appendChild(tools);
      area = mk('div', 'rf-ie-rich');
      area.setAttribute('contenteditable', 'true');
      try { init = R.canonicalize(d.value); } catch (e) { init = ''; bad = true; }
      area.innerHTML = init;
      ['paste', 'drop'].forEach(function (k) {
        area.addEventListener(k, function (e) { var dt = e.clipboardData || e.dataTransfer; e.preventDefault(); plain(dt && dt.getData('text/plain')); });
      });
      area.addEventListener('beforeinput', function (e) {
        var dt = e.dataTransfer;
        if (/^insert(FromPaste|FromDrop|ReplacementText)$/.test(e.inputType) && dt && dt.getData('text/html')) {
          e.preventDefault();
          plain(dt.getData('text/plain'));
        }
      });
    }
    wrap.appendChild(area);
    var acts = mk('div', 'rf-ie-actions');
    acts.appendChild(mk('button', 'rf-ie-cancel', t.cancel, function () { api.cancel(); }));
    acts.appendChild(mk('button', 'rf-ie-save', t.save, save));
    wrap.appendChild(acts);
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
      else if (e.key === 'Escape') { e.preventDefault(); api.cancel(); }
    });
    return {
      el: wrap,
      keepOnError: true,
      save: save,
      dirty: function () { try { return val() !== init; } catch (e) { return true; } },
      focus: function () {
        if (bad) { R.toast(t.unsupported); return api.cancel(); }
        area.focus();
        if (text) return;
        exec('defaultParagraphSeparator', 'p');
        var r = document.createRange();
        r.selectNodeContents(area);
        r.collapse(false);
        put(r);
      }
    };
  };
  document.addEventListener('rf:drawer-before-replace', function (e) {
    if (R.isDirty() && !window.confirm(R.cfg.i18n.discard)) { e.preventDefault(); return; }
    R.cancelOpen();
  }, true);
})();
