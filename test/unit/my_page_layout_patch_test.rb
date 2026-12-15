# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MyPageLayoutPatchTest < ActiveSupport::TestCase
  LISTS = %w[friendly_overdue friendly_this_week friendly_next_week].freeze
  CORE = { 'left' => ['issuesassignedtome'], 'right' => ['issuesreportedbyme'] }.freeze

  def layout(settings)
    with_settings(plugin_redmine_friendly_support: settings) { Redmine::MyPage.default_layout }
  end

  def test_full_layout
    assert_equal({ 'top' => ['friendly_stats'], 'left' => LISTS, 'right' => ['activity'] },
                 layout('enabled' => true, 'mypage_stats' => true, 'mypage_due_lists' => true, 'mypage_default_layout' => true))
  end

  def test_missing_keys_mean_on
    assert_equal LISTS, layout('enabled' => true, 'mypage_stats' => true)['left']
  end

  def test_without_stats_tiles
    l = layout('enabled' => true, 'mypage_stats' => '0', 'mypage_due_lists' => true, 'mypage_default_layout' => true)
    assert_nil l['top']
    assert_equal LISTS, l['left']
  end

  def test_without_due_lists_falls_back_to_assigned_to_me
    l = layout('enabled' => true, 'mypage_stats' => true, 'mypage_due_lists' => '0', 'mypage_default_layout' => true)
    assert_equal ['issuesassignedtome'], l['left']
    assert_equal ['activity'], l['right']
  end

  def test_core_layout_when_switched_off
    assert_equal CORE, layout('enabled' => true, 'mypage_default_layout' => '0')
    assert_equal CORE, layout('enabled' => '0', 'mypage_default_layout' => true)
  end

  def test_returns_fresh_hash_each_call
    s = { 'enabled' => true, 'mypage_stats' => true }
    a = layout(s)
    a['left'] << 'x'
    assert_not_includes layout(s)['left'], 'x'
  end

  def test_patch_prepended_once_even_if_installed_again
    2.times { RedmineFriendlySupport.install_my_page_layout_patch! }
    count = Redmine::MyPage.singleton_class.ancestors.count { |m| m == RedmineFriendlySupport::MyPageLayoutPatch }
    assert_equal 1, count
  end
end
