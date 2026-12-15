(function () {
  'use strict';
  var C = window.RedmineFriendlySupportConfig;
  var S = C && C.features && C.features.liveSearch && C.search;
  if (!S) return;
  var doc = document;

  function init() {
    var input = doc.getElementById('q');
    var form = input && input.form;
    var box = input && (input.closest('#quick-search') || form);
    if (!form || !box || input.getAttribute('role') === 'combobox') return;
    var T = S.i18n;
    var list = doc.createElement('div');
    var items = [], active = -1, seq = 0, timer = null, lastQ = null;

    list.id = 'rf-qs-list';
    list.className = 'rf-qs-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    box.appendChild(list);
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-expanded', 'false');

    function el(tag, cls, text) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }

    function action() {
      return form.getAttribute('action') || '/search';
    }

    function projectId() {
      var m = action().match(/\/projects\/([^\/?#]+)\/search/);
      return m ? decodeURIComponent(m[1]) : '';
    }

    function setActive(i) {
      if (items[active]) items[active].classList.remove('rf-qs-active');
      active = items[i] ? i : -1;
      var a = items[active];
      if (a) {
        a.classList.add('rf-qs-active');
        input.setAttribute('aria-activedescendant', a.id);
        if (a.scrollIntoView) a.scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function show(on) {
      list.hidden = !on;
      input.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (!on) setActive(-1);
    }

    function item(href, cls, main, meta) {
      var a = el('a', 'rf-qs-item' + (cls ? ' ' + cls : ''));
      a.href = href;
      a.id = 'rf-qs-o' + items.length;
      a.setAttribute('role', 'option');
      a.appendChild(el('span', 'rf-qs-main', main));
      if (meta) a.appendChild(el('span', 'rf-qs-meta', meta));
      items.push(a);
      return a;
    }

    function group(title, rows) {
      if (!rows.length) return;
      var g = el('div', 'rf-qs-group');
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', title);
      g.appendChild(el('div', 'rf-qs-head', title)).setAttribute('aria-hidden', 'true');
      rows.forEach(function (r) { g.appendChild(r); });
      list.appendChild(g);
    }

    function render(q, data) {
      list.textContent = '';
      items = [];
      active = -1;
      var issues = data.issues || [], projects = data.projects || [];
      group(T.issues, issues.map(function (i) {
        var a = item(S.issueTemplate.replace('__ID__', i.id), i.closed ? 'rf-qs-closed' : '',
          i.label, i.project + ' \u00b7 ' + i.status);
        a.setAttribute('data-issue', i.id);
        if (i.checklist) a.insertBefore(el('span', 'rf-qs-match', '☑ ' + i.checklist), a.lastChild);
        return a;
      }));
      group(T.projects, projects.map(function (p) {
        return item(S.projectTemplate.replace('__ID__', encodeURIComponent(p.identifier)), 'rf-qs-project', p.name);
      }));
      if (!issues.length && !projects.length) list.appendChild(el('div', 'rf-qs-empty', T.empty));
      var params = new URLSearchParams(new FormData(form));
      params.set('q', q);
      list.appendChild(item(action() + '?' + params.toString(), 'rf-qs-all', T.all.replace('%{q}', q)));
      show(true);
    }

    function run() {
      var q = input.value.trim();
      if (q === lastQ) return;
      lastQ = q;
      var my = ++seq;
      if (!/^#?\d+$/.test(q) && q.length < 2) {
        list.textContent = '';
        items = [];
        show(false);
        return;
      }
      var url = S.url + '?q=' + encodeURIComponent(q);
      var pid = projectId();
      if (pid) url += '&project=' + encodeURIComponent(pid);
      fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && my === seq && doc.activeElement === input) render(q, d); })
        .catch(function () {});
    }

    function narrow() {
      return !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
    }

    function openBar() {
      var h = doc.getElementById('header');
      box.style.setProperty('--rf-qs-top', Math.round(h ? h.getBoundingClientRect().bottom : 0) + 'px');
      box.classList.add('rf-qs-open');
      input.focus();
    }

    function closeBar() {
      box.classList.remove('rf-qs-open');
    }

    function openDrawer(a) {
      var id = a.getAttribute('data-issue');
      var d = window.RF && window.RF.issueDrawer;
      if (!id || !d || !d.open || !(C.drawer && C.drawer.enabled)) return false;
      show(false);
      closeBar();
      d.open(String(id));
      return true;
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(run, 250);
    });

    input.addEventListener('focus', function () {
      if (items.length && input.value.trim() === lastQ) show(true);
    });

    input.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        if (list.hidden) { show(true); return; }
        var n = items.length;
        setActive(k === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
      } else if (k === 'Enter') {
        var a = items[active];
        if (list.hidden || !a) return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) { window.open(a.href, '_blank'); return; }
        if (!openDrawer(a)) window.location.href = a.href;
      } else if (k === 'Escape' && !list.hidden) {
        e.preventDefault();
        show(false);
      } else if (k === 'Escape' && box.classList.contains('rf-qs-open')) {
        e.preventDefault();
        closeBar();
        input.blur();
      }
    });

    box.addEventListener('click', function (e) {
      if (narrow() && !box.classList.contains('rf-qs-open') && !list.contains(e.target)) openBar();
    });

    list.addEventListener('mousemove', function (e) {
      var a = e.target.closest && e.target.closest('a.rf-qs-item');
      if (a && items.indexOf(a) !== active) setActive(items.indexOf(a));
    });

    list.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a.rf-qs-item');
      if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (openDrawer(a)) e.preventDefault();
    });

    doc.addEventListener('mousedown', function (e) {
      if (box.contains(e.target)) return;
      show(false);
      closeBar();
    });

    doc.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      var t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      if (narrow()) openBar();
      input.focus();
      input.select();
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
