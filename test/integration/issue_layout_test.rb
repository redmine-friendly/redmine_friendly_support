# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class IssueLayoutTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles,
           :trackers, :projects_trackers, :enabled_modules, :enumerations,
           :issue_statuses, :issues, :workflows, :journals, :journal_details,
           :user_preferences

  def config
    raw = response.body[/window\.RedmineFriendlyIssueLayout = (\{.*?\});/m, 1]
    raw && JSON.parse(raw)
  end

  def test_injected_on_issue_page_when_enabled
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'issue_layout' => '1' } do
      get '/issues/1'
    end
    assert_response :success
    cfg = config
    assert cfg
    %w[aside comments showHistory noComments showAll showOpen].each { |k| assert cfg['i18n'][k].present?, k }
    assert_equal true, cfg['notesDefault']
    assert_select 'script[src*=?]', 'friendly_issue_layout'
    assert_select 'link[href*=?]', 'friendly_issue_layout'
  end

  def test_notes_default_follows_user_choice
    user = User.find_by_login('jsmith')
    user.pref.history_default_tab = 'history'
    user.pref.save!
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'issue_layout' => '1' } do
      get '/issues/1'
    end
    assert_equal false, config['notesDefault']
  end

  def test_not_injected_on_other_pages
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'issue_layout' => '1' } do
      get '/projects/ecookbook/issues'
    end
    assert_response :success
    assert_nil config
    assert_not_includes response.body, 'friendly_issue_layout'
  end

  def test_not_injected_when_off_or_missing_or_master_off
    [{ 'enabled' => true, 'issue_layout' => '0' },
     { 'enabled' => true },
     { 'enabled' => false, 'issue_layout' => '1' }].each do |settings|
      with_settings plugin_redmine_friendly_support: settings do
        get '/issues/1'
      end
      assert_response :success
      assert_nil config, settings.inspect
    end
  end
end
