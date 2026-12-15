# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

# A probe listener that records the pre-save hook without changing issue data.
class QuickIssueLifecycleProbe < Redmine::Hook::Listener
  cattr_accessor :fired
  def controller_issues_new_before_save(_context = {})
    QuickIssueLifecycleProbe.fired = true
  end
end

class LifecycleHookTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :workflows

  def setup
    QuickIssueLifecycleProbe.fired = false
    role = Role.generate!(permissions: [:view_issues, :add_issues])
    @user = User.generate! do |u|
      u.login = 'life1'; u.password = 'lifepass1'; u.password_confirmation = 'lifepass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: @user, project: Project.find(1), roles: [role])
    log_user('life1', 'lifepass1')
  end

  def test_pre_save_hook_fires_and_applies
    # NOTE (test adaptation): Issue.allowed_target_trackers(project) defaults
    # to User.current, which in-process is still AnonymousUser here --
    # log_user only authenticates the test session via real HTTP requests, it
    # does not set User.current in this process (see create_test.rb). Use the
    # project's own trackers instead of relying on User.current.
    tracker = Project.find(1).trackers.first
    post '/friendly/quick_issue', params: { project_id: 1, subject: 'Hooked', tracker_id: tracker.id }
    assert_response :success
    assert QuickIssueLifecycleProbe.fired, 'controller_issues_new_before_save must fire'
  end
end
