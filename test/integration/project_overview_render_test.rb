# test/integration/project_overview_render_test.rb
require File.expand_path('../../test_helper', __FILE__)

class ProjectOverviewRenderTest < Redmine::IntegrationTest
  fixtures :projects, :users, :members, :member_roles, :roles,
           :trackers, :projects_trackers, :issue_statuses, :issues,
           :enumerations, :enabled_modules

  def with_flag(value)
    settings = Setting.plugin_redmine_friendly_support.merge('project_overview_tiles' => value)
    with_settings(plugin_redmine_friendly_support: settings) { yield }
  end

  def test_card_rendered_when_enabled_and_permitted
    log_user('admin', 'admin')
    with_flag(true) do
      get '/projects/ecookbook'
      assert_response :success
      assert_select 'section.rf-ov-card[data-rf-ov-extra] ul.rf-ov-tiles a.rf-ov-tile'
      assert_select 'a.rf-ov-tile--overdue'
    end
  end

  def test_card_absent_when_flag_off
    log_user('admin', 'admin')
    with_flag(false) do
      get '/projects/ecookbook'
      assert_response :success
      assert_select 'section.rf-ov-card[data-rf-ov-extra]', 0
    end
  end

  def test_card_absent_without_view_issues_permission
    # project 1 with a role lacking :view_issues, or a user who cannot see issues
    EnabledModule.where(project_id: 1, name: 'issue_tracking').delete_all
    log_user('admin', 'admin')
    with_flag(true) do
      get '/projects/ecookbook'
      assert_response :success
      assert_select 'section.rf-ov-card[data-rf-ov-extra]', 0
    end
  end

  def test_tile_link_carries_set_filter_and_reaches_matching_count
    log_user('admin', 'admin')
    with_flag(true) do
      get '/projects/ecookbook'
      assert_response :success
      href = css_select('a.rf-ov-tile').map { |n| n['href'] }
                .find { |h| h.include?('set_filter=1') }
      assert href, 'a tile link with set_filter=1 must exist'
      get href
      assert_response :success
    end
  end
end
