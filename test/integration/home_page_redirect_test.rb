# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class HomePageRedirectTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles,
           :roles, :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers, :user_preferences

  def home_as(user, settings)
    with_settings plugin_redmine_friendly_support: settings do
      log_user(user, user) if user
      get '/'
    end
  end

  # The legacy redmine_home_page_redirector plugin (still on some instances)
  # sends every signed-in user to My page on its own.
  def legacy_redirector?
    Redmine::Plugin.installed?(:redmine_home_page_redirector)
  end

  def test_missing_key_redirects_to_my_page
    home_as('jsmith', { 'enabled' => '1' })
    assert_redirected_to '/my/page'
  end

  def test_choices_redirect_signed_in_user
    log_user('jsmith', 'jsmith')
    { 'my_page' => '/my/page', 'projects' => '/projects', 'issues' => '/issues' }.each do |choice, path|
      home_as(nil, { 'enabled' => '1', 'home_page' => choice })
      assert_redirected_to path, choice
    end
  end

  def test_my_work_choice
    home_as('jsmith', { 'enabled' => '1', 'home_page' => 'my_work' })
    if RedmineFriendlySupport::HomePageRedirect.my_work_available?
      assert_redirected_to '/my-work'
    else
      assert_redirected_to '/my/page'
    end
  end

  def test_invalid_value_means_my_page
    home_as('jsmith', { 'enabled' => '1', 'home_page' => 'nonsense' })
    assert_redirected_to '/my/page'
  end

  def test_core_choice_renders_welcome_page
    skip 'legacy home page redirector installed' if legacy_redirector?
    home_as('jsmith', { 'enabled' => '1', 'home_page' => 'core' })
    assert_response :success
  end

  def test_plugin_disabled_renders_welcome_page
    skip 'legacy home page redirector installed' if legacy_redirector?
    home_as('jsmith', { 'enabled' => '0', 'home_page' => 'projects' })
    assert_response :success
  end

  # Must not recurse when another plugin wraps #index with alias_method.
  def test_anonymous_sees_welcome_page
    home_as(nil, { 'enabled' => '1', 'home_page' => 'projects' })
    assert_response :success
  end
end
