# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class SettingsRenderTest < Redmine::IntegrationTest
  fixtures :users, :email_addresses

  def test_settings_page_shows_master_and_feature_toggles
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[name=?]', 'settings[enabled]'
    assert_select 'input[name=?]', 'settings[quick_issue_popup]'
    assert_select 'input[name=?]', 'settings[quick_issue_inline_row]'
    assert_select 'select[name=?]', 'settings[after_create]'
    assert_select 'input[type=checkbox][name=?]', 'settings[default_due_date]'
    assert_select 'input[type=number][name=?][min="1"][max="3650"]', 'settings[default_due_date_days]'
    assert_select 'input[type=checkbox][name=?]', 'settings[mypage_due_lists]'
    assert_select 'input[type=number][name=?][min="1"][max="50"]', 'settings[mypage_list_count]'
    assert_select 'input[type=checkbox][name=?]', 'settings[mypage_default_layout]'
    assert_select 'input[type=checkbox][name=?]', 'settings[issue_layout]'
    assert_select 'select[name=?] option[value=desc]', 'settings[default_comments_sorting]'
    assert_select 'select[name=?] option[value=last_tab_visited]', 'settings[default_history_tab]'
    # Every toggle carries inline help (no undocumented switches).
    assert_select 'em.info', { minimum: 4 }
  end

  def test_settings_panel_has_drawer_panel_checkbox
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[type=checkbox][name=?]', 'settings[drawer_panel]'
  end

  def test_live_search_checkbox_checked_when_key_missing
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: { 'enabled' => '1' } do
      get '/settings/plugin/redmine_friendly_support'
    end
    assert_response :success
    assert_select 'input[type=checkbox][name=?][checked]', 'settings[live_search]'
  end

  def test_live_search_checkbox_unchecked_when_saved_off
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: { 'enabled' => '1', 'live_search' => '0' } do
      get '/settings/plugin/redmine_friendly_support'
    end
    assert_response :success
    assert_select 'input[type=checkbox][name=?]:not([checked])', 'settings[live_search]'
  end

  def test_settings_panel_has_mypage_stats_checkbox
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[type=checkbox][name=?]', 'settings[mypage_stats]'
  end

  def test_settings_panel_has_calendar_drag_checkbox
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[type=checkbox][name=?]', 'settings[calendar_drag]'
  end

  def test_settings_panel_has_inline_edit_checkbox
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[type=checkbox][name=?]', 'settings[inline_edit]'
  end

  def test_settings_panel_has_calendar_start_chips_select
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'select[name=?]', 'settings[calendar_start_chips]' do
      assert_select 'option[value=?]', 'show'
      assert_select 'option[value=?]', 'toggle_show'
      assert_select 'option[value=?]', 'toggle_hide'
    end
  end

  def test_settings_panel_has_member_mode_select_defaulting_to_toggle_all
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      get '/settings/plugin/redmine_friendly_support'
    end
    assert_response :success
    assert_select 'select[name=?]', 'settings[project_overview_member_mode]' do
      assert_select 'option[value=?]', 'off'
      assert_select 'option[value=?][selected=selected]', 'toggle_all'
      assert_select 'option[value=?]', 'toggle_groups'
    end
  end

  def test_home_page_select_defaults_to_my_page_when_key_missing
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: { 'enabled' => '1' } do
      get '/settings/plugin/redmine_friendly_support'
    end
    assert_response :success
    assert_select 'select[name=?]', 'settings[home_page]' do
      assert_select 'option[value=?][selected=selected]', 'my_page'
      assert_select 'option[value=?]', 'projects'
      assert_select 'option[value=?]', 'issues'
      assert_select 'option[value=?]', 'core'
    end
  end

  def test_settings_shows_quick_comment_toggle
    log_user('admin', 'admin')
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'input[type=checkbox][name=?]', 'settings[quick_comment]'
  end

  def test_settings_warns_when_legacy_quick_comment_active
    log_user('admin', 'admin')
    RedmineFriendlySupport::QuickComment.stubs(:legacy_active?).returns(true)
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'p.warning', text: /redmine_quick_comment/
  end

  def test_settings_has_no_legacy_warning_when_legacy_inactive
    log_user('admin', 'admin')
    RedmineFriendlySupport::QuickComment.stubs(:legacy_active?).returns(false)
    get '/settings/plugin/redmine_friendly_support'
    assert_response :success
    assert_select 'p.warning', text: /redmine_quick_comment/, count: 0
  end
end
