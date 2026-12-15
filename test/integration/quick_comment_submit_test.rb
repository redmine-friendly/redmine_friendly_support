# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class QuickCommentSubmitTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :user_preferences, :journals, :journal_details

  XHR = { 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    @project = Issue.find(1).project
  end

  def login_member(permissions)
    user = User.generate!
    user.update!(password: 'secret123', password_confirmation: 'secret123', must_change_passwd: false)
    role = Role.generate!(permissions: permissions)
    Member.create!(project: @project, principal: user, roles: [role])
    log_user(user.login, 'secret123')
    user
  end

  def test_patch_with_xhr_creates_journal
    login_member([:view_issues, :add_issue_notes])
    assert_difference 'Journal.count', 1 do
      patch '/issues/1', params: { issue: { notes: 'qc' } }, headers: XHR
    end
    assert_redirected_to '/issues/1'
  end

  def test_private_note
    login_member([:view_issues, :add_issue_notes, :set_notes_private])
    patch '/issues/1', params: { issue: { notes: 'qc', private_notes: '1' } }, headers: XHR
    assert_equal true, Journal.order(:id).last.private_notes
  end

  def test_private_flag_ignored_without_permission
    login_member([:view_issues, :add_issue_notes])
    assert_difference 'Journal.count', 1 do
      patch '/issues/1', params: { issue: { notes: 'qc', private_notes: '1' } }, headers: XHR
    end
    assert_equal false, Journal.order(:id).last.private_notes
  end

  def test_without_permission_no_journal
    login_member([:view_issues])
    assert_no_difference 'Journal.count' do
      patch '/issues/1', params: { issue: { notes: 'qc' } }, headers: XHR
    end
    assert_response 403
  end

  def test_redirect_lands_on_issue_with_new_journal
    login_member([:view_issues, :add_issue_notes])
    patch '/issues/1', params: { issue: { notes: 'qc' } }, headers: XHR
    id = Journal.order(:id).last.id
    follow_redirect!
    assert_response :success
    assert_select 'div#history div#change-' + id.to_s
  end

  def test_invalid_issue_renders_error_without_journal
    login_member([:view_issues, :add_issue_notes])
    Issue.find(1).update_column(:subject, '')
    assert_no_difference 'Journal.count' do
      patch '/issues/1', params: { issue: { notes: 'qc' } }, headers: XHR
    end
    assert_response :success
    assert_select 'div#errorExplanation'
  end

  def test_missing_csrf_token_rejected
    user = login_member([:view_issues, :add_issue_notes])
    saved = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    assert_no_difference 'Journal.count' do
      patch '/issues/1', params: { issue: { notes: 'qc' } }, headers: XHR
    end
    assert_response 422
  ensure
    ActionController::Base.allow_forgery_protection = saved
    user
  end
end
