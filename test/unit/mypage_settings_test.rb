# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MypageSettingsTest < ActiveSupport::TestCase
  RFS = RedmineFriendlySupport

  def test_list_count_parses_valid_values
    { '1' => 1, '25' => 25, '50' => 50, 7 => 7 }.each do |raw, expected|
      with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_list_count' => raw } do
        assert_equal expected, RFS.mypage_list_count, raw.inspect
      end
    end
  end

  def test_list_count_falls_back_to_10
    [nil, '', '0', '-3', '51', 'abc', '5.5'].each do |raw|
      with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_list_count' => raw } do
        assert_equal 10, RFS.mypage_list_count, raw.inspect
      end
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert_equal 10, RFS.mypage_list_count
    end
  end

  def test_stats_and_drawer_flags_default_on_when_missing
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert RFS.mypage_stats?
      assert RFS.drawer_panel?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_stats' => '0', 'drawer_panel' => '0' } do
      assert_not RFS.mypage_stats?
      assert_not RFS.drawer_panel?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => '0', 'mypage_stats' => '1', 'drawer_panel' => '1' } do
      assert_not RFS.mypage_stats?
      assert_not RFS.drawer_panel?
    end
  end

  def test_due_lists_flag
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_due_lists' => '1' } do
      assert RFS.mypage_due_lists?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_due_lists' => '0' } do
      assert_not RFS.mypage_due_lists?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert RFS.mypage_due_lists?, 'missing key (settings saved before upgrade) means on'
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'mypage_due_lists' => '1' } do
      assert_not RFS.mypage_due_lists?
    end
  end

  def test_default_layout_flag
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_default_layout' => '0' } do
      assert_not RFS.mypage_default_layout?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert RFS.mypage_default_layout?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => '0' } do
      assert_not RFS.mypage_default_layout?
    end
  end

  def test_live_search_still_defaults_on_when_missing
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert RFS.live_search?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'live_search' => '0' } do
      assert_not RFS.live_search?
    end
  end
end
