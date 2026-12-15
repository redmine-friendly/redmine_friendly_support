(function () {
  'use strict';

  function init() {
    var box = document.getElementById('rfs-quick-comment');
    if (!box || box.__rfsQc) return;
    box.__rfsQc = true;
    var form = document.getElementById('rfs-qc-form');
    var textarea = document.getElementById('rfs_qc_notes');
    var trigger = box.querySelector('.rfs-qc-trigger');
    var submit = box.querySelector('.rfs-qc-submit');
    var cancel = box.querySelector('.rfs-qc-cancel');
    var busy = false;

    function editor() {
      var C = window.CKEDITOR;
      return (C && C.instances && C.instances.rfs_qc_notes) || null;
    }
    function quill() { return textarea.quillEditor || null; }
    function ck5() {
      var R = window.RedmineCKEditor;
      return (R && R.editorFor && R.editorFor('rfs_qc_notes')) || null;
    }
    function getData() {
      var f = ck5(), e = editor(), q = quill();
      return f ? f.getData() : e ? e.getData() : q ? q.root.innerHTML : textarea.value;
    }
    function isEmpty(html) {
      if (/<(img|video|audio|a\s|attachment)/i.test(html)) return false;
      return !html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim();
    }
    function blank() {
      var f = ck5(), m = f && f.model;
      return m && m.hasContent ? !m.hasContent(m.document.getRoot(), { ignoreWhitespaces: true }) : isEmpty(getData());
    }
    function refresh() {
      submit.disabled = busy || blank();
      cancel.disabled = busy;
    }
    function clearUploads() {
      [].forEach.call(form.querySelectorAll('[data-ckeditor-attachment-id]'), function (x) { x.parentNode.removeChild(x); });
    }
    function setEmpty() {
      clearUploads();
      var f = ck5(), e = editor(), q = quill();
      if (f) { window.RedmineCKEditor.setData('rfs_qc_notes', ''); f._redmineInitialData = ''; }
      else if (e) e.setData('', { callback: function () { e.resetDirty(); } });
      else if (q) q.setText('');
      textarea.value = '';
      if (window.jQuery) window.jQuery(textarea).removeData('changed');
      submit.disabled = true;
    }
    function expand() {
      box.classList.remove('rfs-qc-collapsed');
      trigger.setAttribute('aria-expanded', 'true');
      bind();
      var f = ck5(), e = editor(), q = quill();
      if (f) window.RedmineCKEditor.focus('rfs_qc_notes');
      else if (e) e.focus();
      else if (q) q.focus();
      else textarea.focus();
      refresh();
    }
    function collapse() {
      box.classList.add('rfs-qc-collapsed');
      trigger.setAttribute('aria-expanded', 'false');
    }
    function discard() {
      if (busy) return;
      if (!isEmpty(getData())) {
        if (!window.confirm(box.getAttribute('data-discard'))) return;
        setEmpty();
      }
      clearUploads();
      collapse();
      trigger.focus();
    }
    function fail(msg) {
      var f = ck5();
      if (f) f._redmineInitialData = '';
      busy = false;
      refresh();
      window.alert(msg || box.getAttribute('data-error'));
    }
    function insert(html) {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var ex = doc.getElementById('errorExplanation');
      if (ex) return fail(ex.textContent.trim());
      var fresh = [].filter.call(doc.querySelectorAll('div[id^="change-"]'), function (n) { return !document.getElementById(n.id); });
      if (!fresh.length) return fail();
      var hist = document.getElementById('history');
      var first = hist && hist.querySelector('div[id^="change-"]');
      if (!first || !document.getElementById('tab-notes')) {
        setEmpty();
        busy = false;
        collapse();
        refresh();
        return window.location.reload();
      }
      var c = first.parentNode, desc = box.getAttribute('data-order') === 'desc';
      var added = fresh.map(function (n) {
        n = document.importNode(n, true);
        return desc ? c.insertBefore(n, first) : c.appendChild(n);
      });
      var tc = document.getElementById('tab-content-history');
      var sel = hist.querySelector('.tabs a.selected');
      var hidden = tc && window.getComputedStyle(tc).display === 'none';
      var tab = !hidden && sel && /^tab-(notes|history)$/.test(sel.id) ? sel : document.getElementById('tab-notes') || document.getElementById('tab-history');
      if (tab) tab.click();
      busy = false;
      setEmpty();
      var p = document.getElementById('rfs_qc_private');
      if (p) p.checked = false;
      collapse();
      refresh();
      added.forEach(function (n) { n.classList.add('rfs-qc-new'); });
      setTimeout(function () { added.forEach(function (n) { n.classList.remove('rfs-qc-new'); }); }, 2000);
      trigger.focus({ preventScroll: true });
      added[0].scrollIntoView({ block: 'nearest' });
    }
    function doSubmit() {
      var e = editor();
      if (e) e.updateElement();
      busy = true;
      refresh();
      window.fetch(form.action, {
        method: 'POST', body: new FormData(form), credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'text/html' }
      }).then(function (r) {
        if (!r.ok) throw r;
        return r.text();
      }).then(insert, function () { fail(); }).catch(function () {
        busy = false;
        refresh();
      });
    }
    function requestSubmit() {
      var f = ck5(), pl = f && f.plugins;
      if (busy || form.__quillPendingUploads > 0 || (pl && pl.has && pl.has('PendingActions') && pl.get('PendingActions').hasAny) || isEmpty(getData())) return;
      form.dispatchEvent(new CustomEvent('rfs-qc:submit'));
      doSubmit();
    }
    function bind() {
      var q = quill(), f = ck5();
      if (q && !q.__rfsQc) { q.__rfsQc = true; q.on('text-change', refresh); }
      if (f && !f.__rfsQc) { f.__rfsQc = true; f.model.document.on('change:data', refresh); refresh(); }
    }
    function bindCk(ed) {
      if (ed.__rfsQc) return;
      ed.__rfsQc = true;
      ed.on('change', refresh);
      ed.on('key', function (ke) {
        var k = ke.data.keyCode;
        if (k === window.CKEDITOR.CTRL + 13) { ke.cancel(); requestSubmit(); }
        else if (k === 27) { ke.cancel(); discard(); }
      });
      refresh();
    }

    var hist = document.getElementById('history');
    if (hist) {
      if (box.getAttribute('data-order') === 'desc') {
        var head = hist.querySelector(':scope > .rfs-il-hist-head');
        hist.insertBefore(box, head ? head.nextSibling : hist.firstChild);
      } else {
        hist.appendChild(box);
      }
    }
    var card = document.querySelector('div.issue.details');
    if (card && window.MutationObserver) {
      new MutationObserver(function () {
        var l = card.querySelectorAll('.rfs-qc');
        for (var i = 0; i < l.length; i++) if (l[i] !== box) l[i].parentNode.removeChild(l[i]);
      }).observe(card, { childList: true, subtree: true });
    }

    collapse();
    refresh();
    trigger.addEventListener('click', expand);
    cancel.addEventListener('click', discard);
    form.addEventListener('submit', function (ev) { ev.preventDefault(); ev.stopPropagation(); requestSubmit(); });
    textarea.addEventListener('input', refresh);
    box.addEventListener('keydown', function (ev) {
      if (ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey) || ev.key !== 'Enter') return;
      ev.preventDefault();
      ev.stopPropagation();
      requestSubmit();
    }, true);
    box.addEventListener('keydown', function (ev) {
      if (ev.defaultPrevented || ev.key !== 'Escape') return;
      ev.preventDefault();
      discard();
    });
    box.addEventListener('focusin', bind);
    var C = window.CKEDITOR;
    if (C) {
      if (editor()) bindCk(editor());
      C.on('instanceReady', function (ev) { if (ev.editor.name === 'rfs_qc_notes') bindCk(ev.editor); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
