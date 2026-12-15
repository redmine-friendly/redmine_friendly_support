// Quick-issue popup and inline add-task row behavior for the
// friendly_support plugin.
//
// Reads window.RedmineFriendlySupportConfig (injected by
// lib/redmine_friendly_support/hooks.rb) for URLs and i18n strings. Every
// user-facing string comes from config.i18n -- never hardcode Czech (or any
// other language) here. ASCII only, per project convention.
//
// If the config is absent (plugin/feature disabled), this file does nothing,
// so the theme keeps working with a plain topbar link and a plain issues
// list. config.features.popup and config.features.inlineRow gate each piece
// independently (both still require the master switch server-side).
(function () {
  'use strict';

  var SCROLL_LOCK_CLASS = 'rf-qi-scroll-lock';
  var LAST_PROJECT_KEY = 'rf.quickIssue.lastProjectId';

  var state = {
    overlay: null,
    modal: null,
    projectId: null,
    bootSeq: 0,
    submitting: false,
    kind: 'issue',
    noProjects: false,
    issueChecklist: false
  };

  ready(init);
  ready(initInlineRow);

  function ready(fn) {
    if (document.readyState !== 'loading') {
      fn();
    } else {
      document.addEventListener('DOMContentLoaded', fn);
    }
  }

  function init() {
    var config = window.RedmineFriendlySupportConfig;
    if (!config || !config.features || !config.features.popup) {
      return;
    }

    var link = findNewIssueLink();
    if (!link) {
      return;
    }

    link.addEventListener('click', function (evt) {
      evt.preventDefault();
      openPopup(contextProjectId());
    });
  }

  // Prefer the theme's stable hook class (Task 9); fall back to the friendly
  // theme's own topbar button (a plugin-only deploy may lack rf-new-issue
  // entirely if the theme markup predates that hook class), then to core's
  // own new-issue link, then to any topbar link that points at /issues/new.
  function findNewIssueLink() {
    return document.querySelector('a.rf-new-issue') ||
      document.querySelector('a.rf-btn-new') ||
      document.querySelector('a.new-issue') ||
      document.querySelector('#top-menu a[href$="/issues/new"]');
  }

  // Best-effort detection of "we are inside a project" from markup Redmine
  // core (or the theme) already renders: the body's "project-<identifier>"
  // css class, the #project-jump selector, or the first project link in the
  // breadcrumb. Returns null when no project context can be determined --
  // the popup then opens with the plain project picker.
  function contextProjectId() {
    var bodyClass = (document.body && document.body.className) || '';
    var match = bodyClass.match(/\bproject-([A-Za-z0-9_-]+)\b/);
    if (match) {
      return match[1];
    }

    var jump = document.getElementById('project-jump');
    if (jump && jump.value) {
      return jump.value;
    }

    var crumb = document.querySelector('#breadcrumb a[href*="/projects/"]');
    if (crumb) {
      var href = crumb.getAttribute('href') || '';
      var crumbMatch = href.match(/\/projects\/([^/?#]+)/);
      if (crumbMatch) {
        return crumbMatch[1];
      }
    }

    return null;
  }

  // ---- popup lifecycle -----------------------------------------------

  function openPopup(projectId) {
    closePopup();
    buildModal();
    lockScroll();
    // On a global open (no in-project context) hint the bootstrap with the
    // last-used project from a previous session, so its trackers/assignees
    // come back in the SAME response instead of an empty-then-refetched second
    // request. The controller resolves the hint (id or identifier) and simply
    // ignores it when the project is no longer addable, in which case
    // fillFromBootstrap falls back to the first project.
    var initial = projectId;
    if (initial == null) {
      var stored = readLastProjectId();
      if (stored != null) {
        initial = stored;
      }
    }
    loadBootstrap(initial, initial);
  }

  function closePopup() {
    if (state.overlay) {
      // Destroy any select2 widgets before the DOM they are attached to
      // goes away -- select2 attaches document-level listeners (click-away,
      // resize, ...) that outlive the removed elements if not torn down
      // explicitly, and the popup can be opened/closed many times in a
      // session.
      if (hasSelect2()) {
        state.overlay.querySelectorAll('select').forEach(function (sel) {
          destroySelect2(sel);
        });
      }
      if (state.overlay.parentNode) {
        state.overlay.parentNode.removeChild(state.overlay);
      }
    }
    state.overlay = null;
    state.modal = null;
    unlockScroll();
    document.removeEventListener('keydown', onKeydown);
  }

  function onKeydown(evt) {
    if (evt.key === 'Escape' || evt.keyCode === 27) {
      closePopup();
    }
  }

  function lockScroll() {
    document.documentElement.classList.add(SCROLL_LOCK_CLASS);
    document.body.classList.add(SCROLL_LOCK_CLASS);
  }

  function unlockScroll() {
    document.documentElement.classList.remove(SCROLL_LOCK_CLASS);
    document.body.classList.remove(SCROLL_LOCK_CLASS);
  }

  function buildModal() {
    var config = window.RedmineFriendlySupportConfig;
    var i18n = config.i18n;

    var overlay = document.createElement('div');
    overlay.id = 'rf-quick-issue';
    overlay.className = 'rf-qi-overlay';

    var modal = document.createElement('div');
    modal.className = 'rf-qi-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    // Field order (per UX feedback): Subject first (autofocused), then a
    // Project/Tracker row, then a visible Description -- Assignee stays
    // tucked under "Dalsi moznosti" but defaults to the current user (see
    // preferredAssigneeId).
    modal.innerHTML =
      '<div class="rf-qi-header">' +
        '<h2 class="rf-qi-title">' + escapeHtml(i18n.title) + '</h2>' +
      '</div>' +
      kindToggleHtml(config) +
      '<div class="rf-qi-notice" id="rf-qi-notice" hidden></div>' +
      '<div class="rf-qi-body">' +
        '<div class="rf-qi-field">' +
          '<label for="rf-qi-subject">' + escapeHtml(i18n.subject) + '</label>' +
          '<input type="text" id="rf-qi-subject">' +
          '<div class="rf-qi-error" id="rf-qi-error-subject" hidden></div>' +
        '</div>' +
        '<div class="rf-qi-row-2col rf-qi-issue-only">' +
          '<div class="rf-qi-field">' +
            '<label for="rf-qi-project">' + escapeHtml(i18n.project) + '</label>' +
            '<select id="rf-qi-project"></select>' +
            '<div class="rf-qi-error" id="rf-qi-error-project_id" hidden></div>' +
          '</div>' +
          '<div class="rf-qi-field">' +
            '<label for="rf-qi-tracker">' + escapeHtml(i18n.tracker) + '</label>' +
            '<select id="rf-qi-tracker"></select>' +
            '<div class="rf-qi-error" id="rf-qi-error-tracker_id" hidden></div>' +
          '</div>' +
        '</div>' +
        '<div class="rf-qi-field">' +
          '<label for="rf-qi-description">' + escapeHtml(i18n.description) + '</label>' +
          '<textarea id="rf-qi-description"></textarea>' +
          '<div class="rf-qi-error" id="rf-qi-error-description" hidden></div>' +
        '</div>' +
        '<div class="rf-qi-field" id="rf-qi-checklist-field" hidden>' +
          '<label for="rf-qi-checklist">' + escapeHtml(i18n.checklist) + '</label>' +
          '<textarea id="rf-qi-checklist" rows="1" placeholder="' + escapeHtml(i18n.checklistHint) + '"></textarea>' +
          '<div class="rf-qi-error" id="rf-qi-error-friendly_checklist" hidden></div>' +
        '</div>' +
        personalDatesHtml(config) +
        '<div class="rf-qi-more-row rf-qi-issue-only">' +
          '<button type="button" class="rf-qi-more-toggle" id="rf-qi-more-toggle">' +
            escapeHtml(i18n.more) +
          '</button>' +
          '<span class="rf-qi-assignee-indicator" id="rf-qi-assignee-indicator"></span>' +
          '<span class="rf-qi-recurrence-indicator" id="rf-qi-recurrence-indicator" hidden></span>' +
        '</div>' +
        '<div class="rf-qi-more rf-qi-issue-only" id="rf-qi-more" hidden>' +
          '<div class="rf-qi-field">' +
            '<label for="rf-qi-assignee">' + escapeHtml(i18n.assignee) + '</label>' +
            '<select id="rf-qi-assignee"></select>' +
            '<div class="rf-qi-error" id="rf-qi-error-assigned_to_id" hidden></div>' +
          '</div>' +
          recurrenceHtml(config) +
          // The bootstrap endpoint does not return a priorities list (see
          // FriendlyQuickIssuesController#bootstrap), so there is nothing to
          // build a select from -- carry the server-picked default through
          // as a hidden field. If/when bootstrap starts returning
          // priorities, this can become a visible <select> without changing
          // the rf-qi-priority id or the submit/escalate payload shape.
          '<input type="hidden" id="rf-qi-priority">' +
        '</div>' +
        '<div class="rf-qi-form-error" id="rf-qi-form-error" hidden></div>' +
      '</div>' +
      '<div class="rf-qi-actions" id="rf-qi-actions">' +
        '<a href="' + escapeHtml(config.urls.newIssue) + '" class="rf-qi-full-form rf-qi-issue-only" id="rf-qi-full-form">' +
          escapeHtml(i18n.fullForm) +
        '</a>' +
        '<button type="button" class="rf-qi-cancel" id="rf-qi-cancel">' + escapeHtml(i18n.cancel) + '</button>' +
        '<button type="button" class="rf-qi-create" id="rf-qi-create">' + escapeHtml(i18n.create) + '</button>' +
      '</div>';

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    state.overlay = overlay;
    state.modal = modal;

    overlay.addEventListener('click', function (evt) {
      if (evt.target === overlay) {
        closePopup();
      }
    });
    document.addEventListener('keydown', onKeydown);

    byId('rf-qi-cancel').addEventListener('click', closePopup);
    byId('rf-qi-create').addEventListener('click', submit);
    byId('rf-qi-more-toggle').addEventListener('click', toggleMore);
    byId('rf-qi-project').addEventListener('change', onProjectChange);
    byId('rf-qi-assignee').addEventListener('change', updateAssigneeIndicator);
    byId('rf-qi-checklist').addEventListener('input', function (evt) {
      growChecklist(evt.target);
    });
    byId('rf-qi-full-form').addEventListener('click', function (evt) {
      evt.preventDefault();
      escalate();
    });

    bindKindToggle();
    bindRecurrence();
    if (config.personalTask) {
      setKind(/\bcontroller-my_work\b/.test(document.body.className) ? 'personal' : 'issue');
    }

    byId('rf-qi-subject').focus();
  }

  function kindToggleHtml(config) {
    if (!config.personalTask) {
      return '';
    }
    var i18n = config.i18n;
    return '<div class="rf-qi-kind" id="rf-qi-kind" role="group">' +
      '<button type="button" data-rf-qi-kind="issue" aria-pressed="true">' + escapeHtml(i18n.kindIssue) + '</button>' +
      '<button type="button" data-rf-qi-kind="personal" aria-pressed="false">' + escapeHtml(i18n.kindPersonal) + '</button>' +
      '</div>';
  }

  function personalDatesHtml(config) {
    if (!config.personalTask) {
      return '';
    }
    var i18n = config.i18n;
    return '<div class="rf-qi-row-2col rf-qi-personal-only">' +
      '<div class="rf-qi-field">' +
        '<label for="rf-qi-planned-date">' + escapeHtml(i18n.plannedDate) + '</label>' +
        '<input type="date" id="rf-qi-planned-date">' +
      '</div>' +
      '<div class="rf-qi-field">' +
        '<label for="rf-qi-due-date">' + escapeHtml(i18n.dueDate) + '</label>' +
        '<input type="date" id="rf-qi-due-date">' +
      '</div>' +
      '</div>';
  }

  function recurrenceHtml(config) {
    var rec = config.recurrence;
    if (!rec || !rec.modes || !rec.modes.length) {
      return '';
    }
    var options = function (items, selected) {
      return items.map(function (item) {
        return '<option value="' + escapeHtml(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>' +
          escapeHtml(item.name) + '</option>';
      }).join('');
    };
    return '<div class="rf-qi-field rf-qi-recurrence">' +
      '<label for="rf-qi-recurrence-mode">' + escapeHtml(rec.i18n.repeat) + '</label>' +
      '<div class="rf-qi-recurrence-row">' +
        '<select id="rf-qi-recurrence-mode">' + options(rec.modes, rec.modes[0].id) + '</select>' +
        '<span class="rf-qi-recurrence-custom" id="rf-qi-recurrence-custom" hidden>' +
          '<span>' + escapeHtml(rec.i18n.every) + '</span>' +
          '<input type="number" id="rf-qi-recurrence-every" min="1" max="999" value="1">' +
          '<select id="rf-qi-recurrence-unit">' + options(rec.units || [], 'weeks') + '</select>' +
        '</span>' +
      '</div>' +
      '<div class="rf-qi-error" id="rf-qi-error-friendly_recurrence" hidden></div>' +
      '</div>';
  }

  function bindKindToggle() {
    var group = byId('rf-qi-kind');
    if (!group) {
      return;
    }
    group.addEventListener('click', function (evt) {
      var btn = evt.target.closest('[data-rf-qi-kind]');
      if (btn) {
        setKind(btn.getAttribute('data-rf-qi-kind'));
        byId('rf-qi-subject').focus();
      }
    });
  }

  function setKind(kind) {
    state.kind = kind === 'personal' ? 'personal' : 'issue';
    state.modal.classList.toggle('rf-qi-mode-personal', state.kind === 'personal');
    state.modal.querySelectorAll('[data-rf-qi-kind]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-rf-qi-kind') === state.kind));
    });
    clearErrors();
    syncChecklist();
    applyAvailability();
  }

  function applyAvailability() {
    if (state.kind === 'personal') {
      if (state.noProjects) {
        hideNotice();
      }
      setFormDisabled(false);
    } else if (state.noProjects) {
      var config = window.RedmineFriendlySupportConfig;
      showNotice(config.i18n.noProjects, config.i18n.fullForm, config.urls.newIssue);
      setFormDisabled(true);
    }
  }

  function bindRecurrence() {
    var mode = byId('rf-qi-recurrence-mode');
    if (!mode) {
      return;
    }
    mode.addEventListener('change', syncRecurrence);
    byId('rf-qi-recurrence-every').addEventListener('input', syncRecurrence);
    byId('rf-qi-recurrence-unit').addEventListener('change', syncRecurrence);
    syncRecurrence();
  }

  function syncRecurrence() {
    var mode = byId('rf-qi-recurrence-mode');
    var indicator = byId('rf-qi-recurrence-indicator');
    var config = window.RedmineFriendlySupportConfig;
    var custom = mode.value === 'custom';
    byId('rf-qi-recurrence-custom').hidden = !custom;
    var active = mode.selectedIndex > 0;
    indicator.hidden = !active;
    if (!active) {
      indicator.textContent = '';
      return;
    }
    var text = mode.options[mode.selectedIndex].textContent;
    if (custom) {
      var unit = byId('rf-qi-recurrence-unit');
      text = config.recurrence.i18n.every + ' ' + byId('rf-qi-recurrence-every').value + ' ' +
        (unit.options[unit.selectedIndex] ? unit.options[unit.selectedIndex].textContent : '');
    }
    indicator.textContent = config.recurrence.i18n.repeat + ': ' + text;
  }

  function recurrenceFields(fields) {
    var mode = byId('rf-qi-recurrence-mode');
    if (!mode || mode.selectedIndex <= 0) {
      return fields;
    }
    fields['friendly_recurrence[mode]'] = mode.value;
    if (mode.value === 'custom') {
      fields['friendly_recurrence[every]'] = byId('rf-qi-recurrence-every').value;
      fields['friendly_recurrence[unit]'] = byId('rf-qi-recurrence-unit').value;
    }
    return fields;
  }

  function toggleMore() {
    var more = byId('rf-qi-more');
    more.hidden = !more.hidden;
  }

  // The assignee field stays collapsed under "Dalsi moznosti" (UX feedback
  // did not want it promoted out from there), but that leaves the picked
  // assignee invisible while collapsed. Mirror the current selection next
  // to the toggle so the user does not have to open the section just to
  // check who an issue will land on. Never crashes if the indicator or the
  // select are absent (e.g. called before buildModal finishes, or from a
  // stale reference after closePopup).
  function updateAssigneeIndicator() {
    var indicator = byId('rf-qi-assignee-indicator');
    var select = byId('rf-qi-assignee');
    if (!indicator || !select) {
      return;
    }
    var config = window.RedmineFriendlySupportConfig;
    var i18n = config.i18n;
    var option = select.options[select.selectedIndex];
    var name = option && option.value ? option.textContent : '';
    indicator.textContent = i18n.assignee + ': ' + (name || i18n.unassigned);
  }

  // ---- bootstrap (project/tracker/assignee data) -----------------------

  function loadBootstrap(projectId, selectProjectId) {
    var config = window.RedmineFriendlySupportConfig;
    var url = config.urls.bootstrap;
    if (projectId) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'project_id=' + encodeURIComponent(projectId);
    }

    var seq = ++state.bootSeq;
    fetchJson(url, { method: 'GET' })
      .then(function (result) {
        if (seq !== state.bootSeq) {
          return;
        }
        if (!result.ok) {
          showNetworkError();
          return;
        }
        fillFromBootstrap(result.data || {}, selectProjectId);
      })
      .catch(function () {
        showNetworkError();
      });
  }

  function onProjectChange() {
    var config = window.RedmineFriendlySupportConfig;
    var projectId = byId('rf-qi-project').value;
    var url = config.urls.bootstrap + '?project_id=' + encodeURIComponent(projectId);

    var seq = ++state.bootSeq;
    fetchJson(url, { method: 'GET' })
      .then(function (result) {
        if (seq !== state.bootSeq) {
          return;
        }
        if (!result.ok) {
          showNetworkError();
          return;
        }
        var data = result.data || {};
        setChecklistVisible(!!data.checklist_editable);
        fillSelect(byId('rf-qi-tracker'), data.trackers || [], defaultValue(data, 'tracker_id'));
        fillSelect(byId('rf-qi-assignee'), data.assignable_users || [], preferredAssigneeId(data.assignable_users), true);
        updateAssigneeIndicator();
        byId('rf-qi-priority').value = defaultValue(data, 'priority_id') || '';
      })
      .catch(function () {
        showNetworkError();
      });
  }

  function defaultValue(data, key) {
    return data.defaults && data.defaults[key] != null ? data.defaults[key] : null;
  }

  // Default the assignee select to the current user IF they are in the
  // project's assignable_users list (Behavior 2). Returns null (leave the
  // blank option selected) when config is missing the id or the current
  // user is not assignable on this project.
  function preferredAssigneeId(users) {
    var config = window.RedmineFriendlySupportConfig;
    if (!config || config.currentUserId == null) {
      return null;
    }
    var isAssignable = (users || []).some(function (user) {
      return String(user.id) === String(config.currentUserId);
    });
    return isAssignable ? config.currentUserId : null;
  }

  function fillFromBootstrap(data, selectProjectId) {
    var config = window.RedmineFriendlySupportConfig;
    var projects = data.projects || [];

    state.noProjects = !projects.length;
    if (state.noProjects) {
      applyAvailability();
      return;
    }

    hideNotice();
    setFormDisabled(false);

    // Prefer the server-resolved NUMERIC project id (FIX C1). The popup may
    // have sent a textual identifier (the body's project-<slug> class) or a
    // stored last-used project id as the initial project_id hint; the
    // controller resolves either form (id OR identifier) and hands back the
    // numeric id as selected_project_id ALONG WITH that project's
    // trackers/assignees -- so a valid hint fills everything in this single
    // response (no second fetch, no empty-then-filled flicker). Pre-selecting
    // the dropdown with THIS value means the dropdown's own value -- from
    // here on always numeric -- is what create/draft and any subsequent
    // bootstrap refetch (onProjectChange) actually send. When the server
    // resolved nothing (no hint, or a stored project that is no longer
    // addable) fall back to the hinted id only if it is actually in the
    // list, otherwise the first project.
    var resolvedId = data.selected_project_id;
    var projectValue;
    if (resolvedId != null) {
      projectValue = String(resolvedId);
    } else if (selectProjectId != null &&
               projects.some(function (p) { return String(p.id) === String(selectProjectId); })) {
      projectValue = String(selectProjectId);
    } else {
      projectValue = String(projects[0].id);
    }

    fillSelect(byId('rf-qi-project'), projects, projectValue);
    fillSelect(byId('rf-qi-tracker'), data.trackers || [], defaultValue(data, 'tracker_id'));
    fillSelect(byId('rf-qi-assignee'), data.assignable_users || [], preferredAssigneeId(data.assignable_users), true);
    updateAssigneeIndicator();
    byId('rf-qi-priority').value = defaultValue(data, 'priority_id') || '';
    setChecklistVisible(!!data.checklist_editable);
    if (resolvedId == null) {
      onProjectChange();
    }
  }

  function setChecklistVisible(visible) {
    state.issueChecklist = !!visible;
    syncChecklist();
  }

  function syncChecklist() {
    var field = byId('rf-qi-checklist-field');
    if (!field) {
      return;
    }
    var config = window.RedmineFriendlySupportConfig;
    field.hidden = state.kind === 'personal'
      ? !(config.personalTask && config.personalTask.checklist)
      : !state.issueChecklist;
  }

  function growChecklist(el) {
    el.style.height = 'auto';
    el.style.height = (el.scrollHeight + el.offsetHeight - el.clientHeight) + 'px';
  }

  function checklistText() {
    var field = byId('rf-qi-checklist-field');
    var input = byId('rf-qi-checklist');
    return field && input && !field.hidden && input.value.trim() ? input.value : null;
  }

  function readLastProjectId() {
    try {
      return window.localStorage.getItem(LAST_PROJECT_KEY) || null;
    } catch (e) {
      return null;
    }
  }

  function storeLastProjectId(projectId) {
    try {
      if (projectId != null && projectId !== '') {
        window.localStorage.setItem(LAST_PROJECT_KEY, String(projectId));
      }
    } catch (e) {
      // private mode / storage disabled -- last-used-project is a
      // convenience, never a hard requirement.
    }
  }

  function hasSelect2() {
    return !!(window.jQuery && window.jQuery.fn && window.jQuery.fn.select2);
  }

  function destroySelect2(sel) {
    if (!hasSelect2()) {
      return;
    }
    var $sel = window.jQuery(sel);
    if ($sel.data('select2')) {
      $sel.select2('destroy');
    }
  }

  // Enhance a populated <select> with select2 when it is available on the
  // page (shipped globally by redmine_searchable_selectbox). Graceful: if
  // jQuery/select2 are absent, the plain <select> keeps working untouched.
  //
  // No dropdownParent: the modal (.rf-qi-modal) has max-height/overflow-y:auto
  // (see friendly_support.css), and a dropdown appended inside it would be
  // clipped by that overflow instead of floating above the modal. Leaving
  // dropdownParent unset makes select2 append the dropdown to <body> (its
  // default), which escapes the modal's overflow entirely. The theme gives
  // the now-body-level open dropdown its stacking (z-index) and look.
  function initSelect2(sel) {
    if (!hasSelect2() || !state.modal) {
      return;
    }
    window.jQuery(sel).select2({
      width: '100%'
    });
  }

  function fillSelect(select, items, selectedValue, includeBlank) {
    // Replacing options under an already-enhanced select2 widget leaves it
    // showing stale options; destroy first, repopulate the plain <select>,
    // then re-init.
    destroySelect2(select);

    select.innerHTML = '';
    if (includeBlank) {
      select.appendChild(document.createElement('option'));
    }
    items.forEach(function (item) {
      var option = document.createElement('option');
      option.value = String(item.id);
      option.textContent = item.name;
      select.appendChild(option);
    });
    if (selectedValue != null) {
      select.value = String(selectedValue);
    }

    initSelect2(select);
  }

  function setFormDisabled(disabled) {
    var body = state.overlay && state.overlay.querySelector('.rf-qi-body');
    if (body) {
      body.querySelectorAll('input, select, textarea, button').forEach(function (el) {
        el.disabled = disabled;
      });
    }
    var createBtn = byId('rf-qi-create');
    if (createBtn) {
      createBtn.disabled = disabled;
    }
  }

  // ---- create / errors / escalation ------------------------------------

  function submit() {
    if (state.submitting) {
      return;
    }
    if (state.kind === 'personal') {
      submitPersonal();
      return;
    }
    var fields = collectFields();
    if (!fields.project_id) {
      showNetworkError();
      return;
    }
    fields['friendly_checklist[text]'] = checklistText();

    clearErrors();
    var config = window.RedmineFriendlySupportConfig;
    setSubmitting(true);

    fetchJson(config.urls.create, {
      method: 'POST',
      headers: csrfHeaders(),
      body: toFormBody(fields)
    })
      .then(function (result) {
        setSubmitting(false);
        if (result.ok && result.data && result.data.ok) {
          handleCreateSuccess(result.data, fields.project_id);
          return;
        }
        if (result.status === 422) {
          handleValidationErrors(result.data || {});
          return;
        }
        showNetworkError();
      })
      .catch(function () {
        setSubmitting(false);
        showNetworkError();
      });
  }

  function submitPersonal() {
    var config = window.RedmineFriendlySupportConfig;
    var planned = byId('rf-qi-planned-date').value;
    var due = byId('rf-qi-due-date').value;
    var fields = {
      'task[subject]': byId('rf-qi-subject').value,
      'task[description]': byId('rf-qi-description').value,
      'task[planned_date]': planned || null,
      'task[due_date]': due || null,
      'task[checklist_text]': checklistText()
    };
    clearErrors();
    setSubmitting(true);
    fetchJson(config.personalTask.url, {
      method: 'POST',
      headers: csrfHeaders(),
      body: toFormBody(fields)
    })
      .then(function (result) {
        setSubmitting(false);
        var data = result.data || {};
        if (result.ok && data.ok) {
          handlePersonalSuccess(planned || due ? config.personalTask.listUrl : config.personalTask.inboxUrl);
          return;
        }
        if (result.status === 422 && data.errors && data.errors.length) {
          var formErrorEl = byId('rf-qi-form-error');
          formErrorEl.textContent = [].concat(data.errors).join(', ');
          formErrorEl.hidden = false;
          return;
        }
        showPersonalError();
      })
      .catch(function () {
        setSubmitting(false);
        showPersonalError();
      });
  }

  function handlePersonalSuccess(url) {
    var config = window.RedmineFriendlySupportConfig;
    if (config.afterCreate === 'stay') {
      showNotice(config.i18n.createdPersonal, config.i18n.openMyWork, url || config.personalTask.listUrl);
      resetFieldsForNextEntry();
      byId('rf-qi-planned-date').value = '';
      byId('rf-qi-due-date').value = '';
    } else {
      window.location = url || config.personalTask.listUrl;
    }
  }

  function showPersonalError() {
    var config = window.RedmineFriendlySupportConfig;
    showNotice(config.i18n.error, config.i18n.openMyWork, config.personalTask.listUrl);
  }

  function setSubmitting(on) {
    state.submitting = on;
    var btn = byId('rf-qi-create');
    if (btn) {
      btn.disabled = on;
    }
  }

  function handleCreateSuccess(data, projectId) {
    var config = window.RedmineFriendlySupportConfig;
    // Behavior 4: remember the project this issue was actually filed under,
    // regardless of afterCreate mode.
    storeLastProjectId(projectId);
    if (config.afterCreate === 'stay') {
      showCreatedToast(data);
      resetFieldsForNextEntry();
    } else {
      window.location = data.issue_url;
    }
  }

  function showCreatedToast(data) {
    var config = window.RedmineFriendlySupportConfig;
    var notice = byId('rf-qi-notice');
    notice.innerHTML = '';
    var label = document.createElement('span');
    label.textContent = config.i18n.created;
    notice.appendChild(label);
    if (data.issue_url) {
      notice.appendChild(document.createTextNode(' '));
      var link = document.createElement('a');
      link.href = data.issue_url;
      link.textContent = '#' + data.id;
      notice.appendChild(link);
    }
    notice.hidden = false;
  }

  function resetFieldsForNextEntry() {
    byId('rf-qi-subject').value = '';
    byId('rf-qi-description').value = '';
    var checklist = byId('rf-qi-checklist');
    if (checklist) {
      checklist.value = '';
      checklist.style.height = '';
    }
    var recurrence = byId('rf-qi-recurrence-mode');
    if (recurrence) {
      recurrence.selectedIndex = 0;
      syncRecurrence();
    }
  }

  function handleValidationErrors(data) {
    var fieldErrors = data.field_errors || {};
    var renderedAny = false;
    var unrenderedAny = false;

    Object.keys(fieldErrors).forEach(function (attr) {
      var el = document.getElementById('rf-qi-error-' + attr);
      if (el) {
        el.textContent = [].concat(fieldErrors[attr]).join(', ');
        el.hidden = false;
        renderedAny = true;
      } else {
        // No slot exists for this attribute (e.g. rf-qi-priority is a
        // hidden input with no error slot -- see the bootstrap-endpoint
        // note above). Track this so we never leave the user with a 422
        // that produced no visible feedback at all.
        unrenderedAny = true;
      }
    });

    var formErrors = data.form_errors || [];
    if (formErrors.length) {
      var formErrorEl = byId('rf-qi-form-error');
      formErrorEl.textContent = formErrors.join(', ');
      formErrorEl.hidden = false;
      escalate();
      return;
    }

    // Never-stuck guarantee: a 422 must always leave the user with SOME
    // visible message and a way out. If nothing was rendered (either no
    // field_errors at all, or every field_error's attribute has no error
    // slot in the popup), fall back to the same generic error state used
    // for network failures (behavior 8) instead of silently doing nothing.
    if (!renderedAny || unrenderedAny) {
      showNetworkError();
    }
  }

  function escalate() {
    var fields = collectFields();
    if (!fields.project_id) {
      showNetworkError();
      return;
    }
    fields.checklist_text = checklistText();

    var config = window.RedmineFriendlySupportConfig;

    fetchJson(config.urls.draft, {
      method: 'POST',
      headers: csrfHeaders(),
      body: toFormBody(fields)
    })
      .then(function (result) {
        if (result.ok && result.data && result.data.redirect_url) {
          window.location = result.data.redirect_url;
          return;
        }
        showNetworkError();
      })
      .catch(function () {
        showNetworkError();
      });
  }

  // ---- inline "add task" row (issues list) ------------------------------
  //
  // The inline sibling of the popup: a row pinned above the issues table
  // that lets a subject + Enter create an issue without opening anything.
  // Reuses the same bootstrap/create endpoints and helpers as the popup
  // above; on a 422 (e.g. a required custom field) it falls back to the
  // popup, prefilled with the typed subject, rather than dropping the text.

  var INLINE_ROW_ID = 'rf-qi-inline';

  var inlineState = {
    projectId: null,      // numeric selected_project_id, resolved via bootstrap
    trackerId: null,      // default tracker id for that project
    bootstrapped: false,  // true once the one-time bootstrap fetch settled
    bootstrapFailed: false,
    pendingSubject: null, // set when Enter is pressed before bootstrap settles
    input: null,
    error: null
  };

  function initInlineRow() {
    var config = window.RedmineFriendlySupportConfig;
    if (!config || !config.features || !config.features.inlineRow) {
      return;
    }
    if (!isIssuesIndexPage()) {
      return;
    }
    var projectId = contextProjectId();
    if (projectId == null) {
      return; // MVP: no project context (the global /issues list) -> no row
    }
    if (document.getElementById(INLINE_ROW_ID)) {
      return;
    }
    var anchor = findInlineAnchor();
    if (!anchor) {
      return;
    }

    var row = buildInlineRow(config);
    anchor.parent.insertBefore(row, anchor.before);

    loadInlineBootstrap(projectId);
  }

  function isIssuesIndexPage() {
    var bodyClass = (document.body && document.body.className) || '';
    return /\bcontroller-issues\b/.test(bodyClass) && /\baction-index\b/.test(bodyClass);
  }

  // Insert above the issues table when one is rendered (the common case);
  // when the list is empty core renders no table at all, so fall back to
  // right after the filter/query form, then to the top of #content itself.
  // table.closest('.autoscroll') targets the horizontally-scrollable
  // wrapper core puts the table in, so the row sits above that wrapper
  // rather than being clipped inside it.
  function findInlineAnchor() {
    var content = document.getElementById('content');
    if (!content) {
      return null;
    }
    var table = content.querySelector('table.list.issues');
    if (table) {
      var wrap = (table.closest && table.closest('.autoscroll')) || table;
      return { parent: wrap.parentNode, before: wrap };
    }
    var queryForm = document.getElementById('query_form');
    if (queryForm) {
      return { parent: queryForm.parentNode, before: queryForm.nextSibling };
    }
    return { parent: content, before: content.firstChild };
  }

  function buildInlineRow(config) {
    var i18n = config.i18n;
    var row = document.createElement('div');
    row.id = INLINE_ROW_ID;

    var plus = document.createElement('span');
    plus.className = 'rf-qi-inline-plus';
    plus.setAttribute('aria-hidden', 'true');
    plus.textContent = '+';
    row.appendChild(plus);

    var input = document.createElement('input');
    input.type = 'text';
    input.id = 'rf-qi-inline-input';
    input.setAttribute('placeholder', i18n.inlinePlaceholder);
    input.setAttribute('autocomplete', 'off');
    row.appendChild(input);

    var error = document.createElement('span');
    error.id = 'rf-qi-inline-error';
    error.className = 'rf-qi-inline-error';
    error.hidden = true;
    row.appendChild(error);

    input.addEventListener('keydown', function (evt) {
      if (evt.key === 'Enter' || evt.keyCode === 13) {
        evt.preventDefault();
        onInlineEnter(input, error);
      }
    });

    inlineState.input = input;
    inlineState.error = error;

    return row;
  }

  function loadInlineBootstrap(projectId) {
    var config = window.RedmineFriendlySupportConfig;
    var url = config.urls.bootstrap + '?project_id=' + encodeURIComponent(projectId);

    fetchJson(url, { method: 'GET' })
      .then(function (result) {
        if (!result.ok) {
          inlineState.bootstrapFailed = true;
          flushPendingInlineSubmit();
          return;
        }
        var data = result.data || {};
        if (data.selected_project_id == null) {
          // The current user cannot add issues to this project: bootstrap only
          // resolves a project the user is allowed to create in (see
          // FriendlyQuickIssuesController#find_addable_project). Do not leave a
          // create box that would always fail server-side -- remove the row,
          // mirroring the popup, whose trigger only exists for users who can
          // add issues. (A network failure is handled below and keeps the row.)
          removeInlineRow();
          return;
        }
        inlineState.projectId = data.selected_project_id;
        inlineState.trackerId = defaultValue(data, 'tracker_id');
        inlineState.bootstrapped = true;
        flushPendingInlineSubmit();
      })
      .catch(function () {
        inlineState.bootstrapFailed = true;
        flushPendingInlineSubmit();
      });
  }

  // Remove the inline row from the DOM and drop its references. Used when the
  // one-time bootstrap resolves that the current user cannot add issues to
  // this project, so the "+ add task" box is never shown to a view-only user.
  function removeInlineRow() {
    var row = document.getElementById(INLINE_ROW_ID);
    if (row && row.parentNode) {
      row.parentNode.removeChild(row);
    }
    inlineState.input = null;
    inlineState.error = null;
    inlineState.pendingSubject = null;
  }

  // A subject typed (and Enter pressed) before the one-time bootstrap fetch
  // settles is never dropped: it is held here and replayed the moment
  // bootstrap resolves (success -> create it; failure -> surface the same
  // inline error a failed create would, with the text still in the input).
  function flushPendingInlineSubmit() {
    var subject = inlineState.pendingSubject;
    if (subject == null) {
      return;
    }
    inlineState.pendingSubject = null;
    if (inlineState.bootstrapped && inlineState.projectId) {
      createInline(subject);
    } else {
      showInlineError(window.RedmineFriendlySupportConfig.i18n.error);
    }
  }

  function onInlineEnter(input, error) {
    var subject = input.value.trim();
    if (!subject) {
      return; // empty subject: no-op
    }
    hideInlineError(error);

    if (!inlineState.bootstrapped) {
      if (inlineState.bootstrapFailed) {
        showInlineError(window.RedmineFriendlySupportConfig.i18n.error);
        return;
      }
      // bootstrap still in flight: hold the subject, flushPendingInlineSubmit
      // replays it as soon as the response lands.
      inlineState.pendingSubject = subject;
      return;
    }

    if (!inlineState.projectId) {
      showInlineError(window.RedmineFriendlySupportConfig.i18n.error);
      return;
    }

    createInline(subject);
  }

  function createInline(subject) {
    var config = window.RedmineFriendlySupportConfig;
    var input = inlineState.input;
    if (input) {
      input.disabled = true;
    }

    fetchJson(config.urls.create, {
      method: 'POST',
      headers: csrfHeaders(),
      body: toFormBody({
        project_id: inlineState.projectId,
        subject: subject,
        tracker_id: inlineState.trackerId
      })
    })
      .then(function (result) {
        if (input) {
          input.disabled = false;
        }
        if (result.ok && result.data && result.data.ok) {
          if (input) {
            input.value = '';
          }
          // MVP: reload to show the new issue in the list (sorting/paging
          // stays correct for free). See task brief for the accepted
          // alternative of prepending a row in place.
          window.location.reload();
          return;
        }
        if (result.status === 422) {
          openInlinePopupFallback(subject);
          return;
        }
        showInlineError(config.i18n.error);
      })
      .catch(function () {
        if (input) {
          input.disabled = false;
        }
        showInlineError(config.i18n.error);
      });
  }

  // A 422 (e.g. a required custom field the inline row cannot ask for)
  // escalates to the full popup instead of failing silently: same project
  // context, subject carried over so nothing typed is lost. Does not touch
  // the popup's own field order/behavior -- openPopup() runs unmodified;
  // this only sets the subject input's value once the (synchronously built)
  // modal DOM exists.
  function openInlinePopupFallback(subject) {
    openPopup(inlineState.projectId);
    var subjectField = byId('rf-qi-subject');
    if (subjectField) {
      subjectField.value = subject;
    }
    if (inlineState.input) {
      inlineState.input.value = '';
    }
  }

  function showInlineError(message) {
    var error = inlineState.error;
    if (!error) {
      return;
    }
    error.textContent = message;
    error.hidden = false;
  }

  function hideInlineError(error) {
    if (!error) {
      return;
    }
    error.textContent = '';
    error.hidden = true;
  }

  // ---- shared helpers ----------------------------------------------------

  function collectFields() {
    return recurrenceFields({
      project_id: byId('rf-qi-project').value,
      subject: byId('rf-qi-subject').value,
      tracker_id: byId('rf-qi-tracker').value,
      assigned_to_id: byId('rf-qi-assignee').value,
      priority_id: byId('rf-qi-priority').value,
      description: byId('rf-qi-description').value
    });
  }

  function clearErrors() {
    if (!state.overlay) {
      return;
    }
    state.overlay.querySelectorAll('.rf-qi-error').forEach(function (el) {
      el.textContent = '';
      el.hidden = true;
    });
    var formErrorEl = document.getElementById('rf-qi-form-error');
    if (formErrorEl) {
      formErrorEl.textContent = '';
      formErrorEl.hidden = true;
    }
  }

  function showNotice(message, linkText, linkHref) {
    var notice = byId('rf-qi-notice');
    if (!notice) {
      return;
    }
    notice.innerHTML = '';
    var span = document.createElement('span');
    span.textContent = message;
    notice.appendChild(span);
    if (linkText && linkHref) {
      notice.appendChild(document.createTextNode(' '));
      var link = document.createElement('a');
      link.href = linkHref;
      link.textContent = linkText;
      notice.appendChild(link);
    }
    notice.hidden = false;
  }

  function hideNotice() {
    var notice = byId('rf-qi-notice');
    if (notice) {
      notice.hidden = true;
    }
  }

  // Any network failure, or a non-2xx response that is not the 422
  // validation case, lands here: show the configured error message plus a
  // link to the full issue form, so the user is never stuck with a popup
  // that does nothing.
  function showNetworkError() {
    var config = window.RedmineFriendlySupportConfig;
    showNotice(config.i18n.error, config.i18n.fullForm, config.urls.newIssue);
  }

  function csrfHeaders() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    var headers = { 'X-Requested-With': 'XMLHttpRequest' };
    if (meta) {
      headers['X-CSRF-Token'] = meta.getAttribute('content');
    }
    return headers;
  }

  function toFormBody(fields) {
    var params = new URLSearchParams();
    Object.keys(fields).forEach(function (key) {
      var value = fields[key];
      if (value !== null && value !== undefined) {
        params.append(key, value);
      }
    });
    return params;
  }

  // Never rejects on a non-2xx HTTP response (only on a real network
  // failure) so callers can branch on status (ok / 422 / other) themselves.
  function fetchJson(url, options) {
    options = options || {};
    options.credentials = 'same-origin';
    return fetch(url, options).then(function (response) {
      return response.text().then(function (text) {
        var data = {};
        if (text) {
          try {
            data = JSON.parse(text);
          } catch (e) {
            data = {};
          }
        }
        return { status: response.status, ok: response.ok, data: data };
      });
    });
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    var text = value == null ? '' : String(value);
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();
