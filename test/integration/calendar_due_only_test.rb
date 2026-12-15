# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class CalendarDueOnlyTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows,
           :user_preferences

  BASE = { 'enabled' => true, 'calendar_drag' => false }.freeze

  def setup
    # 1: multi-day with a due date -> its start chip is hideable.
    Issue.find(1).update_columns(start_date: Date.new(2026, 9, 10), due_date: Date.new(2026, 9, 15))
    # 2: start only, no due date -> must stay visible (it would vanish otherwise).
    Issue.find(2).update_columns(project_id: 1, start_date: Date.new(2026, 9, 11), due_date: nil)
    # 3: one-day issue -> a single starting+ending chip, never hidden.
    Issue.find(3).update_columns(project_id: 1, start_date: Date.new(2026, 9, 12), due_date: Date.new(2026, 9, 12))
  end

  def settings(mode)
    BASE.merge('calendar_start_chips' => mode)
  end

  def config
    raw = response.body[/window\.RedmineFriendlyCalendarDueOnly = (\{.*?\});/m, 1]
    raw && JSON.parse(raw)
  end

  def calendar_page
    get '/projects/ecookbook/issues/calendar', params: { year: 2026, month: 9 }
    assert_response :success
  end

  def test_mode_show_keeps_core_behaviour
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('show') do
      calendar_page
    end
    assert_nil config
  end

  def test_toggle_hide_defaults_to_due_only_and_lists_hideable_start_chips
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_hide') do
      calendar_page
    end
    cfg = config
    assert_equal true, cfg['on']
    assert_includes cfg['hide'], 1
    assert_not_includes cfg['hide'], 2, 'no due date: start chip stays'
    assert_not_includes cfg['hide'], 3, 'one-day chip stays'
    assert_match %r{/friendly/calendar/preferences\z}, cfg['url']
    assert cfg['i18n']['label'].present?
    assert_includes response.body, 'friendly_calendar_due_only'
  end

  def test_toggle_show_defaults_to_showing_starts
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_show') do
      calendar_page
    end
    assert_equal false, config['on']
  end

  def test_user_preference_overrides_the_default
    user = User.find_by_login('jsmith')
    user.pref[:friendly_calendar_due_only] = '0'
    user.pref.save!
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_hide') do
      calendar_page
    end
    assert_equal false, config['on']
  end

  def test_drag_config_still_works_alongside
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_hide').merge('calendar_drag' => true) do
      calendar_page
    end
    assert config
    assert_includes response.body, 'window.RedmineFriendlyCalendarDrag'
  end

  def save_pref(value)
    patch '/friendly/calendar/preferences',
          params: { due_only: value },
          headers: { 'Accept' => 'application/json' }
  end

  def test_preference_endpoint_stores_the_choice_per_user
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_show') do
      save_pref('1')
      assert_response :success
      assert_equal({ 'due_only' => true }, JSON.parse(response.body))
      assert_equal '1', User.find_by_login('jsmith').pref[:friendly_calendar_due_only]
      save_pref('0')
      assert_response :success
      assert_equal '0', User.find_by_login('jsmith').pref[:friendly_calendar_due_only]
    end
  end

  def test_preference_endpoint_rejects_other_values
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('toggle_show') do
      save_pref('maybe')
      assert_response :unprocessable_entity
    end
    assert_nil User.find_by_login('jsmith').pref[:friendly_calendar_due_only]
  end

  def test_preference_endpoint_is_off_in_show_mode
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: settings('show') do
      save_pref('1')
      assert_response :forbidden
    end
  end

  def test_preference_endpoint_requires_login
    with_settings plugin_redmine_friendly_support: settings('toggle_show') do
      save_pref('1')
      assert_response :forbidden
    end
  end
end
