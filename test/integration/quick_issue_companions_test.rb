# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class QuickIssueCompanionsTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :workflows

  POPUP_ON = { 'enabled' => true, 'quick_issue_popup' => true, 'after_create' => 'redirect' }.freeze

  def setup
    role = Role.generate!(permissions: [:view_issues, :add_issues, :edit_issues])
    user = User.generate! do |u|
      u.login = 'quickcomp'; u.password = 'quickcomppass1'; u.password_confirmation = 'quickcomppass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('quickcomp', 'quickcomppass1')
  end

  def test_config_omits_companions_when_unavailable
    RedmineFriendlySupport::Companions.stubs(:my_work?).returns(false)
    RedmineFriendlySupport::Companions.stubs(:recurring_tasks?).returns(false)
    config = page_config
    assert_nil config['personalTask']
    assert_nil config['recurrence']
  end

  def test_config_offers_personal_task_when_my_work_enabled
    skip 'redmine_friendly_my_work not installed' unless Redmine::Plugin.installed?(:redmine_friendly_my_work)

    with_settings plugin_redmine_friendly_my_work: Setting.plugin_redmine_friendly_my_work.merge('enabled' => '1') do
      personal = page_config['personalTask']
      assert personal
      assert_equal '/my-work/tasks', personal['url']
      assert_equal '/my-work/inbox', personal['inboxUrl']
    end
  end

  def test_personal_task_checklist_flag_follows_my_work_checklist_support
    skip 'MyWork::TaskChecklist not available' unless defined?(::MyWork::TaskChecklist)

    with_settings plugin_redmine_friendly_my_work: Setting.plugin_redmine_friendly_my_work.merge('enabled' => '1') do
      with_settings plugin_redmine_friendly_checklists: { 'enabled' => '1' } do
        assert_equal true, page_config['personalTask']['checklist']
      end
      with_settings plugin_redmine_friendly_checklists: { 'enabled' => '0' } do
        assert_equal false, page_config['personalTask']['checklist']
      end
    end
  end

  def test_config_offers_recurrence_modes_when_recurring_tasks_enabled
    skip 'redmine_friendly_recurring_tasks not installed' unless recurring_installed?

    with_settings plugin_redmine_friendly_recurring_tasks: { 'enabled' => '1' } do
      rec = page_config['recurrence']
      assert rec
      assert_equal 'none', rec['modes'].first['id']
      assert_includes rec['modes'].map { |m| m['id'] }, 'weekly'
      assert_includes rec['units'].map { |u| u['id'] }, 'weeks'
    end
  end

  def test_create_with_recurrence_stores_rule
    skip 'redmine_friendly_recurring_tasks not installed' unless recurring_installed?

    with_settings plugin_redmine_friendly_recurring_tasks: { 'enabled' => '1' } do
      post '/friendly/quick_issue', params: {
        project_id: 1, subject: 'Weekly sync', tracker_id: Project.find(1).trackers.first.id,
        friendly_recurrence: { mode: 'custom', every: '2', unit: 'weeks' }
      }
      assert_response :success
      issue = Issue.find(JSON.parse(@response.body)['id'])
      rule = FriendlyRecurrence.find_by(issue_id: issue.id)
      assert rule
      assert_equal 'custom', rule.mode
      assert_equal 2, rule.every
      assert_equal 'weeks', rule.unit
    end
  end

  def test_draft_carries_recurrence_to_full_form
    skip 'redmine_friendly_recurring_tasks not installed' unless recurring_installed?

    with_settings plugin_redmine_friendly_recurring_tasks: { 'enabled' => '1' } do
      post '/friendly/quick_issue/draft', params: {
        project_id: 1, subject: 'Monthly report', tracker_id: Project.find(1).trackers.first.id,
        friendly_recurrence: { mode: 'monthly' }
      }
      assert_response :success
      get JSON.parse(@response.body)['redirect_url']
      assert_response :success
      assert_select 'select#friendly_recurrence_mode option[selected][value=?]', 'monthly'
    end
  end

  private

  def recurring_installed?
    Redmine::Plugin.installed?(:redmine_friendly_recurring_tasks) && defined?(::FriendlyRecurrence)
  end

  def page_config
    config = nil
    with_settings plugin_redmine_friendly_support: POPUP_ON do
      get '/projects/ecookbook'
      assert_response :success
      match = @response.body.match(/window\.RedmineFriendlySupportConfig\s*=\s*(\{.*?\});/m)
      assert match, 'RedmineFriendlySupportConfig assignment not found'
      config = JSON.parse(match[1])
    end
    config
  end
end
