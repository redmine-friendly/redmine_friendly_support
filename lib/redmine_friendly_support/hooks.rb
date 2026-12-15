# frozen_string_literal: true

require 'redmine'

module RedmineFriendlySupport
  # Injects the popup's (and, since v1.1, the inline add-task row's) JS/CSS
  # and a server-generated config object into every page's <head> when ANY of
  # quick_issue_popup, quick_issue_inline_row or drawer_panel is on -- all
  # three features share the same config object, so any one of them alone is
  # enough to warrant the injection. The friendly_support.js/css asset bundle
  # itself stays gated to popup/inline (see view_layouts_base_html_head
  # below): drawer_panel only needs the config, not those assets. Modeled on
  # redmine_issue_popup/lib/redmine_issue_popup/hooks.rb: strings come from
  # locales (l()), URLs from route helpers, and the .js/.css stay plain-ASCII
  # (see global CLAUDE.md rule on diacritics in code). live_search (logged-in
  # users only) also needs this config and ships its own small asset pair.
  class Hooks < Redmine::Hook::ViewListener
    def view_projects_show_left(context = {})
      project = context[:project]
      return '' unless project
      return '' unless RedmineFriendlySupport.feature?('project_overview_tiles')
      return '' unless project.module_enabled?(:issue_tracking)
      return '' unless User.current.allowed_to?(:view_issues, project)

      tiles = RedmineFriendlySupport::ProjectOverviewStats.new(project).tiles
      context[:controller].send(
        :render_to_string,
        partial: 'projects/friendly_overview_tiles',
        locals: { project: project, tiles: tiles }
      )
    end

    def view_projects_show_right(context = {})
      subproject_counts_tag(context) + member_groups_tag(context)
    end

    # Issue calendar extras, on the calendar page only. Events are read back
    # through the public Calendar#events_on API of the @calendar the core
    # controller already built, so the lists match the rendered chips.
    #
    # Drag and drop (calendar_drag): which issues the current user may re-date
    # (per field, via the same Issue#safe_attribute_names the save endpoint
    # enforces), the grid's first day (cells carry no date in core markup:
    # cell N = firstDay + N days) and the endpoint.
    #
    # Due dates only (calendar_start_chips): the user's current state and the
    # issues whose separate start chip may be hidden - only issues that HAVE a
    # due date (others would vanish from the calendar) and are not one-day.
    def view_calendars_show_bottom(context = {})
      drag_on = RedmineFriendlySupport.feature?('calendar_drag')
      due_only_on = RedmineFriendlySupport.calendar_due_only_toggle?
      return '' unless drag_on || due_only_on

      calendar = context[:controller]&.instance_variable_get(:@calendar)
      return '' unless calendar.respond_to?(:events_on)

      issues = (calendar.startdt..calendar.enddt).flat_map { |day| calendar.events_on(day) }.grep(Issue).uniq
      out = ''.html_safe
      out += calendar_due_only_tags(issues) if due_only_on
      out += calendar_drag_tags(calendar, issues) if drag_on
      out
    end

    def view_layouts_base_html_head(context = {})
      pins_head_tags + issue_layout_tags(context[:controller]) + member_mode_head_tags(context[:controller]) +
        inline_edit_tags(context[:controller]) + base_head_tags
    end

    def view_issues_show_details_bottom(context = {})
      issue = context[:issue]
      return '' unless issue && pins_on?
      return '' if context[:controller].is_a?(FriendlyInlineEditsController)

      context[:controller].send(
        :render_to_string,
        partial: 'friendly_pins/toggle',
        locals: { issue: issue, pinned: PinnedIssues.pinned?(User.current, issue), back_url: issue_path(issue) }
      )
    end

    def view_issues_show_description_bottom(context = {})
      out = ''.html_safe
      out += '<span class="rf-ie-fw-end" hidden></span>'.html_safe if RedmineFriendlySupport.inline_edit?
      issue = context[:issue]
      return out unless issue && QuickComment.show?(issue, User.current)

      out + context[:controller].send(:render_to_string, partial: 'friendly_quick_comment/box', locals: { issue: issue })
    end

    def view_issues_context_menu_end(context = {})
      issues = Array(context[:issues])
      return '' if issues.empty? || !pins_on?

      pinned_ids = PinnedIssues.raw_ids(User.current)
      ids = issues.map(&:id)
      context[:controller].send(
        :render_to_string,
        partial: 'friendly_pins/context_menu',
        locals: { ids: ids, back: context[:back],
                  can_pin: ids.any? { |id| !pinned_ids.include?(id) },
                  can_unpin: ids.any? { |id| pinned_ids.include?(id) } }
      )
    end

    def view_layouts_base_body_bottom(context = {})
      return '' unless pins_on?

      context[:controller].send(
        :render_to_string,
        partial: 'friendly_pins/sidebar',
        locals: { issues: PinnedIssues.issues(User.current) }
      )
    end

    def base_head_tags
      popup_on = RedmineFriendlySupport.feature?('quick_issue_popup')
      inline_row_on = RedmineFriendlySupport.feature?('quick_issue_inline_row')
      drawer_on = RedmineFriendlySupport.drawer_panel?
      search_on = RedmineFriendlySupport.live_search? && User.current.logged?
      return '' unless popup_on || inline_row_on || drawer_on || search_on

      root = Redmine::Utils.relative_url_root
      config = {
        rootUrl: root,
        afterCreate: Setting.plugin_redmine_friendly_support['after_create'],
        currentUserId: User.current.id,
        currentUserName: User.current.name,
        currentUserFirstname: User.current.firstname,
        features: {
          popup: popup_on,
          inlineRow: inline_row_on,
          drawer: drawer_on,
          liveSearch: search_on
        },
        urls: {
          bootstrap: friendly_quick_issue_bootstrap_path,
          create: friendly_quick_issue_path,
          draft: friendly_quick_issue_draft_path,
          newIssue: new_issue_path
        },
        personalTask: popup_on ? Companions.personal_task_config(self) : nil,
        recurrence: popup_on ? Companions.recurrence_config : nil,
        drawer: {
          enabled: drawer_on,
          urls: {
            showTemplate: "#{root}/friendly/issue_drawer/__ID__",
            toggleTemplate: "#{root}/friendly/issue_drawer/__ID__/checklist/__ITEM__/toggle",
            issueTemplate: "#{root}/issues/__ID__"
          },
          i18n: {
            loading: l(:label_friendly_drawer_loading),
            error: l(:label_friendly_drawer_error),
            saveError: l(:label_friendly_drawer_save_error),
            showMore: l(:label_friendly_drawer_show_more),
            showLess: l(:label_friendly_drawer_show_less)
          }
        },
        search: {
          url: friendly_search_path,
          issueTemplate: "#{root}/issues/__ID__",
          projectTemplate: "#{root}/projects/__ID__",
          i18n: {
            issues: l(:label_friendly_search_issues),
            projects: l(:label_friendly_search_projects),
            all: l(:label_friendly_search_all),
            empty: l(:label_friendly_search_empty)
          }
        },
        i18n: {
          title: l(:label_friendly_quick_issue_title),
          subject: l(:label_friendly_quick_issue_subject),
          project: l(:label_friendly_quick_issue_project),
          tracker: l(:label_friendly_quick_issue_tracker),
          assignee: l(:label_friendly_quick_issue_assignee),
          unassigned: l(:label_friendly_quick_issue_unassigned),
          priority: l(:label_friendly_quick_issue_priority),
          description: l(:label_friendly_quick_issue_description),
          checklist: l(:label_friendly_quick_issue_checklist),
          checklistHint: l(:label_friendly_quick_issue_checklist_hint),
          more: l(:label_friendly_quick_issue_more),
          fullForm: l(:label_friendly_quick_issue_full_form),
          create: l(:label_friendly_quick_issue_create),
          cancel: l(:label_friendly_quick_issue_cancel),
          error: l(:label_friendly_quick_issue_error),
          noProjects: l(:label_friendly_quick_issue_no_projects),
          created: l(:label_friendly_quick_issue_created),
          inlinePlaceholder: l(:label_friendly_quick_issue_inline_placeholder),
          kindIssue: l(:label_friendly_quick_issue_kind_issue),
          kindPersonal: l(:label_friendly_quick_issue_kind_personal),
          plannedDate: l(:label_friendly_quick_issue_planned_date),
          dueDate: l(:label_friendly_quick_issue_due_date),
          createdPersonal: l(:label_friendly_quick_issue_created_personal),
          openMyWork: l(:label_friendly_quick_issue_open_my_work)
        }
      }.to_json

      tags = javascript_tag("window.RedmineFriendlySupportConfig = #{config};")
      # The popup/inline assets ship only for their own features; the drawer's
      # JS/CSS live in the theme (theme.js / application.css) except the small
      # checklist add box, which is plugin-only (needs the in-house backend).
      if popup_on || inline_row_on
        tags += stylesheet_link_tag('friendly_support.css', plugin: :redmine_friendly_support)
        tags += javascript_include_tag('friendly_support.js', plugin: :redmine_friendly_support)
      end
      if drawer_on && User.current.logged?
        tags += stylesheet_link_tag('friendly_drawer_checklist.css', plugin: :redmine_friendly_support)
        tags += javascript_include_tag('friendly_drawer_checklist.js', plugin: :redmine_friendly_support)
      end
      if search_on
        tags += stylesheet_link_tag('friendly_search.css', plugin: :redmine_friendly_support)
        tags += javascript_include_tag('friendly_search.js', plugin: :redmine_friendly_support)
      end
      tags
    end

    private :base_head_tags

    private

    # Direct-subproject counts for the theme's Subprojects card. Reuses the
    # @subprojects core already loaded for the box, so this adds one query.
    def subproject_counts_tag(context)
      project = context[:project]
      return ''.html_safe unless project
      return ''.html_safe unless RedmineFriendlySupport.subproject_counts?
      return ''.html_safe if project.leaf?

      controller = context[:controller]
      children = controller.instance_variable_get(:@subprojects)
      counts = RedmineFriendlySupport::SubprojectCounts.new(project, User.current, children: children).counts
      return ''.html_safe if counts.empty?

      controller.send(:render_to_string, partial: 'projects/friendly_subproject_counts', locals: { counts: counts })
    end

    # Members card "groups" mode: the role lines are rendered here into a
    # <template> (core link_to_principal markup), friendly_member_mode.js
    # swaps them in. Only for projects that have a group member.
    def member_groups_tag(context)
      project = context[:project]
      controller = context[:controller]
      return ''.html_safe unless project && controller && RedmineFriendlySupport.member_mode_toggle?
      return ''.html_safe if controller.instance_variable_get(:@principals_by_role).blank?

      groups = RedmineFriendlySupport::MemberGroups.new(project)
      return ''.html_safe unless groups.any_group?

      user = User.current
      controller.send(
        :render_to_string,
        partial: 'projects/friendly_member_groups',
        locals: { rows: groups.roles, mode: RedmineFriendlySupport.member_mode(user), toggle: user.logged? }
      )
    end

    def member_mode_head_tags(controller)
      return ''.html_safe unless RedmineFriendlySupport.member_mode_toggle?
      return ''.html_safe unless controller &&
                                 controller.controller_name == 'projects' && controller.action_name == 'show'

      stylesheet_link_tag('friendly_member_mode.css', plugin: :redmine_friendly_support) +
        javascript_include_tag('friendly_member_mode.js', plugin: :redmine_friendly_support)
    end

    def issue_layout_tags(controller)
      return ''.html_safe unless RedmineFriendlySupport.feature?('issue_layout')
      return ''.html_safe unless controller &&
                                 controller.controller_name == 'issues' && controller.action_name == 'show'

      tab = User.current.pref.history_default_tab.to_s
      config = {
        notesDefault: ['', 'notes'].include?(tab),
        i18n: {
          noComments: l(:label_friendly_issue_layout_no_comments),
          showAll: l(:label_friendly_issue_layout_show_all),
          showOpen: l(:label_friendly_issue_layout_show_open),
          aside: l(:label_friendly_issue_layout_aside),
          comments: l(:label_friendly_issue_layout_comments),
          showHistory: l(:label_friendly_issue_layout_show_history)
        }
      }
      javascript_tag("window.RedmineFriendlyIssueLayout = #{config.to_json};") +
        stylesheet_link_tag('friendly_issue_layout.css', plugin: :redmine_friendly_support) +
        javascript_include_tag('friendly_issue_layout.js', plugin: :redmine_friendly_support)
    end

    def inline_edit_tags(controller)
      return ''.html_safe unless RedmineFriendlySupport.inline_edit? && User.current.logged? && controller

      list = controller.controller_name == 'issues' && controller.action_name == 'index'
      drawer = RedmineFriendlySupport.drawer_panel? && inline_edit_drawer_page?(controller)
      issue = inline_edit_detail_issue(controller)
      return ''.html_safe unless list || drawer || issue

      scripts = ['friendly_inline_edit.js']
      scripts << 'friendly_inline_edit_list.js' if list
      scripts << 'friendly_inline_edit_drawer.js' if drawer
      scripts << 'friendly_inline_edit_detail.js' if issue
      javascript_tag("window.RedmineFriendlyInlineEdit = #{inline_edit_config(issue).to_json};") +
        stylesheet_link_tag('friendly_inline_edit.css', plugin: :redmine_friendly_support) +
        javascript_include_tag(*scripts, plugin: :redmine_friendly_support)
    end

    # Pages where the theme opens the issue drawer.
    def inline_edit_drawer_page?(controller)
      name = controller.controller_name
      action = controller.action_name
      (name == 'issues' && action == 'index') || (name == 'calendars' && action == 'show') ||
        (name == 'my' && action == 'page') || name == 'my_work'
    end

    def inline_edit_detail_issue(controller)
      return unless controller.controller_name == 'issues' && controller.action_name == 'show'

      issue = controller.instance_variable_get(:@issue)
      issue if issue.is_a?(Issue) && issue.persisted?
    end

    def inline_edit_config(issue = nil)
      i18n = %w[readonly conflict overwrite expired error retry groups close discard save cancel
                bold italic bullets numbers link].index_with { |k| l(:"label_friendly_inline_edit_#{k}") }
      i18n['openIssue'] = l(:label_friendly_inline_edit_open_issue)
      i18n['linkUrl'] = l(:label_friendly_inline_edit_link_url)
      i18n['addDescription'] = l(:label_friendly_inline_edit_add_description)
      i18n['discardAny'] = l(:label_friendly_inline_edit_discard_any)
      i18n['unsupported'] = l(:error_friendly_inline_edit_unsupported_format)
      {
        url: "#{Redmine::Utils.relative_url_root}/friendly/issues/__ID__/inline/__FIELD__",
        i18n: i18n
      }.tap { |c| c[:detail] = inline_edit_detail_config(issue) if issue }
    end

    def inline_edit_detail_config(issue)
      user = User.current
      {
        issueId: issue.id,
        editable: RedmineFriendlySupport::InlineFields.editable_fields(issue, user),
        reverseComments: user.wants_comments_in_reverse_order?
      }
    end

    def pins_on?
      PinnedIssues.enabled? && User.current.logged?
    end

    def pins_head_tags
      return ''.html_safe unless pins_on?

      config = { i18n: { error: l(:error_friendly_pin_failed) } }
      javascript_tag("window.RedmineFriendlyPins = #{config.to_json};") +
        stylesheet_link_tag('friendly_pins.css', plugin: :redmine_friendly_support) +
        javascript_include_tag('friendly_pins.js', plugin: :redmine_friendly_support)
    end

    def calendar_due_only_tags(issues)
      user = User.current
      hide = issues.select { |i| i.due_date && i.start_date && i.start_date != i.due_date }.map(&:id)
      config = {
        on: RedmineFriendlySupport.calendar_due_only?(user),
        toggle: user.logged?,
        url: "#{Redmine::Utils.relative_url_root}/friendly/calendar/preferences",
        hide: hide,
        i18n: {
          label: l(:label_friendly_calendar_due_only),
          title: l(:label_friendly_calendar_due_only_title),
          error: l(:label_friendly_calendar_due_only_error)
        }
      }
      javascript_tag("window.RedmineFriendlyCalendarDueOnly = #{config.to_json};") +
        stylesheet_link_tag('friendly_calendar_due_only.css', plugin: :redmine_friendly_support) +
        javascript_include_tag('friendly_calendar_due_only.js', plugin: :redmine_friendly_support)
    end

    def calendar_drag_tags(calendar, issues)
      user = User.current
      movable = issues.each_with_object({}) do |issue, map|
        names = issue.safe_attribute_names(user)
        start_ok = names.include?('start_date')
        due_ok = names.include?('due_date')
        next unless start_ok || due_ok

        map[issue.id] = { s: start_ok, d: due_ok, v: issue.lock_version,
                          start: issue.start_date&.iso8601, due: issue.due_date&.iso8601 }
      end
      config = {
        firstDay: calendar.startdt.iso8601,
        url: "#{Redmine::Utils.relative_url_root}/friendly/issues/__ID__/dates",
        issues: movable,
        i18n: {
          moved: l(:label_friendly_calendar_drag_moved),
          undo: l(:label_friendly_calendar_drag_undo),
          reverted: l(:label_friendly_calendar_drag_reverted),
          error: l(:label_friendly_calendar_drag_error)
        }
      }
      javascript_tag("window.RedmineFriendlyCalendarDrag = #{config.to_json};") +
        stylesheet_link_tag('friendly_calendar_drag.css', plugin: :redmine_friendly_support) +
        javascript_include_tag('friendly_calendar_drag.js', plugin: :redmine_friendly_support)
    end
  end
end
