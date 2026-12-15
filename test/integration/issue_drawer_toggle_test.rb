# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class IssueDrawerToggleTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues

  def test_toggle_requires_login
    post '/friendly/issue_drawer/1/checklist/1/toggle'
    assert_response :redirect
  end

  def test_toggle_forbidden_without_edit_permission
    # viewer_only can view but not edit -> can_toggle? false -> 403
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    item = ::Checklist.create!(issue_id: 1, subject: 'x', is_done: false, position: 1, is_section: false)
    role = Role.generate!(permissions: [:view_issues])
    user = User.generate! do |u|
      u.login = 'toggle_viewer'; u.password = 'togglepass1'; u.password_confirmation = 'togglepass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('toggle_viewer', 'togglepass1')
    post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle", headers: { 'X-CSRF-Token' => 'x' }
    assert_response :forbidden
  end

  # Present-path: the test instance has the RedmineUP Checklist model installed,
  # so these exercise the real toggle rather than skipping. jsmith (user 2)
  # is a Manager on project 1 -> has :edit_issues -> togglable? true.
  def test_editor_toggles_an_item
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    item = ::Checklist.create!(issue_id: 1, subject: 'x', is_done: false, position: 1, is_section: false)
    log_user('jsmith', 'jsmith')

    post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle"

    assert_response :success
    assert_select '.rf-drawer-checklist'
    assert_equal true, item.reload.is_done
  end

  # IDOR guard: find_item is scoped to the :id in the route, so an item that
  # belongs to a DIFFERENT issue must never be toggleable through this issue's
  # URL, even by an otherwise-authorized editor.
  def test_toggle_item_from_another_issue_returns_404
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    other_item = ::Checklist.create!(issue_id: 2, subject: 'other issue item', is_done: false, position: 1, is_section: false)
    log_user('jsmith', 'jsmith')

    post "/friendly/issue_drawer/1/checklist/#{other_item.id}/toggle"

    assert_response :not_found
    assert_equal false, other_item.reload.is_done
  end
end
