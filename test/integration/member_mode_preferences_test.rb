# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MemberModePreferencesTest < Redmine::IntegrationTest
  fixtures :users, :email_addresses, :user_preferences

  ON = { 'enabled' => true, 'project_overview_member_mode' => 'toggle_all' }.freeze

  def save_pref(value, headers: {})
    patch '/friendly/member_mode/preferences',
          params: { mode: value },
          headers: { 'Accept' => 'application/json' }.merge(headers)
  end

  def stored
    User.find_by_login('jsmith').pref[:friendly_member_mode]
  end

  def test_stores_the_choice_per_user
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      save_pref('groups')
      assert_response :success
      assert_equal({ 'mode' => 'groups' }, JSON.parse(response.body))
      assert_equal 'groups', stored
      save_pref('all')
      assert_response :success
      assert_equal 'all', stored
    end
  end

  def test_rejects_other_values
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON do
      save_pref('everyone')
      assert_response :unprocessable_entity
    end
    assert_nil stored
  end

  def test_forbidden_when_off
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('project_overview_member_mode' => 'off') do
      save_pref('groups')
      assert_response :forbidden
    end
    assert_nil stored
  end

  def test_forbidden_when_plugin_disabled
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('enabled' => '0') do
      save_pref('groups')
      assert_response :forbidden
    end
  end

  def test_requires_login
    with_settings plugin_redmine_friendly_support: ON do
      save_pref('groups')
      assert_response :forbidden
    end
  end

  def test_csrf_token_required
    log_user('jsmith', 'jsmith')
    prev = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    begin
      raised = false
      with_settings plugin_redmine_friendly_support: ON do
        begin
          save_pref('groups', headers: { 'X-CSRF-Token' => 'invalid-token' })
        rescue ActionController::InvalidAuthenticityToken
          raised = true
        end
      end
      assert(raised || response.status != 200, 'forged request must not be accepted')
      assert_nil stored
    ensure
      ActionController::Base.allow_forgery_protection = prev
    end
  end
end
