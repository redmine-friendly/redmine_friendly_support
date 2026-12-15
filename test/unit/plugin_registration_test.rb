# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PluginRegistrationTest < ActiveSupport::TestCase
  def test_plugin_is_registered
    plugin = Redmine::Plugin.find(:redmine_friendly_support)
    assert_equal 'Redmine Friendly Support', plugin.name
  end

  def test_settings_defaults
    defaults = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]
    assert_equal true, %w[1 true].include?(defaults['enabled'].to_s)
    assert_equal true, %w[1 true].include?(defaults['quick_issue_popup'].to_s)
    assert_equal true, %w[1 true].include?(defaults['quick_issue_inline_row'].to_s)
    assert_equal true, defaults['default_due_date']
    assert_equal '7', defaults['default_due_date_days']
    assert_equal 'stay', defaults['after_create']
  end

  def test_reference_setup_defaults
    defaults = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]
    %w[calendar_drag inline_edit issue_layout project_overview_tiles quick_comment].each do |key|
      assert_equal true, %w[1 true].include?(defaults[key].to_s), key
    end
    assert_equal 'toggle_hide', defaults['calendar_start_chips']
    assert_equal 'toggle_groups', defaults['project_overview_member_mode']
    assert_equal 'desc', defaults['default_comments_sorting']
    assert_equal 'notes', defaults['default_history_tab']
  end

  def test_project_overview_tiles_setting_default_on
    default = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]['project_overview_tiles']
    assert_equal true, %w[1 true].include?(default.to_s)
  end

  def test_project_overview_tiles_is_opt_in_and_respects_switches
    # absent key => off (feature is opt-in; enable via plugin settings)
    with_settings plugin_redmine_friendly_support: { 'enabled' => '1' } do
      assert_equal false, RedmineFriendlySupport.feature?('project_overview_tiles')
    end

    # explicitly enabled
    with_settings plugin_redmine_friendly_support: {
      'enabled' => '1', 'project_overview_tiles' => '1'
    } do
      assert_equal true, RedmineFriendlySupport.feature?('project_overview_tiles')
    end

    # master switch off => off even when the feature flag is on
    with_settings plugin_redmine_friendly_support: {
      'enabled' => '0', 'project_overview_tiles' => '1'
    } do
      assert_equal false, RedmineFriendlySupport.feature?('project_overview_tiles')
    end
  end

  def test_mypage_due_lists_defaults
    defaults = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]
    assert_equal true, defaults['mypage_due_lists']
    assert_equal '10', defaults['mypage_list_count']
    assert_equal true, defaults['mypage_default_layout']
  end

  def test_subproject_counts_default_on
    defaults = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]
    assert_equal true, defaults['project_overview_subproject_counts']
  end
end
