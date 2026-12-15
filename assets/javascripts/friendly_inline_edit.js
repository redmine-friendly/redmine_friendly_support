(function () {
  'use strict';
  var C = window.RedmineFriendlyInlineEdit;
  if (!C || !window.fetch) return;
  var DATES = /^(due_date|start_date)$/;
  var STOP = ['click', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'keydown'];
  var rows = {};
  var lastLock = {};
  var editors = {};
  var open = null;
  var toastEl = null;
  var gen = 0;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function token() {
    var m = document.querySelector('meta[name="csrf-token"]');
    return m ? m.getAttribute('content') : '';
  }
  function preview(ev) {
    var a = ev.target.closest && ev.target.closest('div.jstTabs a.tab-preview');
    var url = a && a.getAttribute('data-url'), jst = a && a.closest('.jstBlock');
    var ta = jst && jst.querySelector('.wiki-edit'), out = jst && jst.querySelector('.wiki-preview');
    if (!url || !ta || !out) return;
    window.fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': token() },
      body: 'text=' + encodeURIComponent(ta.value)
    }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (h) {
      out.innerHTML = h;
      if (typeof window.setupWikiTableSortableHeader === 'function') window.setupWikiTableSortableHeader();
    }, function () {});
  }
  function queue(id, fn) {
    var p = rows[id] ? rows[id].then(fn) : new Promise(function (r) { r(fn()); });
    var t = rows[id] = p.then(idle, idle);
    function idle() { if (rows[id] === t) delete rows[id]; }
    return p;
  }
  function qs(ctx) {
    return ctx.context && ctx.context !== 'drawer' ? '?context=' + encodeURIComponent(ctx.context) : '';
  }
  function eachEditor(root, fn) {
    var ck = window.CKEDITOR, all = ck && ck.instances, m = ck5Map();
    if (!root) return;
    if (all) Object.keys(all).forEach(function (k) {
      var i = all[k], e = i && i.element && i.element.$;
      if (e && root.contains(e)) { try { fn(i); } catch (x) {} }
    });
    if (m) m.forEach(function (i, id) {
      var e = i && i.sourceElement;
      if (e && root.contains(e)) { try { fn(i, id); } catch (x) {} }
    });
  }
  function ck5Map() {
    var r = window.RedmineCKEditor, m = r && r.instances;
    return m && typeof m.forEach === 'function' && typeof m.get === 'function' ? m : null;
  }
  function syncEditors(root) { eachEditor(root, function (i, id) { if (id) i._redmineFlush(); else i.updateElement(); }); }
  function destroyEditors(root) {
    var r = window.RedmineCKEditor, m = ck5Map();
    eachEditor(root, function (i, id) { if (id) i._redmineInitialData = i.getData(); else i.destroy(); });
    if (!root || !r || typeof r.destroy !== 'function') return;
    [].forEach.call(root.querySelectorAll('textarea[id]'), function (t) {
      var e = m && m.get(t.id);
      if (e && e.sourceElement !== t) return;
      try {
        var p = r.destroy(t.id);
        if (p && p.then) p.then(null, function () {});
      } catch (x) {}
    });
  }
  function req(method, id, field, body, ctx) {
    var h = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': token() };
    var opt = { method: method, credentials: 'same-origin', headers: h };
    if (body) {
      h['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      opt.body = body;
    }
    return window.fetch(C.url.replace('__ID__', id).replace('__FIELD__', field) + qs(ctx || {}), opt).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        return { status: r.status, ok: r.ok && !r.redirected, data: j };
      });
    }, function () { return { status: 0, ok: false, data: null }; });
  }
  function kind(res) {
    var coded = res.data && res.data.code;
    if (res.ok && res.data) return 'ok';
    if (res.status === 0 || res.status >= 500) return 'net';
    if (res.status === 409 && coded) return 'conflict';
    if (!coded) return 'auth';
    return 'error';
  }
  function hideToast() {
    if (!toastEl) return;
    toastEl.hidden = true;
    clearTimeout(toastEl.rfT);
  }
  function toast(msg, action, fn) {
    if (!toastEl) {
      toastEl = el('div', 'rf-ie-toast');
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = '';
    toastEl.appendChild(el('span', null, msg));
    if (action) {
      var b = el('button', 'rf-ie-act', action);
      b.type = 'button';
      b.addEventListener('click', function () { hideToast(); fn(); });
      toastEl.appendChild(b);
    }
    var x = el('button', 'rf-ie-x', '\u00d7');
    x.type = 'button';
    x.setAttribute('aria-label', C.i18n.close);
    x.addEventListener('click', hideToast);
    toastEl.appendChild(x);
    toastEl.hidden = false;
    clearTimeout(toastEl.rfT);
    toastEl.rfT = setTimeout(hideToast, 6000);
  }
  function openIssue(ctx) {
    if (!(ctx.openIssue && ctx.openIssue())) window.location.assign(C.url.replace(/friendly\/issues\/__ID__.*$/, 'issues/' + ctx.issueId));
  }
  function report(k, data, ctx, retry) {
    if (k === 'auth') return toast(C.i18n.expired);
    if (k === 'net') return toast(C.i18n.error, C.i18n.retry, retry);
    var msg = (data && data.errors && data.errors.join(' ')) || C.i18n.error;
    if (data && data.open_issue) return toast(msg, C.i18n.openIssue, function () { openIssue(ctx); });
    toast(msg);
  }
  function build(ctx, d) {
    var e;
    if (d.options) {
      e = el('select');
      var grp = null;
      d.options.forEach(function (o) {
        var opt = el('option', null, o.label);
        opt.value = o.value == null ? '' : String(o.value);
        if (o.group) {
          if (!grp) { grp = el('optgroup'); grp.label = C.i18n.groups; e.appendChild(grp); }
          grp.appendChild(opt);
        } else e.appendChild(opt);
      });
    } else {
      e = el('input');
      e.type = DATES.test(ctx.field) ? 'date' : 'text';
      if (ctx.field === 'subject') e.maxLength = 255;
      if (d.required) e.required = true;
    }
    e.value = d.value == null ? '' : String(d.value);
    e.className = 'rf-ie-input';
    e.setAttribute('aria-label', ctx.label || ctx.field);
    return e;
  }
  function release(ctx, html, updated) {
    destroyEditors(ctx.box);
    if (ctx.box && ctx.box.parentNode) ctx.box.parentNode.removeChild(ctx.box);
    ctx.box = null;
    ctx.host.classList.remove('rf-ie-editing');
    ctx.host.removeAttribute('aria-busy');
    ctx.restore(html, updated);
  }
  function announce(ctx, d, conflict) {
    if (d.lock_version != null) lastLock[ctx.issueId] = d.lock_version;
    document.dispatchEvent(new CustomEvent('rf:issue-updated', { detail: {
      issueId: ctx.issueId, field: ctx.field, value: d.value, html: d.html, drawer_html: d.drawer_html,
      drawer_fields: d.drawer_fields, row_classes: d.row_classes, lock_version: d.lock_version, conflict: conflict,
      detail: d.detail } }));
  }
  function save(ctx, value, lock, base) {
    var h = ctx.host, id = ctx.issueId, field = ctx.field;
    var parts = typeof value === 'string' ? ['issue%5B' + field + '%5D=' + encodeURIComponent(value)]
      : value.pairs.map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]); });
    parts.push('issue%5Block_version%5D=' + encodeURIComponent(lock));
    var body = parts.join('&');
    if (h.rfEd) h.rfEd.cancel();
    h.setAttribute('aria-busy', 'true');
    return queue(id, function () { return req('PATCH', id, field, body, ctx); }).then(function (res) {
      var k = kind(res), d = res.data;
      if (k !== 'ok' && ctx.keep && h.isConnected && !ctx.dropped) {
        h.removeAttribute('aria-busy');
        if (k !== 'conflict') { ctx.keep(); return report(k, d, ctx, ctx.resend); }
        ctx.keep(d.lock_version);
        announce(ctx, d, true);
        return toast(C.i18n.conflict, C.i18n.overwrite, ctx.resend);
      }
      if (ctx.idle) ctx.idle();
      if (k === 'ok' || k === 'conflict') {
        release(ctx, d.html, true);
        announce(ctx, d, k === 'conflict');
        if (k === 'conflict') toast(C.i18n.conflict, C.i18n.overwrite, function () { save(ctx, value, d.lock_version, d.html); });
        return;
      }
      release(ctx, base, false);
      report(k, d, ctx, function () { save(ctx, value, lock, base); });
    });
  }
  function edit(ctx, d) {
    var h = ctx.host, field = ctx.field, base = d.html;
    var initial = d.value == null ? '' : String(d.value);
    var lazy = field === 'subject' || DATES.test(field);
    var done = false, input = null, custom = null, s2 = false, lock = d.lock_version;
    var jq = window.jQuery;
    var server = d.input_html != null;
    var box = el('span', 'rf-ie-box' + (ctx.layout === 'flow' ? ' rf-ie-flow' : '') +
      (server && ctx.layout === 'overlay' && d.input_kind !== 'inline' ? ' rf-ie-pop' : ''));
    STOP.forEach(function (t) { box.addEventListener(t, function (ev) { ev.stopPropagation(); }); });
    box.addEventListener('click', preview);
    var ed = {
      cancel: cancel,
      close: function () { if (lazy) commit(); else cancel(); },
      dirty: function () { return !!ed.busy || (!done && !!custom && !!custom.dirty()); }
    };
    function finish() {
      done = true;
      h.rfEd = null;
      if (open === ed) open = null;
      if (s2) {
        try { jq(input).select2('close'); } catch (e) {}
        setTimeout(function () { try { jq(input).select2('destroy'); } catch (e) {} }, 0);
      }
    }
    function idle() {
      ed.busy = false;
      if (open === ed) open = null;
    }
    function cancel() {
      if (ed.busy) { ctx.dropped = true; return idle(); }
      if (done) return;
      finish();
      release(ctx, base, false);
    }
    function commit(v) {
      if (done) return;
      var val = custom ? (v && v.pairs ? v : v == null ? '' : String(v)) : input.value;
      if (DATES.test(field)) {
        var y = parseInt(val.slice(0, 4), 10);
        if (input.validity && input.validity.badInput) return cancel();
        if (val && (y < 1900 || y > 9999)) { cancel(); return toast(C.i18n.error); }
      }
      if (val === initial) return cancel();
      if (ctx.keep) {
        done = ed.busy = true;
        h.rfEd = null;
        ctx.dropped = false;
      } else finish();
      if (input) input.disabled = true;
      save(ctx, val, lock, base);
    }
    if (server || field === 'description') {
      custom = editors[server ? 'html' : 'description'](d, { commit: commit, cancel: cancel }, ctx);
      box.appendChild(custom.el);
      if (custom.keepOnError) {
        ctx.keep = function (l) {
          if (l != null) lock = l;
          done = ed.busy = false;
          open = ed;
          h.rfEd = ed;
        };
        ctx.idle = idle;
        ctx.resend = function () { if (!done) custom.save(); };
      }
    } else {
      input = build(ctx, d);
      box.appendChild(input);
      s2 = input.tagName === 'SELECT' && jq && jq.fn && jq.fn.select2;
    }
    if (d.options) {
      var longest = 0;
      d.options.forEach(function (o) { longest = Math.max(longest, String(o.label).length); });
      box.style.minWidth = Math.max(8, Math.min(24, Math.ceil(longest * 0.55) + 3)) + 'em';
    }
    h.removeAttribute('data-rf-st');
    h.classList.remove('rf-has-av');
    h.classList.add('rf-ie-editing');
    h.appendChild(box);
    ctx.box = box;
    open = ed;
    h.rfEd = ed;
    if (custom) {
      if (custom.mount) custom.mount();
      if (custom.focus) custom.focus();
      return;
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'Enter' && input.tagName === 'INPUT') { e.preventDefault(); commit(); }
    });
    if (s2) {
      jq(input).select2({ width: '100%', dropdownAutoWidth: true });
      jq(input).on('select2:select', commit).on('select2:close', function () {
        setTimeout(function () { if (!done) cancel(); }, 0);
      });
      jq(input).select2('open');
      var r = box.querySelector('.select2-selection__rendered');
      if (r) r.removeAttribute('title');
      return;
    }
    if (input.tagName === 'SELECT') input.addEventListener('change', commit);
    input.addEventListener('blur', function () { if (lazy) commit(); else cancel(); });
    input.focus();
    if (input.select && input.type === 'text') input.select();
    if (input.tagName === 'SELECT' && input.showPicker) { try { input.showPicker(); } catch (e) {} }
  }
  function begin(ctx) {
    var h = ctx.host;
    if (ctx.field === 'description' && ctx.context !== 'detail' && !editors.description) { toast(C.i18n.readonly); return; }
    if (open) open.close();
    var my = h.rfGen = ++gen;
    h.setAttribute('aria-busy', 'true');
    queue(ctx.issueId, function () { return req('GET', ctx.issueId, ctx.field, null, ctx); }).then(function (res) {
      if (h.rfGen === my) h.removeAttribute('aria-busy');
      if (my !== gen || !h.isConnected) return;
      var k = kind(res), d = res.data;
      if (k !== 'ok') return report(k, d, ctx, function () { begin(ctx); });
      if (!d.editable) return toast(d.reason || C.i18n.readonly);
      if (ctx.field === 'description' && d.input_html == null && !editors.description) return toast(C.i18n.readonly);
      if (d.mode === 'full_form') {
        toast(C.i18n.unsupported || C.i18n.readonly);
        return ctx.refresh && ctx.refresh(d);
      }
      edit(ctx, d);
    });
  }
  editors.html = function (d, api, ctx) {
    var eh = ctx && ctx.editorHeight > 0 ? Math.round(ctx.editorHeight) : 0;
    var t = C.i18n, inline = (d.input_kind || 'inline') === 'inline', init = null;
    var wrap = el('div', 'rf-ie-html rf-ie-k-' + (d.input_kind || 'inline'));
    var body = el('div', 'rf-ie-fields');
    body.innerHTML = d.input_html;
    if (d.attachments) body.setAttribute('data-redmine-attachments', '');
    var scripts = [].slice.call(body.querySelectorAll('script'));
    scripts.forEach(function (x) { x.parentNode.removeChild(x); });
    wrap.appendChild(body);
    if (eh) {
      wrap.style.setProperty('--redmine-ckeditor-height', eh + 'px');
      [].forEach.call(body.querySelectorAll('textarea.wiki-edit'), function (e) { e.style.height = eh + 'px'; });
    }
    var acts = el('div', 'rf-ie-actions');
    [['rf-ie-cancel', t.cancel, cancel], ['rf-ie-save', t.save, save]].forEach(function (a) {
      var b = el('button', a[0], a[1]);
      b.type = 'button';
      b.addEventListener('click', a[2]);
      acts.appendChild(b);
    });
    wrap.appendChild(acts);
    var orig = {};
    [].forEach.call(body.querySelectorAll('textarea[id]'), function (e) { orig[e.id] = e.value; });
    var srv = key();
    function pairs(base) {
      var out = [], m = base && ck5Map();
      syncEditors(body);
      [].forEach.call(body.querySelectorAll('input, select, textarea'), function (e) {
        var ty = (e.type || '').toLowerCase();
        if (!e.name || e.disabled || /^(button|submit|reset|file|image)$/.test(ty)) return;
        if (e.tagName === 'SELECT') {
          [].forEach.call(e.options, function (o) { if (o.selected) out.push([e.name, o.value]); });
        } else if ((ty !== 'checkbox' && ty !== 'radio') || e.checked) {
          var v = e.value, ed = m && e.id && m.get(e.id);
          if (ed && ed.sourceElement === e) v = ed._redmineInitialData !== undefined ? ed._redmineInitialData : e.id in orig ? orig[e.id] : v;
          out.push([e.name, v]);
        }
      });
      return out;
    }
    function key(base) { return JSON.stringify(pairs(base)); }
    function later(fn) { setTimeout(fn, 0); }
    function k5(fn) { return function (data, stop) { later(fn); if (stop) stop(); }; }
    function onKey(ev) {
      var c = ev.data && ev.data.keyCode, ck = window.CKEDITOR;
      if (c === 27) later(cancel);
      else if (ck && c === ck.CTRL + 13) later(save);
      else return;
      ev.cancel();
    }
    function ready() {
      var wait = 0, r = window.RedmineCKEditor, m = ck5Map(), tries = 0;
      eachEditor(body, function (i, id) {
        if (id) return;
        if (i.on) i.on('key', onKey);
        var fit = function () { if (eh && i.resize) { try { i.resize('100%', eh, true); } catch (x) {} } };
        if (i.status !== 'ready' && i.once) {
          wait++;
          i.once('instanceReady', function () { fit(); if (--wait === 0) init = key(); });
        } else fit();
      });
      if (!wait) init = key();
      var want = m ? [].slice.call(body.querySelectorAll('textarea.wiki-edit[id]')) : [];
      if (!want.length) return;
      (function poll() {
        if (!body.isConnected) return;
        var got = want.map(function (t) { var e = m.get(t.id); return e && e.sourceElement === t ? e : null; });
        var all = got.indexOf(null) < 0;
        if (!all && ++tries < 100) return setTimeout(poll, 50);
        got.forEach(function (e) {
          var v = eh && e && e.ui && e.ui.view && e.ui.view.element;
          if (v) v.style.setProperty('--redmine-ckeditor-height', eh + 'px');
          if (!e || !e.keystrokes) return;
          e.keystrokes.set('Esc', k5(cancel));
          e.keystrokes.set('Ctrl+Enter', k5(save));
        });
        if (!all) return;
        if (!wait) init = key(true);
        var a = document.activeElement;
        if ((!a || a === document.body || wrap.contains(a)) && r.focus) { try { r.focus(want[0].id); } catch (x) {} }
      })();
    }
    function dirty() { return init !== null && key() !== init; }
    function cancel() {
      if (dirty() && !window.confirm(t.discard)) return;
      api.cancel();
    }
    function save() {
      var p = pairs();
      if (JSON.stringify(p) === (init !== null ? init : srv)) api.cancel(); else api.commit({ pairs: p });
    }
    wrap.addEventListener('keydown', function (e) {
      var tg = e.target, ty = (tg.type || '').toLowerCase();
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
      else if (e.key === 'Enter' && inline && tg.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file|image)$/.test(ty)) { e.preventDefault(); save(); }
    });
    if (inline) {
      body.addEventListener('change', function (e) {
        if (e.target.tagName === 'SELECT' && !e.target.multiple) save();
      });
    }
    return {
      el: wrap,
      keepOnError: true,
      save: save,
      dirty: dirty,
      mount: function () {
        var k = 0;
        (function next() {
          while (k < scripts.length) {
            var x = scripts[k++];
            if (x.src) {
              var n = document.createElement('script'), go = false;
              var step = function () { if (!go) { go = true; next(); } };
              n.addEventListener('load', step);
              n.addEventListener('error', step);
              n.src = x.src;
              body.appendChild(n);
              return;
            }
            try { window.eval(x.text); } catch (e) { if (window.console) window.console.error(e); }
          }
          ready();
        })();
      },
      focus: function () {
        var c = null, f = body.querySelector('input:not([type=hidden]), select, textarea');
        eachEditor(body, function (i, id) { if (!c) c = id ? { focus: function () { window.RedmineCKEditor.focus(id); } } : i; });
        if (c && c.focus) { try { c.focus(); } catch (e) {} } else if (f) f.focus();
      }
    };
  };
  window.RfInlineEdit = {
    begin: begin,
    isDirty: function () { return !!(open && open.dirty()); },
    cancelOpen: function () { gen++; if (open) open.cancel(); },
    toast: toast,
    cfg: C,
    lastLock: lastLock,
    editors: editors,
    syncEditors: syncEditors,
    destroyEditors: destroyEditors
  };
})();
