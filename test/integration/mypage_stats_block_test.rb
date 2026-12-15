# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MypageStatsBlockTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles,
           :roles, :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers

  def setup
    @user = User.find(2)
    @user.pref.my_page_layout = { 'top' => ['friendly_stats'] }
    @user.pref.save!
  end

  def test_block_is_discovered
    assert Redmine::MyPage.blocks.key?('friendly_stats'),
           'friendly_stats partial should be auto-discovered as a My Page block'
  end

  def test_block_renders_four_tiles_when_enabled
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_stats' => true } do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      assert_select 'div.rf-mypage-stats', 1
      assert_select 'div.rf-mypage-stats a.rf-stat-tile', 4
      assert_select 'a.rf-stat-tile--overdue', 1
      # Tiles link to a filtered issues list (same-query parity).
      assert_select 'a.rf-stat-tile[href*=?]', 'set_filter=1'
    end
  end

  def test_block_renders_nothing_when_flag_off
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_stats' => false } do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      assert_select 'div.rf-mypage-stats', 0
      assert_select '#block-friendly_stats', 0 # no empty box either
    end
  end

  def test_block_renders_nothing_when_plugin_disabled
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'mypage_stats' => true } do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      assert_select 'div.rf-mypage-stats', 0
      assert_select '#block-friendly_stats', 0 # no empty box either
    end
  end
end
