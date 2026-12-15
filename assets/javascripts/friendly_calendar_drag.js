// Calendar drag and drop (redmine_friendly_support, setting calendar_drag).
// Config comes from the view_calendars_show_bottom hook. Core draws an issue
// chip on its start day (.starting) and on its due day (.ending): dragging the
// start chip moves start_date, the due chip moves due_date, a one-day chip
// (.starting.ending) moves both. Saves via PATCH /friendly/issues/:id/dates,
// then reloads so core re-renders the grid (incl. rescheduled followers);
// an Undo toast survives the reload through sessionStorage.
(function () {
  'use strict';
  var KEY = 'rfs.calendarDrag';

  function parse(s) { var p = String(s).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function shift(s, n) { var d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function days(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); }

  function init() {
    var cfg = window.RedmineFriendlyCalendarDrag;
    var cal = document.querySelector('#content ul.cal');
    if (!cfg || !cal || !window.fetch || !cfg.issues) return;
    var i18n = cfg.i18n || {};
    var cells = Array.prototype.slice.call(cal.querySelectorAll('li.calbody'));
    var wide = window.matchMedia ? window.matchMedia('(min-width: 900px)') : { matches: true };
    var drag = null, target = null;

    function cellDate(li) {
      var i = cells.indexOf(li);
      return i < 0 ? null : shift(cfg.firstDay, i);
    }

    function info(ev) {
      var a = ev.querySelector('a.issue[href]');
      var m = a && /\/issues\/(\d+)/.exec(a.getAttribute('href'));
      var it = m && cfg.issues[m[1]];
      if (!it) return null;
      var st = ev.classList.contains('starting'), en = ev.classList.contains('ending');
      var kind = st && en ? 'both' : st ? 'start' : en ? 'due' : null;
      if (!kind || (kind !== 'due' && !it.s) || (kind !== 'start' && !it.d)) return null;
      return { id: m[1], kind: kind, it: it, link: a };
    }

    function mark() {
      cells.forEach(function (li) {
        Array.prototype.forEach.call(li.querySelectorAll('div.issue'), function (ev) {
          var x = info(ev), on = !!x && wide.matches;
          ev.setAttribute('draggable', on ? 'true' : 'false');
          ev.classList.toggle('rfs-cal-draggable', on);
          if (x && on) x.link.setAttribute('draggable', 'false');
          else if (x) x.link.removeAttribute('draggable');
        });
      });
    }

    function payload(x, date, from) {
      if (!date || !from) return null;
      var delta = days(from, date), it = x.it;
      if (!delta) return null;
      if (x.kind === 'start') return it.due && date > it.due ? null : { start_date: date };
      if (x.kind === 'due') return it.start && date < it.start ? null : { due_date: date };
      return { start_date: shift(it.start, delta), due_date: shift(it.due, delta) };
    }

    function save(id, attrs) {
      var body = new URLSearchParams();
      Object.keys(attrs).forEach(function (k) { body.append('issue[' + k + ']', attrs[k] || ''); });
      var h = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      };
      var meta = document.querySelector('meta[name="csrf-token"]');
      if (meta) h['X-CSRF-Token'] = meta.getAttribute('content');
      return window.fetch(cfg.url.replace('__ID__', id), {
        method: 'PATCH', credentials: 'same-origin', headers: h, body: body.toString()
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error((j.errors || []).join(' ') || i18n.error || 'Error');
          return j;
        });
      });
    }

    function toast(text, isError, action) {
      var old = document.getElementById('rfs-cal-toast');
      if (old) old.parentNode.removeChild(old);
      var t = document.createElement('div');
      t.id = 'rfs-cal-toast';
      t.className = 'rfs-cal-toast' + (isError ? ' rfs-cal-toast--error' : '');
      t.setAttribute('role', isError ? 'alert' : 'status');
      var s = document.createElement('span');
      s.textContent = text;
      t.appendChild(s);
      if (action) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = action.label;
        b.addEventListener('click', action.run);
        t.appendChild(b);
      }
      document.body.appendChild(t);
      if (!isError) setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 10000);
      return t;
    }

    function fail(err) { toast((err && err.message) || i18n.error, true); }
    function remember(v) { try { window.sessionStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
    function recall() {
      try {
        var v = window.sessionStorage.getItem(KEY);
        window.sessionStorage.removeItem(KEY);
        return v ? JSON.parse(v) : null;
      } catch (e) { return null; }
    }
    function clearTarget() {
      if (target) target.classList.remove('rfs-cal-drop');
      target = null;
    }
    function dropTarget(e) {
      var li = e.target && e.target.closest ? e.target.closest('li.calbody') : null;
      return li && cal.contains(li) ? li : null;
    }

    cal.addEventListener('dragstart', function (e) {
      var ev = e.target && e.target.closest ? e.target.closest('div.rfs-cal-draggable') : null;
      var x = ev && info(ev);
      var from = ev && cellDate(ev.closest('li.calbody'));
      if (!x || !from) return;
      drag = { x: x, from: from, el: ev };
      ev.classList.add('rfs-cal-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', '#' + x.id); } catch (err) {}
      }
    });

    cal.addEventListener('dragend', function () {
      if (drag) drag.el.classList.remove('rfs-cal-dragging');
      clearTarget();
      drag = null;
    });

    cal.addEventListener('dragover', function (e) {
      if (!drag) return;
      var li = dropTarget(e);
      if (li !== target) clearTarget();
      if (!li || !payload(drag.x, cellDate(li), drag.from)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      target = li;
      li.classList.add('rfs-cal-drop');
    });

    cal.addEventListener('drop', function (e) {
      if (!drag) return;
      var li = dropTarget(e);
      var x = drag.x, p = li && payload(x, cellDate(li), drag.from);
      clearTarget();
      if (!p) return;
      e.preventDefault();
      var undo = {};
      Object.keys(p).forEach(function (k) { undo[k] = k === 'start_date' ? x.it.start : x.it.due; });
      drag.el.classList.add('rfs-cal-saving');
      var el = drag.el;
      p.lock_version = x.it.v;
      save(x.id, p).then(function (j) {
        if (j && j.lock_version != null) undo.lock_version = j.lock_version;
        remember({ id: x.id, undo: undo });
        window.location.reload();
      }, function (err) {
        el.classList.remove('rfs-cal-saving');
        fail(err);
      });
    });

    if (wide.addEventListener) wide.addEventListener('change', mark);
    mark();

    var last = recall();
    if (last && last.undo) {
      toast(i18n.moved, false, {
        label: i18n.undo,
        run: function () {
          save(last.id, last.undo).then(function () {
            remember({ reverted: true });
            window.location.reload();
          }, fail);
        }
      });
    } else if (last && last.reverted) {
      toast(i18n.reverted, false);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
