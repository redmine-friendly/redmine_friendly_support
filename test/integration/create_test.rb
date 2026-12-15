# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class CreateTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issue_categories, :versions, :workflows

  def member_with(perms, login)
    role = Role.generate!(permissions: [:view_issues] + perms)
    user = User.generate! do |u|
      u.login = login; u.password = 'createp1'; u.password_confirmation = 'createp1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    user
  end

  def valid_params(overrides = {})
    # NOTE (test adaptation): Issue.allowed_target_trackers(project) defaults
    # to User.current, which in-process is still AnonymousUser here -- log_user
    # only authenticates the test session via real HTTP requests, it does not
    # set User.current in this process (see also bootstrap_test.rb). Using the
    # permission-filtered scope here would make valid_params depend on which
    # user is "current" in-process rather than on the project's own trackers,
    # so build the base tracker id straight from the project instead; the
    # controller's own authorization is what each test actually exercises.
    tracker = Project.find(1).trackers.first
    { project_id: 1, subject: 'Quick one', tracker_id: tracker.id }.merge(overrides)
  end

  def test_add_issues_role_creates_issue
    member_with([:add_issues], 'cr_add')
    log_user('cr_add', 'createp1')
    assert_difference 'Issue.count', 1 do
      post '/friendly/quick_issue', params: valid_params
    end
    assert_response :success
    body = JSON.parse(@response.body)
    assert body['ok']
    assert body['issue_url'].present?
    assert_equal 'Quick one', Issue.order(:id).last.subject
  end

  def test_author_is_current_user
    user = member_with([:add_issues], 'cr_author')
    log_user('cr_author', 'createp1')
    post '/friendly/quick_issue', params: valid_params
    assert_equal user.id, Issue.order(:id).last.author_id
  end

  # v1.1: create backs both the popup and the inline add-task row -- either
  # feature flag alone must be enough to keep it live.
  def test_works_when_only_inline_row_feature_enabled
    member_with([:add_issues], 'cr_inline_only')
    log_user('cr_inline_only', 'createp1')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => true } do
      assert_difference 'Issue.count', 1 do
        post '/friendly/quick_issue', params: valid_params
      end
      assert_response :success
    end
  end

  def test_forbidden_when_both_quick_issue_features_disabled
    member_with([:add_issues], 'cr_none_enabled')
    log_user('cr_none_enabled', 'createp1')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => false } do
      assert_no_difference 'Issue.count' do
        post '/friendly/quick_issue', params: valid_params
      end
      assert_response :forbidden
    end
  end

  def test_view_only_role_forbidden
    member_with([], 'cr_view')
    log_user('cr_view', 'createp1')
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: valid_params
    end
    assert_response :forbidden
  end

  def test_missing_subject_returns_field_errors
    member_with([:add_issues], 'cr_blank')
    log_user('cr_blank', 'createp1')
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: valid_params(subject: '')
    end
    assert_response 422
    body = JSON.parse(@response.body)
    assert_equal false, body['ok']
    assert body['field_errors'].key?('subject')
  end

  def test_tracker_foreign_to_project_rejected
    member_with([:add_issues], 'cr_foreign')
    log_user('cr_foreign', 'createp1')
    foreign = Tracker.where.not(id: Project.find(1).trackers.pluck(:id)).first
    skip 'no foreign tracker in fixtures' unless foreign
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: valid_params(tracker_id: foreign.id)
    end
    assert_response 422
  end

  def test_tracker_foreign_to_project_rejected_reports_field_error
    member_with([:add_issues], 'cr_foreign2')
    log_user('cr_foreign2', 'createp1')
    foreign = Tracker.where.not(id: Project.find(1).trackers.pluck(:id)).first
    skip 'no foreign tracker in fixtures' unless foreign
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: valid_params(tracker_id: foreign.id)
    end
    assert_response 422
    body = JSON.parse(@response.body)
    assert_equal false, body['ok']
    assert body['field_errors'].key?('tracker_id')
  end

  # Regression for a nested-params authorization bypass: safe_issue_params
  # prefers params[:issue] when present, but the tracker/assignee guards used
  # to check only the FLAT params[:tracker_id] / params[:assigned_to_id]. A
  # request that sends the foreign id nested under issue[...] and omits the
  # flat key skipped both guards entirely, letting the foreign id flow
  # straight into safe_attributes=. This constructs a tracker that is not
  # enabled on project 1 at all (Tracker.generate! does not touch
  # projects_trackers), so it is guaranteed foreign regardless of fixtures.
  def test_nested_foreign_tracker_rejected
    member_with([:add_issues], 'cr_nested_tracker')
    log_user('cr_nested_tracker', 'createp1')
    foreign = Tracker.generate!
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: {
        project_id: 1,
        issue: { subject: 'Sneaky tracker', tracker_id: foreign.id }
      }
    end
    assert_response 422
    body = JSON.parse(@response.body)
    assert_equal false, body['ok']
    assert body['field_errors'].key?('tracker_id')
  end

  def test_nested_foreign_assignee_rejected
    member_with([:add_issues], 'cr_nested_assignee')
    log_user('cr_nested_assignee', 'createp1')
    tracker = Project.find(1).trackers.first
    # Not a member of project 1 AND not the author of this request -> not in
    # assignable_users_for(project) (which adds project.assignable_users PLUS
    # the current user as author -- see Bug 2 fix). A plain User.generate! is
    # still guaranteed foreign under that broader set.
    outsider = User.generate!
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: {
        project_id: 1,
        issue: { subject: 'Sneaky assignee', tracker_id: tracker.id, assigned_to_id: outsider.id }
      }
    end
    assert_response 422
    body = JSON.parse(@response.body)
    assert_equal false, body['ok']
    assert body['field_errors'].key?('assigned_to_id')
  end

  # Bug 2 regression: the full new-issue form lets the current user assign an
  # issue to themselves because Issue#assignable_users adds the author on top
  # of project.assignable_users. Before the fix, the popup's create guard
  # checked project.assignable_users directly, which does NOT include the
  # current user unless they hold an assignable role -- so a self-assign by a
  # member with a non-assignable role was wrongly rejected as "Invalid
  # assignee for this project".
  def test_self_assign_by_non_assignable_member_succeeds
    role = Role.generate!(permissions: [:view_issues, :add_issues], assignable: false)
    user = User.generate! do |u|
      u.login = 'cr_self'; u.password = 'createp1'; u.password_confirmation = 'createp1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('cr_self', 'createp1')

    assert_difference 'Issue.count', 1 do
      post '/friendly/quick_issue', params: valid_params(assigned_to_id: user.id)
    end
    assert_response :success
    body = JSON.parse(@response.body)
    assert body['ok']
    assert_equal user.id, Issue.order(:id).last.assigned_to_id
  end

  # FIX I2: an array or otherwise-garbage project_id must never 500 -- the
  # controller's find_visible_project resolves via Project.find(pid.to_s)
  # rescue nil, so an unresolvable id renders a clean 404 instead of raising.
  def test_array_project_id_returns_404_not_500
    member_with([:add_issues], 'cr_arr')
    log_user('cr_arr', 'createp1')
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: { project_id: ['1', '2'], subject: 'x' }
    end
    assert_response :not_found
  end

  def test_garbage_project_id_returns_404_not_500
    member_with([:add_issues], 'cr_garbage')
    log_user('cr_garbage', 'createp1')
    assert_no_difference 'Issue.count' do
      post '/friendly/quick_issue', params: { project_id: 'not-a-real-project', subject: 'x' }
    end
    assert_response :not_found
  end

  def test_csrf_token_required
    member_with([:add_issues], 'cr_csrf')
    log_user('cr_csrf', 'createp1')
    prev = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    begin
      raised = false
      assert_no_difference 'Issue.count' do
        begin
          post '/friendly/quick_issue',
               params: valid_params,
               headers: { 'X-CSRF-Token' => 'invalid-token' }
        rescue ActionController::InvalidAuthenticityToken
          raised = true
        end
      end
      assert(raised || @response.status != 200, 'forged request must not create an issue')
    ensure
      ActionController::Base.allow_forgery_protection = prev
    end
  end
end
