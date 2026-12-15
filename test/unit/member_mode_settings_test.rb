# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MemberModeSettingsTest < ActiveSupport::TestCase
  fixtures :users, :user_preferences

  RFS = RedmineFriendlySupport

  def with_mode(value, &block)
    s = { 'enabled' => true }
    s['project_overview_member_mode'] = value unless value.nil?
    with_settings(plugin_redmine_friendly_support: s, &block)
  end

  def test_init_default_is_toggle_groups
    default = Redmine::Plugin.find(:redmine_friendly_support).settings[:default]['project_overview_member_mode']
    assert_equal 'toggle_groups', default
  end

  def test_missing_and_invalid_values_mean_toggle_all
    with_mode(nil) { assert_equal 'toggle_all', RFS.member_mode_setting }
    with_mode('nonsense') { assert_equal 'toggle_all', RFS.member_mode_setting }
    with_mode('toggle_groups') { assert_equal 'toggle_groups', RFS.member_mode_setting }
    with_mode('off') { assert_equal 'off', RFS.member_mode_setting }
  end

  def test_toggle_flag_respects_off_and_master_switch
    with_mode(nil) { assert RFS.member_mode_toggle? }
    with_mode('off') { assert_not RFS.member_mode_toggle? }
    with_settings plugin_redmine_friendly_support: { 'enabled' => '0', 'project_overview_member_mode' => 'toggle_all' } do
      assert_not RFS.member_mode_toggle?
    end
  end

  def test_default_mode_follows_setting
    user = User.find(2)
    with_mode('toggle_all') { assert_equal 'all', RFS.member_mode(user) }
    with_mode('toggle_groups') { assert_equal 'groups', RFS.member_mode(user) }
  end

  def test_stored_choice_wins_and_invalid_is_ignored
    user = User.find(2)
    user.pref[:friendly_member_mode] = 'groups'
    user.pref.save!
    with_mode('toggle_all') { assert_equal 'groups', RFS.member_mode(user.reload) }
    user.pref[:friendly_member_mode] = 'bogus'
    user.pref.save!
    with_mode('toggle_groups') { assert_equal 'groups', RFS.member_mode(user.reload) }
    with_mode('toggle_all') { assert_equal 'all', RFS.member_mode(user.reload) }
  end

  def test_anonymous_gets_setting_default
    with_mode('toggle_groups') { assert_equal 'groups', RFS.member_mode(User.anonymous) }
  end
end
