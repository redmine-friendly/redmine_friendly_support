(function () {
  'use strict';

  var WIDE = 860;
  var LIMIT = 5;

  function isEmptyValue(v) {
    var src = v && (v.querySelector(':scope > .ide-rendered-value') || v);
    if (!src || src.children.length) return false;
    var t = src.textContent.trim();
    return t === '' || t === '-';
  }

  function markEmpty(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.rfs-il-aside .attributes .attribute'), function (a) {
      a.classList.toggle('rfs-il-empty', isEmptyValue(a.querySelector('.value')));
    });
  }

  function init() {
    var cfg = window.RedmineFriendlyIssueLayout;
    var content = document.getElementById('content');
    var card = content && content.querySelector('.issue.details');
    if (!cfg || !card || !card.querySelector('.attributes')) return;
    if (card.classList.contains('rfs-il') && card.querySelector(':scope > .rfs-il-main')) return;
    var i18n = cfg.i18n || {};
    var root = document.documentElement;
    var obs = null;

    function apply() {
      if (card.querySelector(':scope > .rfs-il-main')) return;
      var attrs = card.querySelector('.attributes');
      if (!attrs) return;
      if (obs) obs.disconnect();
      var side = attrs.parentNode === card ? [attrs] : [];
      if (!side.length) return;
      var main = document.createElement('div');
      main.className = 'rfs-il-main';
      var aside = document.createElement('aside');
      aside.className = 'rfs-il-aside';
      if (i18n.aside) aside.setAttribute('aria-label', i18n.aside);
      Array.prototype.slice.call(card.children).forEach(function (el) {
        if (side.indexOf(el) === -1) main.appendChild(el);
      });
      side.forEach(function (el) { aside.appendChild(el); });
      card.appendChild(main);
      card.appendChild(aside);
      card.classList.add('rfs-il');
      markEmpty(card);
      ['issue_tree', 'relations'].forEach(function (id) {
        var sec = main.querySelector('#' + id);
        if (sec) watchList(sec);
      });
      if (obs) obs.observe(card, { childList: true });
    }

    function limitList(sec) {
      var rows = Array.prototype.slice.call(sec.querySelectorAll('table.issues tr.issue'));
      var open = 0, hidden = 0;
      rows.forEach(function (tr) {
        var hide = tr.classList.contains('closed') || open >= LIMIT;
        if (!hide) open += 1; else hidden += 1;
        tr.classList.toggle('rfs-il-hide', hide);
      });
      var btn = sec.querySelector(':scope > .rfs-il-more');
      if (!hidden) {
        sec.classList.remove('rfs-il-all');
        if (btn) btn.parentNode.removeChild(btn);
        return;
      }
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rfs-il-more';
        btn.addEventListener('click', function () {
          sec.classList.toggle('rfs-il-all');
          label(sec, btn);
        });
        sec.appendChild(btn);
      }
      btn.setAttribute('data-total', String(rows.length));
      label(sec, btn);
    }

    function label(sec, btn) {
      var all = sec.classList.contains('rfs-il-all');
      btn.setAttribute('aria-expanded', all ? 'true' : 'false');
      btn.textContent = all ? (i18n.showOpen || 'Open only')
        : (i18n.showAll || 'Show all ({n})').replace('{n}', btn.getAttribute('data-total'));
    }

    function watchList(sec) {
      limitList(sec);
      if (!window.MutationObserver || sec.rfsObserved) return;
      sec.rfsObserved = true;
      var mo = new MutationObserver(function () {
        mo.disconnect();
        limitList(sec);
        mo.observe(sec, { childList: true, subtree: true });
      });
      mo.observe(sec, { childList: true, subtree: true });
    }

    function markDuplicateMenu() {
      var menus = Array.prototype.filter.call(content.children, function (el) {
        return el.classList.contains('contextual') && el.querySelector('a.icon-edit');
      });
      if (menus.length > 1) menus[1].classList.add('rfs-il-dup');
    }

    function collapseHistory() {
      var hist = document.getElementById('history');
      var tabs = hist && hist.querySelector('.tabs');
      if (!tabs) return;
      var notes = tabs.querySelector('a#tab-notes');
      var history = tabs.querySelector('a#tab-history');
      var empty = false;
      if (notes) {
        if (!notes.classList.contains('selected')) return;
      } else {
        if (!cfg.notesDefault || !history || !history.classList.contains('selected')) return;
        if (/[?&]tab=/.test(window.location.search)) return;
        empty = true;
      }
      hist.classList.add('rfs-il-hist-collapsed');
      if (empty) hist.classList.add('rfs-il-hist-empty');
      var head = document.createElement('div');
      head.className = 'rfs-il-hist-head';
      var title = document.createElement('h3');
      title.textContent = i18n.comments || (notes && notes.textContent) || '';
      head.appendChild(title);
      var btn = null;
      if (history) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rfs-il-hist-toggle';
        btn.textContent = i18n.showHistory || 'History';
        btn.addEventListener('click', function () {
          hist.classList.remove('rfs-il-hist-collapsed', 'rfs-il-hist-empty');
          if (head.parentNode) head.parentNode.removeChild(head);
          if (note && note.parentNode) note.parentNode.removeChild(note);
          if (!history.classList.contains('selected')) history.click();
          history.focus();
        });
        head.appendChild(btn);
      }
      hist.insertBefore(head, hist.firstChild);
      var note = null;
      if (empty) {
        note = document.createElement('p');
        note.className = 'rfs-il-hist-none';
        note.textContent = i18n.noComments || '';
        head.parentNode.insertBefore(note, head.nextSibling);
      }
    }

    function measure() {
      root.classList.toggle('rfs-il-wide', content.clientWidth >= WIDE);
    }

    document.addEventListener('rf:issue-detail-updated', function (e) {
      var r = e.detail && e.detail.root;
      if (r && r.querySelector) markEmpty(r);
    });
    if (window.MutationObserver) obs = new MutationObserver(apply);
    apply();
    root.classList.add('rfs-il-on');
    markDuplicateMenu();
    collapseHistory();
    measure();
    if (window.ResizeObserver) new ResizeObserver(measure).observe(content);
    else window.addEventListener('resize', measure);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
