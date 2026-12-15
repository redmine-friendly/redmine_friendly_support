(function () {
  'use strict';
  var cfg = window.RedmineFriendlyPins;
  if (!cfg || !window.fetch || !window.FormData || !document.querySelector) return;
  var doc = document;
  var i18n = cfg.i18n || {};

  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function csrf() { var m = $('meta[name="csrf-token"]'); return m ? m.getAttribute('content') : ''; }
  function isOn(form) { var b = $('button', form); return !!b && b.getAttribute('aria-pressed') === 'true'; }
  function formsFor(id) { return $$('form.friendly-pin-toggle[data-issue-id="' + id + '"]'); }

  function setState(form, on) {
    var btn = $('button', form);
    var label = form.getAttribute(on ? 'data-unpin-label' : 'data-pin-label') || '';
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('friendly-pin-on', on);
      btn.title = label;
      var span = $('.friendly-pin-label', btn);
      if (span) span.textContent = label;
    }
    var m = $('input[name="_method"]', form);
    if (on && !m) {
      m = doc.createElement('input');
      m.type = 'hidden';
      m.name = '_method';
      form.insertBefore(m, form.firstChild);
    }
    if (on) m.value = 'delete';
    else if (m) m.parentNode.removeChild(m);
  }

  function clearError() { var old = $('.friendly-pin-alert'); if (old) old.parentNode.removeChild(old); }
  function showError(form, text) {
    clearError();
    var box = doc.createElement('div');
    box.className = 'friendly-pin-alert flash error';
    box.setAttribute('role', 'alert');
    box.textContent = text || i18n.error || '';
    form.parentNode.insertBefore(box, form.nextSibling);
  }

  function markActive(nav) {
    var path = (doc.location && doc.location.pathname) || '';
    $$('a.friendly-pinned-link', nav).forEach(function (a) {
      a.classList.toggle('rf-fav-active', a.getAttribute('href') === path);
    });
  }

  function renderSidebar(pins) {
    var nav = doc.getElementById('friendly-pinned');
    var list = nav && $('.friendly-pinned-links', nav);
    if (!list || !Array.isArray(pins)) return;
    while (list.firstChild) list.removeChild(list.firstChild);
    var n = 0;
    pins.forEach(function (p) {
      var url = String(p && p.url || '');
      if (!/^\/(?!\/)/.test(url)) return;
      var a = doc.createElement('a');
      a.className = 'rf-fav-link friendly-pinned-link';
      a.setAttribute('href', url);
      a.title = String(p.project) + ' - #' + p.id + ' ' + String(p.subject);
      var icon = doc.createElement('span');
      icon.className = 'friendly-pinned-icon';
      icon.setAttribute('aria-hidden', 'true');
      var name = doc.createElement('span');
      name.className = 'rf-fav-name';
      name.textContent = String(p.subject);
      a.appendChild(icon);
      a.appendChild(name);
      list.appendChild(a);
      n++;
    });
    nav.setAttribute('data-count', String(n));
    if (nav.classList.contains('rf-pinned')) nav.hidden = n === 0;
    markActive(nav);
  }

  function placeButton() {
    var form = $('#content div.issue.details form.friendly-pin-toggle');
    var bar = $('#content > .contextual');
    if (form && bar) bar.insertBefore(form, bar.firstChild);
  }

  function placeSidebar() {
    var nav = doc.getElementById('friendly-pinned');
    var side = doc.getElementById('rf-sidebar');
    if (!nav || !side) return;
    var after = $('.rf-favorites', side) || $('.rf-navlist', side);
    side.insertBefore(nav, after ? after.nextSibling : side.firstChild);
    nav.classList.add('rf-pinned');
    nav.hidden = nav.getAttribute('data-count') === '0';
    markActive(nav);
  }

  function place() { placeButton(); placeSidebar(); }

  function onSubmit(e) {
    var form = e.target;
    if (!form || !form.classList || !form.classList.contains('friendly-pin-toggle')) return;
    e.preventDefault();
    var btn = $('button', form);
    if (!btn || btn.disabled) return;
    var id = form.getAttribute('data-issue-id');
    var was = isOn(form);
    var hadFocus = doc.activeElement === btn;
    var body = new FormData(form);
    clearError();
    formsFor(id).forEach(function (f) { setState(f, !was); });
    btn.disabled = true;
    window.fetch(form.action, {
      method: 'POST', body: body, credentials: 'same-origin',
      headers: { 'Accept': 'application/json', 'X-CSRF-Token': csrf(), 'X-Requested-With': 'XMLHttpRequest' }
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) throw data;
        if (typeof data.pinned !== 'boolean') throw {};
        return data;
      });
    }).then(function (data) {
      var on = !!data.pinned;
      formsFor(id).forEach(function (f) { setState(f, on); });
      renderSidebar(data.pins);
    }, function (err) {
      formsFor(id).forEach(function (f) { setState(f, was); });
      if (form.isConnected) showError(form, err && err.error);
    }).then(finish, finish);
    function finish() {
      btn.disabled = false;
      if (hadFocus && btn.isConnected && (!doc.activeElement || doc.activeElement === doc.body)) btn.focus();
    }
  }

  doc.addEventListener('submit', onSubmit);
  doc.addEventListener('DOMContentLoaded', function () { setTimeout(place, 0); });
  window.RedmineFriendlyPinsApi = { place: place };
})();
