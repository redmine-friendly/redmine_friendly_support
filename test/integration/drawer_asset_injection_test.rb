# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DrawerAssetInjectionTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues

  def test_drawer_config_present_even_when_only_drawer_enabled
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => false, 'drawer_panel' => true } do
      get '/issues/1'
      assert_response :success
      assert_match(/RedmineFriendlySupportConfig/, @response.body)
      assert_match(/"drawer":/, @response.body)
      assert_match(/__ID__/, @response.body)
      assert_no_match(/friendly_support\.js/, @response.body)
      assert_no_match(/friendly_support\.css/, @response.body)
    end
  end

  def test_drawer_config_absent_when_everything_off
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => false, 'drawer_panel' => false, 'live_search' => false } do
      get '/issues/1'
      assert_response :success
      assert_no_match(/RedmineFriendlySupportConfig/, @response.body)
    end
  end
end
