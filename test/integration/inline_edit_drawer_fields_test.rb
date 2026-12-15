# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditDrawerFieldsTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles, :trackers,
           :projects_trackers, :enabled_modules, :enumerations, :issue_statuses, :issues, :workflows

  ON = { 'enabled' => true, 'inline_edit' => true, 'drawer_panel' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    Issue.find(1).update_columns(status_id: 1, due_date: Date.new(2000, 1, 1), description: '<p>d</p>')
    log_user('jsmith', 'jsmith')
  end

  def with_on(&block)
    with_settings(text_formatting: 'CKEditor', plugin_redmine_friendly_support: ON, &block)
  end

  def test_get_returns_drawer_html_and_all_fields
    with_on { get '/friendly/issues/1/inline/status_id', headers: JSON_HEADERS }
    body = response.parsed_body
    assert_match(/data-rf-slot="status_id"/, body['drawer_html'])
    assert_match(/rf-status-1/, body['drawer_html'])
    assert_equal %w[assigned_to_id description due_date status_id subject], body['drawer_fields'].keys.sort
    assert_match(/data-rf-field="subject"/, body['drawer_fields']['subject'])
    assert_match(/rf-chip--overdue/, body['drawer_fields']['due_date'])
    assert_match(/data-rf-mode="rich"/, body['drawer_fields']['description'])
  end

  def test_patch_status_updates_badge_and_other_fields_editability
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 2, field_name: 'subject', rule: 'readonly')
    with_on do
      patch '/friendly/issues/1/inline/status_id',
            params: { issue: { status_id: '2', lock_version: Issue.find(1).lock_version } }, headers: JSON_HEADERS
    end
    assert_response :success
    body = response.parsed_body
    assert_match(/rf-status-2/, body['drawer_html'])
    assert_match(/data-rf-slot="subject"/, body['drawer_fields']['subject'])
    assert_no_match(/data-rf-field=/, body['drawer_fields']['subject'])
  end

  def test_conflict_carries_drawer_fields
    stale = Issue.find(1).lock_version
    Issue.find(1).tap { |i| i.init_journal(User.find(1)); i.subject = 'Other'; i.save! }
    with_on do
      patch '/friendly/issues/1/inline/subject',
            params: { issue: { subject: 'Mine', lock_version: stale } }, headers: JSON_HEADERS
    end
    assert_response :conflict
    assert_match(/Other/, response.parsed_body['drawer_fields']['subject'])
  end

  def test_empty_editable_assignee_and_due_date_show_placeholder
    Issue.find(1).update_columns(assigned_to_id: nil, due_date: nil)
    with_on { get '/friendly/issues/1/inline/assigned_to_id', headers: JSON_HEADERS }
    fields = response.parsed_body['drawer_fields']
    assert_match(/data-rf-field="assigned_to_id"/, fields['assigned_to_id'])
    assert_match(/class="rf-drawer-empty"/, fields['assigned_to_id'])
    assert_match(/data-rf-field="due_date"/, fields['due_date'])
    assert_match(/class="rf-drawer-empty"/, fields['due_date'])
  end

  def test_empty_readonly_assignee_has_no_placeholder
    Issue.find(1).update_columns(assigned_to_id: nil)
    Role.find(1).remove_permission!(:edit_issues)
    Role.find(1).remove_permission!(:edit_own_issues)
    with_on { get '/friendly/issues/1/inline/subject', headers: JSON_HEADERS }
    assert_no_match(/rf-drawer-empty/, response.parsed_body['drawer_fields']['assigned_to_id'])
  end

  def test_not_editable_field_has_slot_without_field
    Role.find(1).remove_permission!(:edit_issues)
    Role.find(1).remove_permission!(:edit_own_issues)
    with_on { get '/friendly/issues/1/inline/subject', headers: JSON_HEADERS }
    html = response.parsed_body['drawer_html']
    assert_match(/data-rf-slot="subject"/, html)
    assert_no_match(/data-rf-field/, html)
  end
end
