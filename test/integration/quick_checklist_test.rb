# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

# Checklist text in the quick-issue popup and the drawer's add box, against
# the in-house redmine_friendly_checklists backend. Skipped when that plugin
# is not installed; its enabled switch is forced on here.
class QuickChecklistTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows

  SUPPORT = { 'enabled' => '1', 'quick_issue_popup' => '1', 'drawer_panel' => '1' }.freeze

  def setup
    skip 'redmine_friendly_checklists not installed' unless defined?(::FriendlyChecklists)
  end

  def with_backend(enabled: '1', &block)
    with_settings(plugin_redmine_friendly_support: SUPPORT,
                  plugin_redmine_friendly_checklists: { 'enabled' => enabled }, &block)
  end

  def member(login, perms)
    role = Role.generate!(permissions: %i[view_issues add_issues] + perms)
    user = User.generate! do |u|
      u.login = login; u.password = 'qclpass12'; u.password_confirmation = 'qclpass12'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user(login, 'qclpass12')
    user
  end

  def editor(login = 'qcl_editor')
    member(login, %i[view_friendly_checklists edit_friendly_checklists])
  end

  def create_params(text)
    { project_id: 1, subject: 'With checklist', tracker_id: Project.find(1).trackers.first.id,
      friendly_checklist: { text: text } }
  end

  def bootstrap_flag
    get '/friendly/quick_issue/bootstrap', params: { project_id: 1 }
    assert_response :success
    JSON.parse(@response.body)['checklist_editable']
  end

  def test_bootstrap_flag_true_for_editor
    with_backend do
      editor
      assert_equal true, bootstrap_flag
    end
  end

  def test_bootstrap_flag_false_without_edit_permission
    with_backend do
      member('qcl_viewer', [:view_friendly_checklists])
      assert_equal false, bootstrap_flag
    end
  end

  def test_bootstrap_flag_false_when_checklists_disabled
    with_backend(enabled: '0') do
      editor
      assert_equal false, bootstrap_flag
    end
  end

  def test_create_builds_items_and_sections
    with_backend do
      editor
      post '/friendly/quick_issue', params: create_params("# Prep\nfirst\n- second\n\n")
      assert_response :success
      issue = Issue.find(JSON.parse(@response.body)['id'])
      rows = issue.friendly_checklist_items.order(:position).map { |i| [i.subject, i.is_section] }
      assert_equal [['Prep', true], ['first', false], ['second', false]], rows
    end
  end

  def test_create_ignores_text_without_edit_permission
    with_backend do
      member('qcl_noedit', [:view_friendly_checklists])
      post '/friendly/quick_issue', params: create_params("one\ntwo")
      assert_response :success
      assert_equal 0, Issue.find(JSON.parse(@response.body)['id']).friendly_checklist_items.count
    end
  end

  def test_create_rejects_oversized_text
    with_backend do
      editor
      assert_no_difference 'Issue.count' do
        post '/friendly/quick_issue', params: create_params('x' * (RedmineFriendlySupport::ChecklistSource::MAX_TEXT + 1))
      end
      assert_response 422
      assert JSON.parse(@response.body)['field_errors'].key?('friendly_checklist')
    end
  end

  def test_draft_prefills_checklist_editor
    with_backend do
      editor
      post '/friendly/quick_issue/draft', params: { project_id: 1, subject: 'Draft', checklist_text: "alpha\nbeta" }
      assert_response :success
      get JSON.parse(@response.body)['redirect_url']
      assert_response :success
      assert_select 'textarea[name=?]', 'friendly_checklist[text]', text: /alpha\s+beta/
    end
  end

  def test_draft_rejects_oversized_text
    with_backend do
      editor
      post '/friendly/quick_issue/draft',
           params: { project_id: 1, subject: 'Draft', checklist_text: 'x' * (RedmineFriendlySupport::ChecklistSource::MAX_TEXT + 1) }
      assert_response 422
    end
  end

  def test_drawer_shows_add_box_on_empty_checklist_for_editor
    with_backend do
      editor
      get '/friendly/issue_drawer/1'
      assert_response :success
      assert_select '.rf-drawer-checklist[data-add-url=?] textarea.rf-check-add', '/friendly/issue_drawer/1/checklist'
      assert_select '.rf-check-item', 0
    end
  end

  def test_drawer_hides_empty_checklist_without_edit_permission
    with_backend do
      member('qcl_dview', [:view_friendly_checklists])
      get '/friendly/issue_drawer/1'
      assert_response :success
      assert_select '.rf-drawer-checklist', 0
    end
  end

  def test_drawer_add_appends_items_with_history
    with_backend do
      editor
      FriendlyChecklistItem.create!(issue_id: 1, subject: 'existing', position: 1)
      assert_difference -> { Journal.where(journalized_id: 1, journalized_type: 'Issue').count }, 1 do
        post '/friendly/issue_drawer/1/checklist', params: { text: "new one\nnew two" }
      end
      assert_response :success
      assert_equal ['existing', 'new one', 'new two'],
                   FriendlyChecklistItem.where(issue_id: 1).order(:position).pluck(:subject)
      assert_select '.rf-check-item', 3
      assert_select 'textarea.rf-check-add', 1
    end
  end

  def test_drawer_toggle_response_keeps_add_box
    with_backend do
      member('qcl_both', %i[view_friendly_checklists edit_friendly_checklists done_friendly_checklists])
      item = FriendlyChecklistItem.create!(issue_id: 1, subject: 'tick me', position: 1)
      post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle"
      assert_response :success
      assert_select 'textarea.rf-check-add', 1
    end
  end

  def test_drawer_add_forbidden_without_edit_permission
    with_backend do
      member('qcl_dno', [:view_friendly_checklists])
      post '/friendly/issue_drawer/1/checklist', params: { text: 'nope' }
      assert_response :forbidden
      assert_equal 0, FriendlyChecklistItem.where(issue_id: 1).count
    end
  end

  def test_drawer_add_rejects_blank_and_oversized
    with_backend do
      editor
      post '/friendly/issue_drawer/1/checklist', params: { text: "  \n " }
      assert_response 422
      post '/friendly/issue_drawer/1/checklist', params: { text: 'x' * (RedmineFriendlySupport::ChecklistSource::MAX_TEXT + 1) }
      assert_response 422
      post '/friendly/issue_drawer/1/checklist', params: { text: 'x' * 600 }
      assert_response 422
      assert_equal 0, FriendlyChecklistItem.where(issue_id: 1).count
    end
  end

  def test_drawer_add_on_invisible_issue_is_404
    with_backend do
      editor
      post '/friendly/issue_drawer/4/checklist', params: { text: 'nope' }
      assert_response :not_found
    end
  end

  def test_drawer_add_requires_csrf_token
    with_backend do
      editor
      ActionController::Base.allow_forgery_protection = true
      begin
        post '/friendly/issue_drawer/1/checklist', params: { text: 'nope' },
                                                     headers: { 'X-CSRF-Token' => 'invalid-token' }
        assert_includes [403, 422], response.status
      rescue ActionController::InvalidAuthenticityToken
        nil
      end
      assert_equal 0, FriendlyChecklistItem.where(issue_id: 1).count
    ensure
      ActionController::Base.allow_forgery_protection = false
    end
  end

  def test_drawer_checklist_asset_injected
    with_backend do
      editor
      get '/issues'
      assert_response :success
      assert_select 'script[src*=?]', 'friendly_drawer_checklist'
      assert_select 'link[href*=?]', 'friendly_drawer_checklist'
    end
  end
end
