# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditFieldsTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :versions, :issue_categories, :custom_fields,
           :custom_values, :custom_fields_projects, :custom_fields_trackers

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 2, new_status_id: 1)
    Issue.find(1).update_columns(status_id: 1, assigned_to_id: nil, due_date: Date.new(2026, 10, 20),
                                 fixed_version_id: nil, category_id: nil)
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

  def with_on(&block)
    with_settings(plugin_redmine_friendly_support: ON, &block)
  end

  def test_priority_options_and_save
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'priority_id') }
    assert_equal true, body['editable']
    assert_equal IssuePriority.active.map(&:name), body['options'].map { |o| o['label'] }
    high = IssuePriority.find_by!(name: 'High')
    assert_difference 'JournalDetail.count', 1 do
      with_on { save(1, 'priority_id', high.id.to_s) }
    end
    assert_response :success
    assert_equal 'High', Issue.find(1).priority.name
    assert_equal 'priority_id', JournalDetail.order(:id).last.prop_key
  end

  def test_priority_rejects_foreign_id
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'priority_id', '999') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_done_ratio_uses_interval
    log_user('jsmith', 'jsmith')
    with_settings(issue_done_ratio_interval: '5', plugin_redmine_friendly_support: ON) do
      assert_equal((0..100).step(5).to_a, editor(1, 'done_ratio')['options'].map { |o| o['value'] })
    end
    Issue.find(1).update_columns(done_ratio: 33)
    with_settings(issue_done_ratio_interval: '10', plugin_redmine_friendly_support: ON) do
      assert_includes editor(1, 'done_ratio')['options'].map { |o| o['value'] }, 33
      save(1, 'done_ratio', '40')
      assert_response :success
      assert_equal 40, Issue.find(1).done_ratio
      body = save(1, 'done_ratio', '41')
      assert_response :unprocessable_entity
      assert_equal 'value', body['code']
    end
  end

  def test_done_ratio_readonly_when_derived
    log_user('jsmith', 'jsmith')
    with_settings(issue_done_ratio: 'issue_status', plugin_redmine_friendly_support: ON) do
      assert_equal false, editor(1, 'done_ratio')['editable']
      body = save(1, 'done_ratio', '40')
      assert_response :forbidden
      assert_equal 'forbidden', body['code']
    end
    assert_not_equal 40, Issue.find(1).done_ratio
  end

  def test_start_date_after_due_date_is_validation_422
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'start_date', '2026-10-25') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
    with_on { save(1, 'start_date', '2026-10-01') }
    assert_response :success
    assert_equal Date.new(2026, 10, 1), Issue.find(1).start_date
    body = with_on { save(1, 'start_date', '2026-13-01') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_fixed_version_options_are_assignable_versions
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'fixed_version_id') }
    assert_equal Issue.find(1).assignable_versions.map(&:id), body['options'].map { |o| o['value'] }.compact
    Version.find(1).update_columns(status: 'closed')
    body = with_on { save(1, 'fixed_version_id', '1') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    Issue.find(1).update_columns(fixed_version_id: 2)
    with_on { save(1, 'fixed_version_id', '') }
    assert_response :success
    assert_nil Issue.find(1).fixed_version_id
  end

  def test_own_closed_version_stays_allowed_other_closed_rejected
    Issue.find(1).update_columns(fixed_version_id: 2)
    Version.where(id: [1, 2]).update_all(status: 'closed')
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'fixed_version_id') }
    assert_includes body['options'].map { |o| o['value'] }, 2
    with_on { save(1, 'fixed_version_id', '2') }
    assert_response :success
    assert_equal 2, Issue.find(1).fixed_version_id
    body = with_on { save(1, 'fixed_version_id', '1') }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal 2, Issue.find(1).fixed_version_id
  end

  def test_category_from_another_project_rejected
    foreign = IssueCategory.where.not(project_id: 1).first!
    log_user('jsmith', 'jsmith')
    body = with_on { save(1, 'category_id', foreign.id.to_s) }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_nil Issue.find(1).category_id
  end

  def test_category_options_and_clear
    log_user('jsmith', 'jsmith')
    body = with_on { editor(1, 'category_id') }
    values = body['options'].map { |o| o['value'] }
    assert_nil values.first
    assert_equal Project.find(1).issue_categories.map(&:id).sort, values.compact.sort
    with_on { save(1, 'category_id', '1') }
    assert_response :success
    assert_equal 1, Issue.find(1).category_id
    with_on { save(1, 'category_id', '') }
    assert_response :success
    assert_nil Issue.find(1).category_id
  end

  def test_new_fields_hidden_by_tracker_core_fields_are_readonly
    tracker = Tracker.find(1)
    tracker.core_fields = tracker.core_fields - ['priority_id']
    tracker.save!
    log_user('jsmith', 'jsmith')
    assert_equal false, with_on { editor(1, 'priority_id') }['editable']
  end

  def test_unknown_cf_route_is_404_until_task2
    log_user('jsmith', 'jsmith')
    with_on { get '/friendly/issues/1/inline/cf_abc', headers: JSON_HEADERS }
    assert_response :not_found
  end
end
