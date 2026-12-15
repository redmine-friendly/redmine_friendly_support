# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class IssueDrawerShowTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues

  def test_requires_login
    get '/friendly/issue_drawer/1'
    assert_response :redirect
  end

  def test_forbidden_when_flag_off
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'drawer_panel' => false } do
      get '/friendly/issue_drawer/1'
      assert_response :forbidden
    end
  end

  def test_404_for_invisible_or_missing_issue
    log_user('jsmith', 'jsmith')
    get '/friendly/issue_drawer/999999'
    assert_response :not_found
  end

  def test_renders_panel_with_subject_for_visible_issue
    log_user('jsmith', 'jsmith')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select '.rf-drawer-inner'
    assert_select '.rf-drawer-title', text: Issue.find(1).subject
  end

  def test_panel_has_status_assignee_due_and_description
    issue = Issue.find(1)
    issue.update_columns(assigned_to_id: 2, due_date: Date.new(2020, 1, 1), description: 'Hello world body')
    log_user('jsmith', 'jsmith')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select '.rf-drawer-badge', text: issue.reload.status.name
    assert_select '.rf-avatar[data-name=?]', User.find(2).name
    assert_select '.rf-chip.rf-chip--overdue' # 2020 due date is overdue and issue is open
    assert_select '.rf-drawer-desc', text: /Hello world body/
  end

  def test_private_notes_hidden_from_unauthorized_viewer
    issue = Issue.find(1)
    Journal.create!(journalized: issue, user: User.find(1), notes: 'SECRET private note', private_notes: true)
    # jsmith (user 2) has :view_private_notes via the default fixtures role, so
    # use a role-scoped user without that permission to prove the filtering.
    role = Role.generate!(permissions: [:view_issues])
    user = User.generate! do |u|
      u.login = 'no_private_notes'; u.password = 'nopriv123'; u.password_confirmation = 'nopriv123'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('no_private_notes', 'nopriv123')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select '.rf-drawer-journals', text: /SECRET private note/, count: 0
  end

  def test_composer_hidden_when_user_cannot_add_notes
    # A user who can view but not add notes must not see the composer form.
    role = Role.generate!(permissions: [:view_issues])
    user = User.generate! do |u|
      u.login = 'viewer_only'; u.password = 'viewpass1'; u.password_confirmation = 'viewpass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('viewer_only', 'viewpass1')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select 'form.rf-drawer-composer', count: 0
  end

  def test_composer_shown_when_user_can_add_notes
    log_user('jsmith', 'jsmith')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select 'form.rf-drawer-composer textarea[name=?]', 'issue[notes]'
    assert_select 'form.rf-drawer-composer input[name=?]', 'authenticity_token'
  end

  # The head and the composer must be siblings of (not inside) the scroll region
  # so the theme can pin them while only the middle scrolls -- otherwise a long
  # issue pushes the comment box off-screen.
  def test_head_and_composer_sit_outside_the_scroll_region
    log_user('jsmith', 'jsmith')
    get '/friendly/issue_drawer/1'
    assert_response :success
    assert_select '.rf-drawer-inner > .rf-drawer-head'
    assert_select '.rf-drawer-inner > .rf-drawer-scroll'
    assert_select '.rf-drawer-inner > form.rf-drawer-composer'
    assert_select '.rf-drawer-scroll form.rf-drawer-composer', count: 0
    assert_select '.rf-drawer-scroll .rf-drawer-journals'
  end

  def test_drawer_marks_editable_fields_when_inline_edit_on
    log_user('jsmith', 'jsmith')
    with_settings(text_formatting: 'CKEditor',
                  plugin_redmine_friendly_support: { 'enabled' => true, 'drawer_panel' => true, 'inline_edit' => true }) do
      get '/friendly/issue_drawer/1'
    end
    assert_response :success
    assert_select '.rf-drawer-inner[data-lock-version]'
    %w[status_id subject assigned_to_id due_date description].each do |f|
      assert_select "[data-rf-slot=#{f}]"
    end
    assert_select '[data-rf-field=subject][tabindex="0"][role=button]'
  end

  def test_drawer_has_no_edit_markers_when_inline_edit_off
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: { 'enabled' => true, 'drawer_panel' => true, 'inline_edit' => false }) do
      get '/friendly/issue_drawer/1'
    end
    assert_select '[data-rf-field]', 0
    assert_select '[data-rf-slot=subject]'
  end

  def test_full_form_description_shows_full_form_link
    Issue.find(1).update_columns(description: '<table><tr><td>x</td></tr></table>')
    log_user('jsmith', 'jsmith')
    with_settings(text_formatting: 'CKEditor',
                  plugin_redmine_friendly_support: { 'enabled' => true, 'drawer_panel' => true, 'inline_edit' => true }) do
      get '/friendly/issue_drawer/1'
    end
    assert_select '[data-rf-slot=description] a.rf-drawer-desc-full[href=?]', '/issues/1/edit'
    assert_select '[data-rf-field=description]', 0
  end
end
