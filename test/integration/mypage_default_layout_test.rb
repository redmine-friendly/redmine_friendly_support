# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MypageDefaultLayoutTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles,
           :roles, :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'mypage_stats' => true, 'mypage_due_lists' => true, 'mypage_default_layout' => true }.freeze

  def setup
    @user = User.find(2)
  end

  def clear_layout!
    others = @user.pref.others.except(:my_page_layout, 'my_page_layout', :my_page_settings, 'my_page_settings')
    @user.pref.others = others
    @user.pref.save!
  end

  def test_user_without_stored_layout_gets_friendly_default
    clear_layout!
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      assert_select '#list-top #block-friendly_stats', 1
      assert_select '#list-left #block-friendly_overdue', 1
      assert_select '#list-left #block-friendly_this_week', 1
      assert_select '#list-left #block-friendly_next_week', 1
      assert_select '#list-right #block-activity', 1
    end
  end

  def test_stored_layout_is_untouched
    @user.pref.my_page_layout = { 'left' => ['issuesassignedtome'] }
    @user.pref.save!
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_select '#block-issuesassignedtome', 1
      assert_select '#block-friendly_overdue', 0
    end
  end

  def test_stored_empty_layout_stays_empty
    @user.pref.my_page_layout = {}
    @user.pref.save!
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_select 'div.mypage-box', 0
    end
  end
end
