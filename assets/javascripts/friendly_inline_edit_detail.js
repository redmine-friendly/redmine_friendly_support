(function () {
  'use strict';
  var R = window.RfInlineEdit, C = window.RedmineFriendlyInlineEdit;
  if (!R || !C || !C.detail) return;
  function dyn() { return typeof window._CONF_LISTENER_TYPE_VALUE !== 'undefined'; }
  if (dyn()) return;
  var MAP = { status: 'status_id', priority: 'priority_id', 'assigned-to': 'assigned_to_id', category: 'category_id',
    'fixed-version': 'fixed_version_id', 'start-date': 'start_date', 'due-date': 'due_date', progress: 'done_ratio' };
  var CF = /^cf_\d+$/;
  var ok = C.detail.editable || [];
  function can(f) { return ok.indexOf(f) >= 0; }
  var CORE = /^(issue|tracker-\d+|status-\d+|priority-\S+|closed|overdue|child|parent|private|created-by-me|assigned-to-me|assigned-to-my-group|behind-schedule)$/;
  R.reload = R.reload || function (u) {
    if (u) window.location.assign(u);
    else window.location.reload();
  };
  function guarded() {
    return dyn() || !!document.querySelector('script[src*="plugin_assets/redmine_issue_dynamic_edit/"], .dynamicEditField');
  }
  function card() { return document.querySelector('.issue.details'); }
  function text(el) { return el ? el.textContent.trim().replace(/:$/, '') : null; }
  function rm(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
  function isHr(el) { return !!el && el.tagName === 'HR'; }
  function nodes(html) {
    var t = document.createElement('template');
    t.innerHTML = html || '';
    return t.content;
  }
  function busy(el) { return el.classList.contains('rf-ie-editing') || !!el.querySelector('.rf-ie-editing'); }
  function unmark(el) {
    el.classList.remove('rf-ie-target');
    el.removeAttribute('tabindex');
    el.removeAttribute('data-rf-ie-field');
    el.removeAttribute('data-rf-ie-label');
  }
  function mark(el, field, label) {
    if (!el || busy(el)) return;
    if (!can(field)) return unmark(el);
    el.classList.add('rf-ie-target');
    el.setAttribute('tabindex', '0');
    el.setAttribute('data-rf-ie-field', field);
    if (label) el.setAttribute('data-rf-ie-label', label);
  }
  function fieldOf(row) {
    for (var i = 0; i < row.classList.length; i++) {
      var c = row.classList[i];
      if (MAP[c]) return MAP[c];
      if (CF.test(c)) return c;
    }
    return null;
  }
  function place(r, n) {
    var main = r.querySelector(':scope > .rfs-il-main'), attrs = r.querySelector('.attributes');
    if (main) {
      var at = main.querySelector(':scope > p.author');
      main.insertBefore(n, at ? at.nextSibling : main.firstChild);
    } else if (attrs) attrs.parentNode.insertBefore(n, attrs.nextSibling);
  }
  function placeholder() {
    var ph = document.createElement('div');
    ph.className = 'rf-ie-desc-add';
    ph.textContent = C.i18n.addDescription;
    return ph;
  }
  function scan() {
    var r = card();
    if (!r) return;
    [].forEach.call(r.querySelectorAll('.attributes .attribute'), function (row) {
      var f = fieldOf(row);
      if (f) mark(row.querySelector(':scope > .value'), f, text(row.querySelector(':scope > .label')));
    });
    [].forEach.call(r.querySelectorAll(':scope > div.attribute, :scope > .rfs-il-main > div.attribute'), function (row) {
      var f = fieldOf(row);
      if (f && CF.test(f)) mark(row.querySelector(':scope > .value'), f, text(row.querySelector(':scope > p strong')));
    });
    mark(r.querySelector('div.subject h3'), 'subject');
    var desc = document.getElementById('issue_description_wiki');
    var ph = r.querySelector('.rf-ie-desc-add');
    if (desc) {
      rm(ph);
      mark(desc, 'description', text(desc.parentNode.querySelector(':scope > p strong')));
    } else if (can('description')) {
      if (!ph) place(r, ph = placeholder());
      mark(ph, 'description', C.i18n.addDescription);
    } else if (ph && !busy(ph)) rm(ph);
  }
  function description(r, html) {
    var old = r.querySelector('div.description'), cur = old || r.querySelector('.rf-ie-desc-add');
    if (cur && busy(cur)) return;
    if (html != null) {
      if (!cur) return place(r, nodes('<hr />' + html));
      cur.parentNode.replaceChild(nodes((isHr(cur.previousElementSibling) ? '' : '<hr />') + html), cur);
    } else if (old) {
      if (can('description')) return old.parentNode.replaceChild(placeholder(), old);
      if (isHr(old.previousElementSibling)) rm(old.previousElementSibling);
      rm(old);
    }
  }
  function fullWidth(r, html) {
    var old = [].filter.call(r.querySelectorAll('div.attribute[class*="cf_"]'), function (e) { return !e.closest('.attributes'); });
    if (old.some(busy)) return;
    var at = old[0] || r.querySelector('span.rf-ie-fw-end');
    if (!at) return;
    at.parentNode.insertBefore(nodes(html), at);
    old.forEach(rm);
  }
  function badge(html) {
    var b = [].filter.call(document.querySelectorAll('#content .badge-status-open, #content .badge-status-closed'), function (e) {
      return !e.closest('.issue.details, #history, #update');
    })[0];
    if (b) return b.parentNode.replaceChild(nodes(html), b);
    var h2 = document.querySelector('#content > h2');
    if (h2 && html) h2.parentNode.insertBefore(nodes(html), h2.nextSibling);
  }
  function journal(html) {
    var box = document.getElementById('tab-content-history');
    if (!html || !box) return;
    var f = nodes(html), first = f.firstElementChild;
    if (first && first.id && document.getElementById(first.id)) return;
    if (C.detail.reverseComments) box.insertBefore(f, box.firstChild);
    else box.appendChild(f);
    var a = document.querySelector('#history .tabs a.selected'), tab = a && a.id.replace(/^tab-/, '');
    if (a && window.showIssueHistory && /^(history|notes|properties)$/.test(tab)) window.showIssueHistory(tab, a.href);
  }
  function fill(all, html) {
    var jq = window.jQuery;
    if (jq) return jq(all).empty().append(html);
    all.innerHTML = html;
    [].forEach.call(all.querySelectorAll('script'), function (x) {
      if (!x.src) { rm(x); return window.eval(x.text); }
      var n = document.createElement('script');
      n.src = x.src;
      x.parentNode.replaceChild(n, x);
    });
  }
  function form(html, lock) {
    var u = document.getElementById('update'), all = document.getElementById('all_attributes');
    if (!u || !all || typeof html !== 'string') return;
    if (document.body.classList.contains('rf-editing') || (u.style.display !== 'none' && u.getClientRects().length)) return;
    R.destroyEditors(all);
    try { fill(all, html); } catch (e) { return u.setAttribute('data-rf-stale', '1'); }
    var lv = document.getElementById('issue_lock_version');
    if (lv && lock != null) lv.value = String(lock);
    var ck = window.CKEDITOR;
    var stale = !!(ck && ck.instances) && !window.RedmineCKEditor && [].some.call(all.querySelectorAll('textarea.wiki-edit'), function (t) {
      return !(ck.instances && ck.instances[t.id]);
    });
    if (stale) u.setAttribute('data-rf-stale', '1');
    else u.removeAttribute('data-rf-stale');
  }
  function sync(x, v) {
    var r = card();
    if (!r) return;
    if (Array.isArray(x.editable)) ok = x.editable;
    var at = r.querySelector('.attributes');
    if (at && !busy(at) && x.attributes != null) {
      var f = nodes(x.attributes);
      [].forEach.call(f.querySelectorAll('form.friendly-pin-toggle'), rm);
      at.parentNode.replaceChild(f, at);
    }
    var s = r.querySelector('div.subject');
    if (s && !busy(s) && x.subject != null) s.innerHTML = x.subject;
    var st = document.querySelector('#sticky-issue-header .subject');
    if (st && x.sticky_subject != null) st.innerHTML = x.sticky_subject;
    description(r, x.description);
    if (x.full_width_cf != null) fullWidth(r, x.full_width_cf);
    var av = r.querySelector('.avatar-with-child');
    if (av && x.avatars != null) av.innerHTML = x.avatars;
    if (x.badge != null) badge(x.badge);
    if (x.issue_classes) {
      r.className.split(/\s+/).forEach(function (c) { if (CORE.test(c)) r.classList.remove(c); });
      String(x.issue_classes).split(/\s+/).forEach(function (c) { if (c) r.classList.add(c); });
    }
    journal(x.journal);
    document.dispatchEvent(new CustomEvent('rf:issue-detail-updated', { detail: { issueId: v.issueId, root: r } }));
    form(x.form, v.lock_version);
  }
  function wrapText(h) {
    for (var n = h.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3 || !n.nodeValue.trim()) continue;
      var s = document.createElement('span');
      h.replaceChild(s, n);
      s.appendChild(n);
      n = s;
    }
  }
  function start(h) {
    if (h.classList.contains('rf-ie-editing') || h.getAttribute('aria-busy')) return;
    if (R.isDirty() && !window.confirm(C.i18n.discardAny)) return;
    var field = h.getAttribute('data-rf-ie-field'), eh = 0;
    if (field === 'description' || /^cf_/.test(field)) eh = h.classList.contains('rf-ie-desc-add') ? 100 : Math.max(h.offsetHeight, 100);
    wrapText(h);
    var kids = [].slice.call(h.childNodes);
    R.begin({ issueId: String(C.detail.issueId), field: field, host: h, layout: 'flow', editorHeight: eh,
      context: 'detail', label: h.getAttribute('data-rf-ie-label'),
      restore: function (html, updated) {
        if (updated || !h.isConnected) return;
        while (h.firstChild) h.removeChild(h.firstChild);
        kids.forEach(function (k) { h.appendChild(k); });
      } });
  }
  function init() {
    if (guarded()) return;
    scan();
    document.addEventListener('dblclick', function (e) {
      var t = e.target, h = t.closest && t.closest('.rf-ie-target');
      if (!h || t.closest('a, input, button, .rf-ie-box')) return;
      start(h);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      var h = e.target;
      if (!h.classList || !h.classList.contains('rf-ie-target')) return;
      e.preventDefault();
      start(h);
    });
    document.addEventListener('rf:issue-updated', function (e) {
      var v = e.detail || {};
      if (String(v.issueId) !== String(C.detail.issueId)) return;
      if (v.detail === null) return v.conflict && R.isDirty() ? undefined : R.reload();
      if (v.detail && typeof v.detail === 'object') sync(v.detail, v);
    });
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('#content .contextual a.icon-edit');
      var u = document.getElementById('update');
      if (!a || !u || !u.hasAttribute('data-rf-stale')) return;
      e.preventDefault();
      e.stopPropagation();
      R.reload(a.href);
    }, true);
    document.addEventListener('rf:issue-detail-updated', scan);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
