# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class BootstrapTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :workflows

  def member_with(perms, login)
    role = Role.generate!(permissions: [:view_issues] + perms)
    user = User.generate! do |u|
      u.login = login; u.password = 'bootpass1'; u.password_confirmation = 'bootpass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    user
  end

  def test_requires_login
    get '/friendly/quick_issue/bootstrap'
    assert_response :redirect # to login
  end

  # v1.1: bootstrap now backs both the popup and the inline add-task row --
  # either feature flag alone must be enough to keep the endpoint live, and
  # both off (master switch still on) must still 403.
  def test_works_when_only_inline_row_feature_enabled
    member_with([:add_issues], 'boot_inline_only')
    log_user('boot_inline_only', 'bootpass1')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => true } do
      get '/friendly/quick_issue/bootstrap'
      assert_response :success
    end
  end

  def test_forbidden_when_both_quick_issue_features_disabled
    member_with([:add_issues], 'boot_none_enabled')
    log_user('boot_none_enabled', 'bootpass1')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => false } do
      get '/friendly/quick_issue/bootstrap'
      assert_response :forbidden
    end
  end

  def test_returns_projects_where_user_can_add_issues
    member_with([:add_issues], 'boot_add')
    log_user('boot_add', 'bootpass1')
    get '/friendly/quick_issue/bootstrap'
    assert_response :success
    body = JSON.parse(@response.body)
    assert_includes body['projects'].map { |p| p['id'] }, 1
  end

  def test_project_scoped_trackers_and_defaults
    member_with([:add_issues], 'boot_proj')
    log_user('boot_proj', 'bootpass1')
    get '/friendly/quick_issue/bootstrap', params: { project_id: 1 }
    assert_response :success
    body = JSON.parse(@response.body)
    # Note: User.current is backed by ActiveSupport::CurrentAttributes, which
    # Rails resets after each request dispatch. By this point in the test
    # (after `get` returned), User.current is back to AnonymousUser, not
    # boot_proj. Pass the acting user explicitly so this matches what the
    # controller actually computed while handling the request.
    acting_user = User.find_by_login('boot_proj')
    expected = Issue.allowed_target_trackers(Project.find(1), acting_user).map(&:id).sort
    assert_equal expected, body['trackers'].map { |t| t['id'] }.sort
    assert body['defaults']['tracker_id'].present?
    assert_equal 1, body['selected_project_id']
  end

  # FIX C1 (regression): the popup's contextProjectId() reads the textual
  # project IDENTIFIER off body.project-<slug> (e.g. "ecookbook") and sends
  # it as project_id on the FIRST bootstrap call. Project.visible.find(...)
  # is find-by-PRIMARY-KEY only, so on PostgreSQL a non-numeric identifier
  # raised ActiveRecord::StatementInvalid -> 500. bootstrap must resolve
  # either an id or an identifier, scoped to visibility + :add_issues, and
  # hand back the resolved NUMERIC id as selected_project_id so the JS can
  # pre-select the dropdown and realign subsequent requests onto numeric ids.
  def test_bootstrap_accepts_project_identifier_string
    member_with([:add_issues], 'boot_ident')
    log_user('boot_ident', 'bootpass1')
    project = Project.find(1)
    get '/friendly/quick_issue/bootstrap', params: { project_id: project.identifier }
    assert_response :success
    body = JSON.parse(@response.body)
    acting_user = User.find_by_login('boot_ident')
    expected = Issue.allowed_target_trackers(project, acting_user).map(&:id).sort
    assert_equal expected, body['trackers'].map { |t| t['id'] }.sort
    assert_equal project.id, body['selected_project_id']
  end

  # FIX I2 / C1 helper: an array project_id (e.g. project_id[]=1&project_id[]=2,
  # which Rails parses into an Array) must never reach find(...) unguarded --
  # .to_s on an Array plus rescue keeps this a clean 200 with no project
  # resolved, never a 500.
  def test_bootstrap_with_array_project_id_does_not_500
    member_with([:add_issues], 'boot_array')
    log_user('boot_array', 'bootpass1')
    get '/friendly/quick_issue/bootstrap', params: { project_id: ['1', '2'] }
    assert_response :success
    body = JSON.parse(@response.body)
    assert_nil body['selected_project_id']
    assert_equal [], body['trackers']
  end

  def test_bootstrap_without_project_returns_null_selected_project_id
    member_with([:add_issues], 'boot_none')
    log_user('boot_none', 'bootpass1')
    get '/friendly/quick_issue/bootstrap'
    assert_response :success
    body = JSON.parse(@response.body)
    assert_nil body['selected_project_id']
  end

  # T2: addable_projects (FriendlyQuickIssuesController#addable_projects)
  # scopes on BOTH Project.visible AND :add_issues. A user who can only VIEW
  # a project (view_issues, no add_issues) must never see that project in
  # the popup's project picker.
  def test_excludes_project_user_can_view_but_not_add_issues_to
    member_with([], 'boot_view_only')
    log_user('boot_view_only', 'bootpass1')
    get '/friendly/quick_issue/bootstrap'
    assert_response :success
    body = JSON.parse(@response.body)
    refute_includes body['projects'].map { |p| p['id'] }, 1
  end

  # Bug 2 regression: the full new-issue form shows the current user in the
  # assignee list even when they are only an add_issues member with a
  # non-assignable role, because Issue#assignable_users adds the author on
  # top of project.assignable_users (see the controller's assignable_users_for).
  # A member built WITHOUT an assignable role (unlike member_with, which
  # grants :add_issues on a role that is also assignable: true by default in
  # Role.generate!) still needs to see themselves in the popup's list.
  def test_bootstrap_assignable_users_includes_current_user_as_author
    role = Role.generate!(permissions: [:view_issues, :add_issues], assignable: false)
    user = User.generate! do |u|
      u.login = 'boot_self'; u.password = 'bootpass1'; u.password_confirmation = 'bootpass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('boot_self', 'bootpass1')

    get '/friendly/quick_issue/bootstrap', params: { project_id: 1 }
    assert_response :success
    body = JSON.parse(@response.body)
    assert_includes body['assignable_users'].map { |u| u['id'] }, user.id
  end
end
