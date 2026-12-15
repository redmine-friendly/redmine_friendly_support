# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class AssetInjectionTest < Redmine::IntegrationTest
  fixtures :users, :email_addresses, :projects, :roles, :members, :member_roles,
           :enabled_modules, :trackers, :projects_trackers, :issue_statuses, :enumerations

  # NOTE (test adaptation): this shared test container also has the
  # redmine_home_page_redirector plugin installed, which unconditionally
  # redirects '/' to '/my/page' for any logged-in user (see its
  # lib/home_page_redirector.rb). That is unrelated to this feature -- the
  # base layout head hook must fire on every page, '/my/page' included -- so
  # follow the redirect before asserting on the final response body.
  def test_config_and_assets_injected_when_enabled
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => true, 'quick_issue_inline_row' => true, 'after_create' => 'redirect' } do
      log_user('admin', 'admin')
      get '/'
      follow_redirect! if response.redirect?
      assert_response :success
      assert_match 'RedmineFriendlySupportConfig', @response.body
      # Plugin assets are served through Propshaft, which fingerprints the
      # filename with a content digest (e.g. friendly_support-abc123.js) --
      # this happens in every environment once Propshaft has cached a
      # compiled copy, and always in production. Match on the base name
      # only, so this assertion holds whether or not the current filename
      # happens to be digested.
      assert_select 'script[src*=?]', 'friendly_support'

      config = extract_config(@response.body)
      assert_equal true, config['features']['popup']
      assert_equal true, config['features']['inlineRow']
      assert config['i18n']['inlinePlaceholder'].present?
      assert_equal 'Redmine Admin', config['currentUserName']
      assert_equal 'Redmine', config['currentUserFirstname']
    end
  end

  def test_drawer_config_carries_save_error_text
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'drawer_panel' => true } do
      log_user('admin', 'admin')
      get '/'
      follow_redirect! if response.redirect?
      assert_response :success

      config = extract_config(@response.body)
      assert_equal true, config['drawer']['enabled']
      assert config['drawer']['i18n']['saveError'].present?
    end
  end

  def test_nothing_injected_when_master_off
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'quick_issue_popup' => true, 'quick_issue_inline_row' => true } do
      log_user('admin', 'admin')
      get '/'
      follow_redirect! if response.redirect?
      assert_response :success
      assert_no_match 'RedmineFriendlySupportConfig', @response.body
    end
  end

  # v1.1: the inline add-task row is a separate feature flag from the popup
  # and shares the same config/asset injection -- either flag alone must be
  # enough to turn the injection on.
  def test_config_and_assets_injected_when_only_inline_row_enabled
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => true } do
      log_user('admin', 'admin')
      get '/'
      follow_redirect! if response.redirect?
      assert_response :success
      assert_match 'RedmineFriendlySupportConfig', @response.body
      assert_select 'script[src*=?]', 'friendly_support'

      config = extract_config(@response.body)
      assert_equal false, config['features']['popup']
      assert_equal true, config['features']['inlineRow']
    end
  end

  def test_nothing_injected_when_both_quick_issue_features_off
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'quick_issue_popup' => false, 'quick_issue_inline_row' => false, 'live_search' => false, 'drawer_panel' => false } do
      log_user('admin', 'admin')
      get '/'
      follow_redirect! if response.redirect?
      assert_response :success
      assert_no_match 'RedmineFriendlySupportConfig', @response.body
    end
  end

  private

  def extract_config(body)
    match = body.match(/window\.RedmineFriendlySupportConfig\s*=\s*(\{.*?\});/m)
    assert match, 'RedmineFriendlySupportConfig assignment not found in response body'
    JSON.parse(match[1])
  end
end
