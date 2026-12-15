# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DefaultDueDateIntegrationTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :workflows

  def setup
    log_user('admin', 'admin')
  end

  def configured(overrides = {}, &block)
    settings = Redmine::Plugin.find(:redmine_friendly_support).settings[:default].merge(overrides)
    all = { plugin_redmine_friendly_support: settings, rest_api_enabled: '1' }
    # The superseded redmine_default_due_date (if still installed) defaults to
    # enabled in the test DB and would pre-fill today + 7 before our hook runs.
    all[:plugin_redmine_default_due_date] = { 'enabled' => '0' } if Redmine::Plugin.installed?(:redmine_default_due_date)
    with_settings(all, &block)
  end

  def create_full(attributes = {})
    assert_difference 'Issue.count', 1 do
      post '/projects/1/issues', params: { issue: {
        subject: 'Default due date', tracker_id: Project.find(1).trackers.first.id,
        start_date: '2026-12-30', due_date: ''
      }.merge(attributes) }
    end
    assert_response :redirect
    Issue.order(:id).last
  end

  def test_full_form_uses_start_date_and_configured_offset
    configured('default_due_date_days' => '3') do
      assert_equal Date.new(2027, 1, 2), create_full.due_date
    end
  end

  def test_rest_creation_uses_the_same_rule
    configured('default_due_date_days' => '3') do
      assert_difference 'Issue.count', 1 do
        post '/issues.json', params: { issue: {
          project_id: 1, subject: 'REST due date',
          tracker_id: Project.find(1).trackers.first.id, start_date: '2026-12-30'
        } }, headers: {
          'Authorization' => ActionController::HttpAuthentication::Basic.encode_credentials('admin', 'admin')
        }
        assert_response :created
      end
      assert_response :created
      assert_equal Date.new(2027, 1, 2), Issue.order(:id).last.due_date
    end
  end

  def test_full_form_preserves_explicit_due_date
    configured do
      assert_equal Date.new(2027, 2, 1), create_full(due_date: '2027-02-01').due_date
    end
  end

  def test_disabled_feature_and_master_leave_due_date_empty
    %w[default_due_date enabled].each do |key|
      configured(key => '0') { assert_nil create_full.due_date }
    end
  end

  def test_popup_and_inline_creation_use_default
    %w[quick_issue_popup quick_issue_inline_row].each do |feature|
      configured('quick_issue_popup' => false, 'quick_issue_inline_row' => false,
                 feature => true, 'default_due_date_days' => '14') do
        assert_difference 'Issue.count', 1 do
          post '/friendly/quick_issue', params: {
            project_id: 1, subject: 'Quick due date', tracker_id: Project.find(1).trackers.first.id
          }
        end
        assert_response :success
        issue = Issue.order(:id).last
        assert_equal (issue.start_date || Date.current) + 14, issue.due_date
      end
    end
  end
end
