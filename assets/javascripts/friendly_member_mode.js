(function () {
  'use strict';

  function init() {
    var tpl = document.querySelector('template[data-rf-member-groups]');
    if (!tpl) return;
    var ds = tpl.dataset;
    var box = document.querySelector('.rf-ov-roles');
    var head = null;
    var themed = !!box;
    if (box) {
      var card = box.closest('.rf-ov-card');
      head = card && card.querySelector('.rf-ov-card-head');
    } else {
      if (document.documentElement.classList.contains('rf-overview')) return;
      box = document.querySelector('.members.box');
      if (!box) return;
      head = box.querySelector('h3');
    }
    var allLines = Array.prototype.filter.call(box.children, function (n) { return n.tagName === 'P'; });
    if (!allLines.length) return;
    var groupLines = Array.prototype.map.call(tpl.content.querySelectorAll('p'), function (p) {
      var n = document.importNode(p, true);
      if (themed) n.className = 'rf-ov-role';
      return n;
    });
    var current = allLines;
    var mode = ds.mode === 'groups' ? 'groups' : 'all';
    var btns = {};
    var seg = null;
    var status = null;

    function show(lines) {
      if (lines === current) return;
      var ref = current[0];
      lines.forEach(function (l) { box.insertBefore(l, ref); });
      current.forEach(function (l) { if (l.parentNode) l.parentNode.removeChild(l); });
      current = lines;
    }

    function apply(m) {
      mode = m;
      show(m === 'groups' ? groupLines : allLines);
      Object.keys(btns).forEach(function (k) { btns[k].setAttribute('aria-pressed', String(k === m)); });
    }

    function busy(on) {
      Object.keys(btns).forEach(function (k) { btns[k].disabled = on; });
      if (on) seg.setAttribute('aria-busy', 'true');
      else seg.removeAttribute('aria-busy');
    }

    function save(m) {
      var h = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      };
      var meta = document.querySelector('meta[name="csrf-token"]');
      if (meta) h['X-CSRF-Token'] = meta.getAttribute('content');
      return window.fetch(ds.url, {
        method: 'PATCH', credentials: 'same-origin', headers: h, body: 'mode=' + m
      }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); });
    }

    box.addEventListener('click', function (e) {
      var b = e.target.closest('.rf-mm-toggle');
      if (!b || !box.contains(b)) return;
      var t = document.getElementById(b.getAttribute('aria-controls'));
      if (!t) return;
      var open = t.hidden;
      t.hidden = !open;
      b.setAttribute('aria-expanded', String(open));
    });

    if (ds.toggle === '1' && head && window.fetch) {
      head.classList.add('rf-mm-head');
      seg = document.createElement('span');
      seg.className = 'rf-mm-seg';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', ds.label || '');
      ['all', 'groups'].forEach(function (k) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'rf-mm-seg-btn';
        b.textContent = ds[k] || k;
        b.addEventListener('click', function () {
          if (b.disabled || k === mode) return;
          var prev = mode;
          status.textContent = '';
          apply(k);
          busy(true);
          save(k).catch(function () {
            apply(prev);
            status.textContent = ds.error || 'Error';
          }).then(function () { busy(false); });
        });
        btns[k] = b;
        seg.appendChild(b);
      });
      status = document.createElement('span');
      status.className = 'rf-mm-status';
      status.setAttribute('role', 'status');
      head.appendChild(seg);
      head.appendChild(status);
    }
    apply(mode);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
