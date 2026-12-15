# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class CalendarDragTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows

  ON = { 'enabled' => true, 'calendar_drag' => true }.freeze

  def setup
    @start = Date.new(2026, 9, 10)
    @due = Date.new(2026, 9, 15)
    Issue.find(1).update_columns(start_date: @start, due_date: @due)
  end

  def move(id, attrs)
    patch "/friendly/issues/#{id}/dates",
          params: { issue: attrs },
          headers: { 'Accept' => 'application/json' }
  end

  # Core require_login answers a JSON request without a REST key with 403
  # (no redirect to the login form).
  def test_requires_login
    with_settings plugin_redmine_friendly_support: ON do
      move(1, due_date: '2026-09-20')
      assert_response :forbidden
    end
    assert_equal @due, Issue.find(1).due_date
  end

  def test_forbidden_when_feature_off
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('calendar_drag' => false) do
      move(1, due_date: '2026-09-20')
      assert_response :forbidden
    end
    assert_equal @due, Issue.find(1).due_date
  end

  def test_forbidden_when_master_switch_off
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('enabled' => false) do
      move(1, due_date: '2026-09-20')
      assert_response :forbidden
    end
  end

  def test_editor_moves_due_date_and_core_journal_is_written
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      assert_difference 'Journal.count', 1 do
        move(1, due_date: '2026-09-20')
      end
      assert_response :success
      body = JSON.parse(response.body)
      assert_equal '2026-09-20', body['due_date']
      assert_equal '2026-09-10', body['start_date']
    end
    issue = Issue.find(1)
    assert_equal Date.new(2026, 9, 20), issue.due_date
    assert_equal @start, issue.start_date
    detail = issue.journals.last.details.detect { |d| d.prop_key == 'due_date' }
    assert detail, 'due_date change recorded in history'
    assert_equal @due.to_s, detail.old_value
  end

  def test_current_lock_version_saves_and_returns_the_new_one
    log_user('jsmith', 'jsmith')
    version = Issue.find(1).lock_version
    with_settings plugin_redmine_friendly_support: ON do
      move(1, due_date: '2026-09-20', lock_version: version)
      assert_response :success
      assert_equal version + 1, JSON.parse(response.body)['lock_version']
    end
  end

  def test_stale_lock_version_is_a_conflict_and_keeps_the_other_edit
    log_user('jsmith', 'jsmith')
    issue = Issue.find(1)
    stale = issue.lock_version
    issue.update!(subject: 'edited elsewhere')
    with_settings plugin_redmine_friendly_support: ON do
      assert_no_difference 'Journal.count' do
        move(1, due_date: '2026-09-20', lock_version: stale)
      end
      assert_response :conflict
      assert JSON.parse(response.body)['errors'].any?
    end
    issue.reload
    assert_equal @due, issue.due_date
    assert_equal 'edited elsewhere', issue.subject
  end

  def test_moves_both_dates
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      move(1, start_date: '2026-09-12', due_date: '2026-09-17')
      assert_response :success
    end
    issue = Issue.find(1)
    assert_equal [Date.new(2026, 9, 12), Date.new(2026, 9, 17)], [issue.start_date, issue.due_date]
  end

  def test_start_after_due_is_rejected_with_core_message
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      move(1, start_date: '2026-09-30')
      assert_response :unprocessable_entity
      errors = JSON.parse(response.body)['errors']
      assert errors.is_a?(Array) && errors.any?
    end
    assert_equal @start, Issue.find(1).start_date
  end

  def test_invalid_date_is_rejected
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      move(1, due_date: 'not-a-date')
      assert_response :unprocessable_entity
    end
    assert_equal @due, Issue.find(1).due_date
  end

  def test_unknown_or_missing_fields_are_rejected
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      move(1, subject: 'hijack')
      assert_response :unprocessable_entity
    end
    assert_not_equal 'hijack', Issue.find(1).subject
  end

  def test_viewer_without_edit_permission_gets_403
    role = Role.generate!(permissions: [:view_issues, :view_calendar])
    user = User.generate! do |u|
      u.login = 'cal_viewer'; u.password = 'calviewer1'; u.password_confirmation = 'calviewer1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('cal_viewer', 'calviewer1')
    with_settings plugin_redmine_friendly_support: ON do
      move(1, due_date: '2026-09-20')
      assert_response :forbidden
    end
    assert_equal @due, Issue.find(1).due_date
  end

  def test_derived_parent_dates_are_not_movable
    log_user('jsmith', 'jsmith')
    parent = Issue.find(1)
    Issue.generate!(project_id: 1, parent_issue_id: parent.id, start_date: @start, due_date: @due)
    with_settings parent_issue_dates: 'derived', plugin_redmine_friendly_support: ON do
      move(parent.id, due_date: '2026-09-25')
      assert_response :forbidden
    end
    assert_equal @due, parent.reload.due_date
  end

  def test_invisible_issue_is_404
    log_user('dlopper', 'foo')
    with_settings plugin_redmine_friendly_support: ON do
      move(4, due_date: '2026-09-20')
      assert_response :not_found
    end
  end

  def calendar_page
    # firstDay depends on the week start; pin it to Monday.
    get '/projects/ecookbook/issues/calendar', params: { year: 2026, month: 9 }
    assert_response :success
  end

  def test_calendar_page_carries_drag_config_for_editable_issues
    log_user('jsmith', 'jsmith')
    with_settings start_of_week: '1', plugin_redmine_friendly_support: ON do
      calendar_page
    end
    assert_includes response.body, 'window.RedmineFriendlyCalendarDrag'
    assert_includes response.body, 'friendly_calendar_drag'
    cfg = JSON.parse(response.body[/window\.RedmineFriendlyCalendarDrag = (\{.*?\});/m, 1])
    assert_equal '2026-08-31', cfg['firstDay']
    assert_equal({ 's' => true, 'd' => true, 'v' => Issue.find(1).lock_version,
                  'start' => '2026-09-10', 'due' => '2026-09-15' }, cfg['issues']['1'])
    assert_match %r{/friendly/issues/__ID__/dates\z}, cfg['url']
  end

  def test_calendar_page_omits_issues_the_user_cannot_edit
    role = Role.generate!(permissions: [:view_issues, :view_calendar])
    user = User.generate! do |u|
      u.login = 'cal_viewer2'; u.password = 'calviewer2'; u.password_confirmation = 'calviewer2'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('cal_viewer2', 'calviewer2')
    with_settings start_of_week: '1', plugin_redmine_friendly_support: ON do
      calendar_page
    end
    cfg = JSON.parse(response.body[/window\.RedmineFriendlyCalendarDrag = (\{.*?\});/m, 1])
    assert_nil cfg['issues']['1']
  end

  def test_calendar_page_has_no_drag_config_when_feature_off
    log_user('jsmith', 'jsmith')
    with_settings start_of_week: '1', plugin_redmine_friendly_support: ON.merge('calendar_drag' => false) do
      calendar_page
    end
    assert_not_includes response.body, 'RedmineFriendlyCalendarDrag'
  end
end
