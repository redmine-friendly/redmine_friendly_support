(function () {
  'use strict';
  var E = window.RfInlineEdit;
  if (!E) return;
  var FIELDS = { subject: 'subject', status: 'status_id', assigned_to: 'assigned_to_id', due_date: 'due_date', description: 'description',
    priority: 'priority_id', done_ratio: 'done_ratio', start_date: 'start_date', fixed_version: 'fixed_version_id', category: 'category_id' };
  var CF = /^cf_\d+$/;
  var CLASS_OF = {};
  for (var k in FIELDS) CLASS_OF[FIELDS[k]] = k;
  var CORE = /^(issue|tracker-\d+|status-\d+|priority-\S+|closed|overdue|child|parent|private|created-by-me|assigned-to-me|assigned-to-my-group|behind-schedule)$/;
  var DELAY = 250;
  var pending = null;
  var pass = null;

  function fieldOf(td) {
    for (var c in FIELDS) if (td.classList.contains(c)) return FIELDS[c];
    for (var i = 0; i < td.classList.length; i++) if (CF.test(td.classList[i])) return td.classList[i];
    return null;
  }
  function issueId(tr) {
    var m = /^issue-(\d+)$/.exec(tr.id || '');
    return m && m[1];
  }
  function changed(tr, field) {
    tr.dispatchEvent(new CustomEvent('rf:issue-row-updated', { bubbles: true, detail: { field: field, issueId: issueId(tr) } }));
  }
  function fill(td, html) {
    td.innerHTML = html == null ? '' : html;
    td.classList.remove('rf-has-av');
    td.removeAttribute('data-rf-st');
  }
  function setRowClasses(tr, cls) {
    tr.className.split(/\s+/).forEach(function (c) { if (CORE.test(c)) tr.classList.remove(c); });
    String(cls || '').split(/\s+/).forEach(function (c) { if (c) tr.classList.add(c); });
  }
  function flash(td) {
    td.classList.add('rf-ie-ok');
    setTimeout(function () { td.classList.remove('rf-ie-ok'); }, 1200);
  }
  function openIssue(tr) {
    var s = tr.querySelector('td.subject');
    var table = tr.closest('table');
    if (!s || !table || !table.getAttribute('data-rf-nav')) return false;
    s.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    return true;
  }
  function cellFor(tr, field) {
    if (field === 'description') {
      var n = tr.nextElementSibling;
      return n && !n.classList.contains('issue') ? n.querySelector('td.description') : null;
    }
    var c = CF.test(field) ? field : CLASS_OF[field];
    return c ? tr.querySelector('td.' + c) : null;
  }
  function start(td) {
    var tr = td.parentNode, id = issueId(tr), field = fieldOf(td);
    if (!id || !field || td.classList.contains('rf-ie-editing') || td.getAttribute('aria-busy')) return;
    if (E.isDirty() && !window.confirm(E.cfg.i18n.discardAny)) return;
    var table = tr.closest('table');
    var th = table && table.querySelector('th.' + (CF.test(field) ? field : CLASS_OF[field]));
    E.begin({ issueId: id, field: field, host: td, layout: 'overlay', context: 'list', label: th && th.textContent.trim(),
      openIssue: function () { return openIssue(tr); },
      restore: function (html, updated) { fill(td, html); if (!updated) changed(tr, field); } });
  }
  function bind(table) {
    table.setAttribute('data-rf-inline', '1');
    table.addEventListener('dblclick', function (e) {
      if (e.target.closest('input, select, button, textarea')) return;
      var td = e.target.closest('td');
      if (!td || !fieldOf(td) || !td.parentNode.classList.contains('issue')) return;
      var s = window.getSelection && window.getSelection();
      if (s && s.removeAllRanges) s.removeAllRanges();
      start(td);
    });
    table.addEventListener('click', function (e) {
      var a = e.target.closest('a');
      if (!a) return;
      if (a === pass) { pass = null; return; }
      var td = a.closest('td');
      if (!td || !fieldOf(td) || !td.parentNode.classList.contains('issue')) return;
      if (td.classList.contains('subject') && table.getAttribute('data-rf-nav')) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      clearTimeout(pending);
      if (e.detail >= 2) return;
      pending = setTimeout(function () { pending = null; pass = a; a.click(); pass = null; }, DELAY);
    });
  }
  document.addEventListener('rf:issue-updated', function (e) {
    var d = e.detail || {};
    var tr = document.getElementById('issue-' + d.issueId);
    if (!tr || !tr.classList.contains('issue')) return;
    var td = cellFor(tr, d.field);
    if (!td) return;
    fill(td, d.html);
    if (d.row_classes) setRowClasses(tr, d.row_classes);
    if (!d.conflict) flash(td);
    changed(tr, d.field);
  });
  function init() {
    var tables = document.querySelectorAll('#content table.issues');
    for (var i = 0; i < tables.length; i++) if (tables[i].querySelector('tr.issue')) bind(tables[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
