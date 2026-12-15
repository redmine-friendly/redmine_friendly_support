// Calendar "Due dates only" toggle (redmine_friendly_support, setting
// calendar_start_chips). Core draws a multi-day issue twice (start day and
// due day); in due-only mode the start-day chip of issues listed in
// cfg.hide (those that have a due date) is hidden. The choice is saved per
// user via PATCH cfg.url (due_only=1|0); the page reflects it immediately.
(function () {
  'use strict';

  function issueId(ev) {
    var a = ev.querySelector('a.issue[href]');
    var m = a && /\/issues\/(\d+)/.exec(a.getAttribute('href'));
    return m ? m[1] : null;
  }

  function init() {
    var cfg = window.RedmineFriendlyCalendarDueOnly;
    var cal = document.querySelector('#content ul.cal');
    if (!cfg || !cal) return;
    var root = document.documentElement;
    var i18n = cfg.i18n || {};
    var hide = {};
    (cfg.hide || []).forEach(function (id) { hide[String(id)] = true; });

    Array.prototype.forEach.call(cal.querySelectorAll('div.issue.starting:not(.ending)'), function (ev) {
      if (hide[issueId(ev)]) ev.classList.add('rfs-cal-start');
    });
    Array.prototype.forEach.call(cal.querySelectorAll('li.calbody'), function (li) {
      if (li.querySelector('div.issue.rfs-cal-start') &&
          !li.querySelector('div.issue:not(.rfs-cal-start), span.icon-package')) {
        li.classList.add('rfs-cal-only-start');
      }
    });

    var btn = null;
    function apply(on) {
      root.classList.toggle('rfs-due-only', on);
      if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    function save(on) {
      var h = {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
      };
      var meta = document.querySelector('meta[name="csrf-token"]');
      if (meta) h['X-CSRF-Token'] = meta.getAttribute('content');
      return window.fetch(cfg.url, {
        method: 'PATCH', credentials: 'same-origin', headers: h, body: 'due_only=' + (on ? '1' : '0')
      }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); });
    }

    function toast(text) {
      var old = document.getElementById('rfs-cal-toast');
      if (old) old.parentNode.removeChild(old);
      var t = document.createElement('div');
      t.id = 'rfs-cal-toast';
      t.className = 'rfs-cal-toast rfs-cal-toast--error';
      t.setAttribute('role', 'alert');
      t.textContent = text;
      document.body.appendChild(t);
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 8000);
    }

    if (cfg.toggle && window.fetch) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rfs-cal-dueonly';
      btn.textContent = i18n.label || 'Due dates only';
      if (i18n.title) btn.title = i18n.title;
      var head = document.querySelector('#content .rf-cal-head');
      if (head) {
        head.insertBefore(btn, head.querySelector('button.rf-qt-btn'));
      } else {
        var bar = document.createElement('p');
        bar.className = 'rfs-cal-dueonly-bar';
        bar.appendChild(btn);
        var anchor = cal.closest('form') || cal;
        anchor.parentNode.insertBefore(bar, anchor);
      }
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        var on = !root.classList.contains('rfs-due-only');
        apply(on);
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        save(on).catch(function () {
          apply(!on);
          toast(i18n.error || 'Error');
        }).then(function () {
          btn.disabled = false;
          btn.removeAttribute('aria-busy');
        });
      });
    }
    apply(!!cfg.on);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
