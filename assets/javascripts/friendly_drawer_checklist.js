(function () {
  'use strict';

  function cfg() {
    var c = window.RedmineFriendlySupportConfig;
    return (c && c.drawer && c.drawer.i18n) || {};
  }

  function csrfHeaders() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    var h = { 'X-Requested-With': 'XMLHttpRequest', 'Accept': 'text/html',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' };
    if (meta) h['X-CSRF-Token'] = meta.getAttribute('content');
    return h;
  }

  function grow(el) {
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight + el.offsetHeight - el.clientHeight) + 'px';
  }

  function showError(section, msg) {
    var box = section.querySelector('.rf-check-add-error');
    if (!box) return;
    box.textContent = msg || cfg().saveError || '';
    box.hidden = !box.textContent;
  }

  function current(url) {
    var list = document.querySelectorAll('.rf-drawer-checklist[data-add-url]');
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-add-url') === url) return list[i];
    }
    return null;
  }

  function swap(section, body) {
    var tpl = document.createElement('template');
    tpl.innerHTML = body.trim();
    var fresh = tpl.content.firstElementChild;
    if (fresh && section.parentNode) section.parentNode.replaceChild(fresh, section);
    return fresh;
  }

  function send(section, method, url, body, focusId) {
    if (section.getAttribute('aria-busy') === 'true') return Promise.resolve(false);
    var key = section.getAttribute('data-add-url');
    section.setAttribute('aria-busy', 'true');
    showError(section, '');
    return window.fetch(url, { method: method, credentials: 'same-origin', headers: csrfHeaders(), body: body })
      .then(function (r) {
        return r.text().then(function (text) {
          if (!section.isConnected) section = current(key);
          if (!section) return false;
          section.removeAttribute('aria-busy');
          if (!r.ok) { showError(section, r.status === 422 ? text : ''); return false; }
          var fresh = swap(section, text);
          var target = fresh && focusId && fresh.querySelector('.rf-check-item[data-item-id="' + focusId + '"] .rf-check-label');
          if (target) target.focus();
          return true;
        });
      })
      .catch(function () {
        section.removeAttribute('aria-busy');
        showError(section, '');
        return false;
      });
  }

  function itemUrl(section, item) {
    return section.getAttribute('data-item-url-template').replace('__ITEM__', item.getAttribute('data-item-id'));
  }

  function ids(section) {
    return Array.prototype.map.call(section.querySelectorAll('.rf-check-item[data-item-id]'), function (i) {
      return i.getAttribute('data-item-id');
    });
  }

  function reorder(section, order, focusId) {
    var body = order.map(function (id) { return 'ids[]=' + encodeURIComponent(id); }).join('&');
    send(section, 'POST', section.getAttribute('data-reorder-url'), body, focusId);
  }

  function editable(el) {
    var section = el.closest('.rf-drawer-checklist');
    return section && section.getAttribute('data-item-url-template') ? section : null;
  }

  function rename(label) {
    var item = label.closest('.rf-check-item');
    var section = editable(item);
    if (!section || item.querySelector('.rf-check-edit')) return;
    var old = label.textContent;
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'rf-check-edit';
    input.maxLength = 512;
    input.value = old;
    item.replaceChild(input, label);
    input.focus();
    input.select();
    var done = false;
    function finish(save) {
      if (done) return;
      done = true;
      var v = input.value.trim();
      if (save && v && v !== old) {
        send(section, 'PATCH', itemUrl(section, item), 'subject=' + encodeURIComponent(v), item.getAttribute('data-item-id'))
          .then(function (ok) { if (!ok && input.isConnected) { done = false; input.focus(); } });
        return;
      }
      if (input.parentNode) item.replaceChild(label, input);
      label.focus();
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', function () { finish(true); });
  }

  function move(label, delta) {
    var item = label.closest('.rf-check-item');
    var section = editable(item);
    if (!section) return;
    var order = ids(section), id = item.getAttribute('data-item-id');
    var i = order.indexOf(id), j = i + delta;
    if (i < 0 || j < 0 || j >= order.length) return;
    order.splice(i, 1);
    order.splice(j, 0, id);
    reorder(section, order, id);
  }

  var dragged = null;

  function finish(input) {
    input.readOnly = false;
    input.removeAttribute('aria-busy');
  }

  function add(input) {
    var section = input.closest('.rf-drawer-checklist');
    var url = section && section.getAttribute('data-add-url');
    var text = input.value;
    if (!url || input.getAttribute('aria-busy') === 'true' || !text.trim()) return;
    input.readOnly = true;
    input.setAttribute('aria-busy', 'true');
    showError(section, '');
    window.fetch(url, { method: 'POST', credentials: 'same-origin', headers: csrfHeaders(),
      body: 'text=' + encodeURIComponent(text) })
      .then(function (r) {
        return r.text().then(function (body) {
          if (!section.isConnected) section = current(url);
          if (!section) return;
          if (!r.ok) {
            finish(input);
            showError(section, r.status === 422 ? body : '');
            return;
          }
          var tpl = document.createElement('template');
          tpl.innerHTML = body.trim();
          var fresh = tpl.content.firstElementChild;
          if (!fresh) { finish(input); return; }
          section.parentNode.replaceChild(fresh, section);
          var next = fresh.querySelector('.rf-check-add');
          if (next) next.focus();
        });
      })
      .catch(function () {
        finish(input);
        showError(section, '');
      });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest) return;
    var del = t.closest('.rf-drawer-checklist .rf-check-del');
    if (del) {
      var section = editable(del);
      if (section) send(section, 'DELETE', itemUrl(section, del.closest('.rf-check-item')), null);
      return;
    }
    var label = t.closest('.rf-drawer-checklist .rf-check-label');
    if (label && editable(label)) rename(label);
  });

  document.addEventListener('keydown', function (e) {
    var l = e.target;
    if (!l.matches || !l.matches('.rf-drawer-checklist .rf-check-label') || !editable(l)) return;
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); rename(l); }
    else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(l, e.key === 'ArrowUp' ? -1 : 1); }
  });

  document.addEventListener('dragstart', function (e) {
    var item = e.target.closest && e.target.closest('.rf-drawer-checklist .rf-check-item[draggable]');
    if (!item || !editable(item)) return;
    dragged = item;
    item.classList.add('rf-check-item--drag');
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.getAttribute('data-item-id')); }
  });

  document.addEventListener('dragend', function () {
    if (dragged) dragged.classList.remove('rf-check-item--drag');
    dragged = null;
  });

  document.addEventListener('dragover', function (e) {
    var item = dragged && e.target.closest && e.target.closest('.rf-check-item');
    if (item && item !== dragged && item.parentNode === dragged.parentNode) e.preventDefault();
  });

  document.addEventListener('drop', function (e) {
    var item = dragged && e.target.closest && e.target.closest('.rf-check-item');
    if (!item || item === dragged || item.parentNode !== dragged.parentNode) return;
    e.preventDefault();
    var section = editable(item);
    var id = dragged.getAttribute('data-item-id');
    var order = ids(section).filter(function (x) { return x !== id; });
    var rect = item.getBoundingClientRect();
    order.splice(order.indexOf(item.getAttribute('data-item-id')) + (e.clientY > rect.top + rect.height / 2 ? 1 : 0), 0, id);
    reorder(section, order, id);
  });

  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (!t.matches || !t.matches('.rf-drawer-checklist .rf-check-add')) return;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    add(t);
  });

  document.addEventListener('input', function (e) {
    if (e.target.matches && e.target.matches('.rf-drawer-checklist .rf-check-add')) grow(e.target);
  });
})();
