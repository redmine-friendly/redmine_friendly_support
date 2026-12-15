# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PreferenceDefaultsTest < ActiveSupport::TestCase
  fixtures :users, :email_addresses, :user_preferences

  RFS = RedmineFriendlySupport

  def settings(extra = {})
    { 'enabled' => true }.merge(extra)
  end

  def fresh_user
    user = User.find(2)
    user.pref.others = {}
    user.pref.save!
    user.reload
  end

  def test_defaults_are_validated
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc', 'default_history_tab' => 'history') do
      assert_equal 'desc', RFS.default_comments_sorting
      assert_equal 'history', RFS.default_history_tab
    end
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'x', 'default_history_tab' => 'x') do
      assert_equal '', RFS.default_comments_sorting
      assert_equal '', RFS.default_history_tab
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'default_comments_sorting' => 'desc' } do
      assert_equal '', RFS.default_comments_sorting
    end
  end

  def test_blank_preference_falls_back_to_plugin_default
    user = fresh_user
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc', 'default_history_tab' => 'properties') do
      assert_equal 'desc', user.pref.comments_sorting
      assert_equal 'properties', user.pref.history_default_tab
      assert user.wants_comments_in_reverse_order?
    end
  end

  def test_stored_preference_wins
    user = fresh_user
    user.pref.comments_sorting = 'asc'
    user.pref.history_default_tab = 'notes'
    user.pref.save!
    user.reload
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc', 'default_history_tab' => 'history') do
      assert_equal 'asc', user.pref.comments_sorting
      assert_equal 'notes', user.pref.history_default_tab
      assert_not user.wants_comments_in_reverse_order?
    end
  end

  def test_core_behaviour_without_plugin_default
    user = fresh_user
    with_settings plugin_redmine_friendly_support: settings do
      assert_nil user.pref.comments_sorting.presence
      assert_nil user.pref.history_default_tab.presence
      assert_not user.wants_comments_in_reverse_order?
    end
  end

  def test_anonymous_user_gets_defaults
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc') do
      assert User.anonymous.wants_comments_in_reverse_order?
    end
  end

  def test_apply_dry_run_counts_without_writing
    user = fresh_user
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc') do
      counts = RFS.apply_preference_defaults!(confirm: false)
      assert_operator counts[:changed], :>=, 1
      assert_equal User.active.count, counts[:users]
      assert_nil user.reload.pref[:comments_sorting]
    end
  end

  def test_apply_with_confirm_overwrites_stored_values
    user = fresh_user
    user.pref.comments_sorting = 'asc'
    user.pref.save!
    with_settings plugin_redmine_friendly_support: settings('default_comments_sorting' => 'desc', 'default_history_tab' => 'notes') do
      before = RFS.apply_preference_defaults!(confirm: false)
      assert_equal 2 * before[:users], before[:changed] + before[:unchanged]
      RFS.apply_preference_defaults!(confirm: true)
      pref = user.reload.pref
      assert_equal 'desc', pref[:comments_sorting]
      assert_equal 'notes', pref[:history_default_tab]
      again = RFS.apply_preference_defaults!(confirm: false)
      assert_equal 0, again[:changed]
    end
  end

  def test_stored_choice_ignores_master_switch
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'default_comments_sorting' => 'desc' } do
      assert_equal 'desc', RFS.stored_choice('default_comments_sorting', RFS::COMMENTS_SORTINGS)
      assert_equal '', RFS.default_comments_sorting
    end
  end

  def test_apply_does_nothing_without_defaults
    with_settings plugin_redmine_friendly_support: settings do
      assert_equal({ users: 0, changed: 0, unchanged: 0 }, RFS.apply_preference_defaults!(confirm: true))
    end
  end
end
