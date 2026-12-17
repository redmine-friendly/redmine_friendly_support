# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 2, new_status_id: 1)
    Issue.find(1).update_columns(status_id: 1, assigned_to_id: nil, start_date: nil,
                                 due_date: Date.new(2026, 10, 20))
  end

  def editor(id, field)
    get "/friendly/issues/#{id}/inline/#{field}", headers: JSON_HEADERS
    response.parsed_body
  end

  def save(id, field, value, lock = nil)
    lock ||= Issue.find(id).lock_version
    patch "/friendly/issues/#{id}/inline/#{field}",
          params: { issue: { field => value, lock_version: lock } }, headers: JSON_HEADERS
    response.body.blank? ? nil : response.parsed_body
  end

  def remove_listener(hook)
    Redmine::Hook.class_variable_get(:@@listener_classes).delete(hook)
    Redmine::Hook.clear_listeners_instances
  end

  def with_on(&block)
    with_settings(plugin_redmine_friendly_support: ON, &block)
  end

  def test_requires_login
    with_on { get '/friendly/issues/1/inline/subject', headers: JSON_HEADERS }
    assert_response :forbidden
    assert response.body.blank?, 'core answers without a JSON body'
  end

  def test_disabled_feature_is_403_with_code
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('inline_edit' => false)) do
      assert_equal 'disabled', editor(1, 'subject')['code']
    end
    assert_response :forbidden
  end

  def test_unknown_field_is_404
    log_user('jsmith', 'jsmith')
    with_on { get '/friendly/issues/1/inline/notes', headers: JSON_HEADERS }
    assert_response :not_found
  end

  def test_invisible_issue_is_404_with_code
    Issue.find(1).update_columns(is_private: true, author_id: 1, assigned_to_id: nil)
    Role.find(2).update!(issues_visibility: 'own')
    log_user('dlopper', 'foo')
    with_on { assert_equal 'not_found', editor(1, 'subject')['code'] }
    assert_response :not_found
  end

  def test_subject_editor
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'subject') }
    assert_response :success
    assert_equal true, body['editable']
    assert_equal Issue.find(1).subject, body['value']
    assert_equal true, body['required']
    assert_equal Issue.find(1).lock_version, body['lock_version']
    assert_match %r{<a href="/issues/1">}, body['html']
    assert_no_match(/<td/, body['html'])
    assert_nil body['options']
  end

  def test_status_options_follow_workflow
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'status_id') }
    assert_equal true, body['required']
    assert_equal [1, 2], body['options'].map { |o| o['value'] }.sort
  end

  def test_status_without_other_transition_is_not_editable
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'status_id') }
    assert_equal false, body['editable']
    assert body['reason'].present?
  end

  def test_assignee_options
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'assigned_to_id') }
    values = body['options'].map { |o| o['value'] }
    assert_nil values.first, 'blank first when not required'
    assert_equal I18n.t(:label_friendly_inline_edit_unassigned), body['options'].first['label']
    assert_equal 2, values[1], 'me (jsmith) second'
    assert_equal Issue.find(1).assignable_users.map(&:id).sort, values.compact.drop(1).sort
  end

  def test_required_assignee_has_no_blank
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 1, field_name: 'assigned_to_id', rule: 'required')
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'assigned_to_id') }
    assert_equal true, body['required']
    assert_not_includes body['options'].map { |o| o['value'] }, nil
  end

  def test_readonly_field_from_workflow
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 1, field_name: 'due_date', rule: 'readonly')
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'due_date') }
    assert_equal false, body['editable']
  end

  def test_without_edit_permission
    Role.find(1).remove_permission!(:edit_issues)
    Role.find(1).remove_permission!(:edit_own_issues)
    log_user('jsmith', 'jsmith')
    assert_equal false, with_on { editor(1, 'subject') }['editable']
  end

  def test_due_date_value_is_iso
    log_user('jsmith', 'jsmith')
    assert_equal '2026-10-20', with_on { editor(1, 'due_date') }['value']
  end

  def test_saves_subject_with_journal_and_returns_cell
    log_user('jsmith', 'jsmith')
    lock = Issue.find(1).lock_version
    body = nil
    with_on do
      assert_difference 'Journal.count', 1 do
        body = save(1, 'subject', 'Renamed inline', lock)
      end
    end
    assert_response :success
    assert_equal 'Renamed inline', Issue.find(1).subject
    assert_equal 'Renamed inline', body['value']
    assert_match(/Renamed inline/, body['html'])
    assert_equal lock + 1, body['lock_version']
    assert_includes body['row_classes'], 'status-1'
  end

  def test_status_change_updates_row_classes
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'status_id', '2') }
    assert_response :success
    assert_equal 2, Issue.find(1).status_id
    assert_includes body['row_classes'].split, 'status-2'
  end

  def test_forbidden_transition_is_422_value_and_nothing_changes
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'status_id', '5') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal 1, Issue.find(1).status_id
  end

  def test_transition_removed_between_get_and_patch
    log_user('jsmith', 'jsmith')
    lock = with_on { editor(1, 'status_id') }['lock_version']
    WorkflowTransition.where(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 3)
    body = with_on { save(1, 'status_id', '2', lock) }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal 1, Issue.find(1).status_id
  end

  def test_assignee_outside_assignable_users_is_422
    log_user('jsmith', 'jsmith')
    outsider = User.find(7)
    assert_not_includes Issue.find(1).assignable_users, outsider
    body = with_on { save(1, 'assigned_to_id', outsider.id.to_s) }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_nil Issue.find(1).assigned_to_id
  end

  def test_assignee_set_and_cleared
    log_user('jsmith', 'jsmith')
    with_on { save(1, 'assigned_to_id', '3') }
    assert_response :success
    assert_equal 3, Issue.find(1).assigned_to_id
    body = with_on { save(1, 'assigned_to_id', '') }
    assert_response :success
    assert_nil Issue.find(1).assigned_to_id
    assert_equal '', body['html'].to_s.strip
  end

  def test_blank_subject_is_validation_error
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'subject', '') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
    assert_equal false, body['open_issue']
    assert body['errors'].any?
  end

  def test_status_validation_error_offers_open_issue
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 2, field_name: 'due_date', rule: 'required')
    Issue.find(1).update_columns(due_date: nil)
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'status_id', '2') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
    assert_equal true, body['open_issue']
    assert_equal 1, Issue.find(1).status_id
  end

  def test_readonly_field_patch_is_403
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 1, field_name: 'due_date', rule: 'readonly')
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'due_date', '2026-12-01') }
    assert_response :forbidden
    assert_equal 'forbidden', body['code']
  end

  def test_derived_due_date_patch_is_403
    child = Issue.generate!(project_id: 1, tracker_id: 1, parent_issue_id: 1, due_date: Date.new(2026, 11, 1))
    assert child.persisted?
    log_user('jsmith', 'jsmith')
    with_settings(parent_issue_dates: 'derived', plugin_redmine_friendly_support: ON) do
      save(1, 'due_date', '2026-12-01')
    end
    assert_response :forbidden
    assert_equal 'forbidden', response.parsed_body['code']
  end

  def test_invalid_lock_versions_are_rejected_without_change
    log_user('jsmith', 'jsmith')
    [nil, '', '-1', 'abc'].each do |lock|
      assert_no_difference 'Journal.count' do
        with_on do
          patch '/friendly/issues/1/inline/subject',
                params: { issue: { subject: 'X', lock_version: lock }.compact }, headers: JSON_HEADERS
        end
      end
      assert_response :unprocessable_entity
      assert_equal 'lock_version', response.parsed_body['code'], "lock=#{lock.inspect}"
    end
    assert_not_equal 'X', Issue.find(1).subject
  end

  def test_due_date_out_of_range_or_malformed_is_422_value
    log_user('jsmith', 'jsmith')
    ['0002-10-20', '10000-01-01', '2026-1-1', 'abc'].each do |v|
      with_on { save(1, 'due_date', v) }
      assert_response :unprocessable_entity
      assert_equal 'value', response.parsed_body['code'], v
    end
    assert_equal Date.new(2026, 10, 20), Issue.find(1).due_date
    body = with_on { save(1, 'due_date', '2026-11-01') }
    assert_response :success
    assert_equal '2026-11-01', body['value']
  end

  def test_malformed_issue_param_is_422_not_500
    log_user('jsmith', 'jsmith')
    with_on { patch '/friendly/issues/1/inline/subject', params: { issue: 'abc' }, headers: JSON_HEADERS }
    assert_response :unprocessable_entity
    assert_equal 'lock_version', response.parsed_body['code']
    with_on do
      patch '/friendly/issues/1/inline/subject',
            params: { issue: { subject: ['a'], lock_version: Issue.find(1).lock_version } }, headers: JSON_HEADERS
    end
    assert_response :unprocessable_entity
    assert_equal 'value', response.parsed_body['code']
    with_on { save(1, 'subject', 'X', '1' * 20) }
    assert_response :unprocessable_entity
    assert_equal 'lock_version', response.parsed_body['code']
  end

  def test_stale_lock_version_returns_fresh_state
    log_user('jsmith', 'jsmith')
    stale = Issue.find(1).lock_version
    other = Issue.find(1)
    other.init_journal(User.find(1))
    other.subject = 'Changed elsewhere'
    other.save!
    body = with_on { save(1, 'subject', 'Mine', stale) }
    assert_response :conflict
    assert_equal 'conflict', body['code']
    assert_equal 'Changed elsewhere', body['value']
    assert_equal Issue.find(1).lock_version, body['lock_version']
    assert_match(/Changed elsewhere/, body['html'])
    assert_match(/\bissue\b/, body['row_classes'])
    assert_equal 'Changed elsewhere', Issue.find(1).subject
  end

  def test_edit_hooks_run_and_notification_is_sent
    calls = []
    hook = Class.new(Redmine::Hook::Listener) do
      define_method(:controller_issues_edit_before_save) { |ctx| calls << [:before, ctx[:journal].present?] }
      define_method(:controller_issues_edit_after_save) { |ctx| calls << [:after, ctx[:issue].subject] }
    end
    ActionMailer::Base.deliveries.clear
    Issue.find(1).update_columns(assigned_to_id: 3)
    log_user('jsmith', 'jsmith')
    with_settings(notified_events: %w[issue_updated], plugin_redmine_friendly_support: ON) do
      save(1, 'subject', 'Hooked')
    end
    assert_response :success
    assert_equal [[:before, true], [:after, 'Hooked']], calls
    assert ActionMailer::Base.deliveries.any? { |m| m.to.include?(User.find(3).mail) || m.bcc.to_a.include?(User.find(3).mail) }
  ensure
    remove_listener(hook) if hook
  end

  def test_failed_save_does_not_run_after_hook
    calls = []
    hook = Class.new(Redmine::Hook::Listener) do
      define_method(:controller_issues_edit_after_save) { |_ctx| calls << :after }
    end
    log_user('jsmith', 'jsmith')
    with_on { save(1, 'subject', '') }
    assert_response :unprocessable_entity
    assert_empty calls
  ensure
    remove_listener(hook) if hook
  end

  def test_csrf_is_enforced
    log_user('jsmith', 'jsmith')
    ActionController::Base.allow_forgery_protection = true
    with_on { save(1, 'subject', 'No token') }
    assert_response :unprocessable_entity
    assert response.body.blank? || response.parsed_body['code'].nil?
    assert_not_equal 'No token', Issue.find(1).subject
  ensure
    ActionController::Base.allow_forgery_protection = false
  end

  def test_required_assignee_blank_is_422_value
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 1, field_name: 'assigned_to_id', rule: 'required')
    Issue.find(1).update_columns(assigned_to_id: 3)
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'assigned_to_id', '') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal 3, Issue.find(1).assigned_to_id
  end

  def test_conflict_when_issue_vanished_is_404_with_code
    log_user('jsmith', 'jsmith')
    stale = Issue.find(1).lock_version
    other = Issue.find(1)
    other.init_journal(User.find(1))
    other.subject = 'Changed elsewhere'
    other.save!
    real = Issue.method(:find_by)
    calls = 0
    finder = lambda do |*args, **opts|
      calls += 1
      calls == 1 ? real.call(*args, **opts) : nil
    end
    body = stub_singleton(Issue, :find_by, finder) { with_on { save(1, 'subject', 'Mine', stale) } }
    assert_response :not_found
    assert_equal 'not_found', body['code']
    assert_nil body['value']
    assert_equal 'Changed elsewhere', Issue.find(1).subject
  end
end
