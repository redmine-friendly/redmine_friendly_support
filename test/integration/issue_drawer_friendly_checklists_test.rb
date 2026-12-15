# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

# Drawer against the in-house redmine_friendly_checklists backend. Skipped
# when that plugin is not installed; its enabled switch is forced on here.
class IssueDrawerFriendlyChecklistsTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues

  def setup
    skip 'redmine_friendly_checklists not installed' unless defined?(::FriendlyChecklists)
  end

  def with_backend(&block)
    with_settings(plugin_redmine_friendly_support: { 'enabled' => '1', 'drawer_panel' => '1' },
                  plugin_redmine_friendly_checklists: { 'enabled' => '1' }, &block)
  end

  def create_item(attrs = {})
    FriendlyChecklistItem.create!({ issue_id: 1, subject: 'item', is_done: false,
                                    is_section: false, position: 1 }.merge(attrs))
  end

  def member(login, perms)
    role = Role.generate!(permissions: perms)
    user = User.generate! do |u|
      u.login = login; u.password = 'fclpass12'; u.password_confirmation = 'fclpass12'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    user
  end

  def test_show_lists_sections_as_headers_without_checkbox_or_count
    with_backend do
      create_item(subject: 'Header', is_section: true, position: 1)
      create_item(subject: 'Real item', position: 2)
      member('fcl_viewer', %i[view_issues view_friendly_checklists])
      log_user('fcl_viewer', 'fclpass12')

      get '/friendly/issue_drawer/1'

      assert_response :success
      assert_select '.rf-drawer-checklist .rf-check-item', 2
      assert_select '.rf-check-item--section .rf-check-label', text: 'Header'
      assert_select '.rf-check-item--section input', 0
      assert_select '.rf-drawer-section-label', text: /0 \/ 1/
      assert_select '.rf-check-del', 0
      assert_select '.rf-drawer-checklist[data-item-url-template]', 0
    end
  end

  def test_editor_gets_edit_controls
    with_backend do
      create_item
      member('fcl_ed_ui', %i[view_issues view_friendly_checklists edit_friendly_checklists])
      log_user('fcl_ed_ui', 'fclpass12')

      get '/friendly/issue_drawer/1'

      assert_select 'div.rf-check-item[draggable=true] .rf-check-handle'
      assert_select '.rf-check-item .rf-check-del'
      assert_select '.rf-drawer-checklist[data-item-url-template=?][data-reorder-url=?]',
                    '/friendly/issue_drawer/1/checklist/__ITEM__', '/friendly/issue_drawer/1/checklist/reorder'
    end
  end

  def test_editor_renames_deletes_and_reorders
    with_backend do
      a = create_item(subject: 'A', position: 1)
      b = create_item(subject: 'B', position: 2)
      head = create_item(subject: 'H', is_section: true, position: 3)
      member('fcl_editor2', %i[view_issues view_friendly_checklists edit_friendly_checklists])
      log_user('fcl_editor2', 'fclpass12')

      patch "/friendly/issue_drawer/1/checklist/#{a.id}", params: { subject: '  Alpha ' }
      assert_response :success
      assert_equal 'Alpha', a.reload.subject
      assert_select '.rf-check-label', text: 'Alpha'

      patch "/friendly/issue_drawer/1/checklist/#{head.id}", params: { subject: 'Head' }
      assert_equal 'Head', head.reload.subject

      patch "/friendly/issue_drawer/1/checklist/#{a.id}", params: { subject: '  ' }
      assert_response 422

      post '/friendly/issue_drawer/1/checklist/reorder', params: { ids: [head.id, b.id, a.id] }
      assert_response :success
      assert_equal [head.id, b.id, a.id], FriendlyChecklistItem.where(issue_id: 1).order(:position).pluck(:id)

      post '/friendly/issue_drawer/1/checklist/reorder', params: { ids: [b.id, a.id] }
      assert_response 422

      delete "/friendly/issue_drawer/1/checklist/#{b.id}"
      assert_response :success
      assert_nil FriendlyChecklistItem.find_by(id: b.id)
      assert_select '.rf-check-label', text: 'B', count: 0
    end
  end

  def test_edit_needs_edit_permission
    with_backend do
      item = create_item(subject: 'Keep')
      member('fcl_done_only', %i[view_issues view_friendly_checklists done_friendly_checklists])
      log_user('fcl_done_only', 'fclpass12')

      patch "/friendly/issue_drawer/1/checklist/#{item.id}", params: { subject: 'X' }
      assert_response :forbidden
      delete "/friendly/issue_drawer/1/checklist/#{item.id}"
      assert_response :forbidden
      post '/friendly/issue_drawer/1/checklist/reorder', params: { ids: [item.id] }
      assert_response :forbidden
      assert_equal 'Keep', item.reload.subject
    end
  end

  def test_edit_item_from_another_issue_is_404
    with_backend do
      foreign = create_item(issue_id: 2, subject: 'Foreign')
      member('fcl_editor3', %i[view_issues view_friendly_checklists edit_friendly_checklists])
      log_user('fcl_editor3', 'fclpass12')

      patch "/friendly/issue_drawer/1/checklist/#{foreign.id}", params: { subject: 'X' }
      assert_response :not_found
      delete "/friendly/issue_drawer/1/checklist/#{foreign.id}"
      assert_response :not_found
      assert_equal 'Foreign', foreign.reload.subject
    end
  end

  def test_show_hides_checklist_without_view_permission
    with_backend do
      create_item(subject: 'Secret')
      member('fcl_noview', [:view_issues])
      log_user('fcl_noview', 'fclpass12')

      get '/friendly/issue_drawer/1'

      assert_response :success
      assert_select '.rf-drawer-checklist', 0
    end
  end

  def test_done_permission_toggles_and_records_history
    with_backend do
      item = create_item
      member('fcl_done', %i[view_issues view_friendly_checklists done_friendly_checklists])
      log_user('fcl_done', 'fclpass12')

      assert_difference -> { Journal.where(journalized_id: 1, journalized_type: 'Issue').count }, 1 do
        post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle"
      end

      assert_response :success
      assert_equal true, item.reload.is_done
    end
  end

  def test_assignee_toggles_own_item_without_done_permission
    with_backend do
      user = member('fcl_assignee', %i[view_issues view_friendly_checklists])
      mine = create_item(subject: 'Mine', assigned_to_id: user.id, position: 1)
      other = create_item(subject: 'Other', position: 2)
      log_user('fcl_assignee', 'fclpass12')

      get '/friendly/issue_drawer/1'
      assert_select ".rf-check-item[data-item-id='#{mine.id}'] input:not([disabled])"
      assert_select ".rf-check-item[data-item-id='#{other.id}'] input[disabled]"

      post "/friendly/issue_drawer/1/checklist/#{mine.id}/toggle"
      assert_response :success
      post "/friendly/issue_drawer/1/checklist/#{other.id}/toggle"
      assert_response :forbidden
      assert_equal [true, false], [mine.reload.is_done, other.reload.is_done]
    end
  end

  def test_item_from_another_issue_returns_404
    with_backend do
      item = create_item(issue_id: 2)
      log_user('jsmith', 'jsmith')

      post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle"

      assert_response :not_found
      assert_equal false, item.reload.is_done
    end
  end

  def test_section_cannot_be_toggled
    with_backend do
      section = create_item(is_section: true)
      log_user('jsmith', 'jsmith')

      post "/friendly/issue_drawer/1/checklist/#{section.id}/toggle"

      assert_response :not_found
    end
  end
end
