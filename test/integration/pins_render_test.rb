# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PinsRenderTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'pinned_issues' => true, 'drawer_panel' => true }.freeze
  P = RedmineFriendlySupport::PinnedIssues

  def pin(*ids)
    User.current = User.find(2)
    P.pin!(User.current, ids.map { |id| Issue.find(id) })
    User.current = nil
  end

  def test_issue_page_has_toggle_reflecting_state
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/issues/1'
      assert_select 'form.friendly-pin-toggle[action="/friendly/pins/1"][data-issue-id="1"] button.friendly-pin-button[aria-pressed="false"]'
      assert_select 'form.friendly-pin-toggle input[name="_method"]', 0
      pin(1)
      get '/issues/1'
      assert_select 'form.friendly-pin-toggle input[name="_method"][value="delete"]'
      assert_select 'form.friendly-pin-toggle button[aria-pressed="true"]'
    end
  end

  def test_drawer_has_toggle
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/friendly/issue_drawer/1'
      assert_response :success
      assert_select '.rf-drawer-head-actions form.friendly-pin-toggle[data-issue-id="1"]'
    end
  end

  def test_context_menu_pin_unpin_and_mix
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/issues/context_menu', params: { ids: [1, 2] }
      assert_select 'li.friendly-pin-menu a[data-method="post"][href*=?]', '/friendly/pins'
      assert_select 'li.friendly-pin-menu a[data-method="delete"]', 0
      assert_select 'li.friendly-pin-menu a.icon > svg.s18.icon-svg > use[href*=?]', 'plugin_assets/redmine_friendly_support/icons'
      assert_select 'li.friendly-pin-menu a.icon > svg > use[href$=?]', '#icon--pin'
      assert_select 'li.friendly-pin-menu a.icon > span.icon-label', 'Pin'
      pin(1)
      get '/issues/context_menu', params: { ids: [1, 2] }
      assert_select 'li.friendly-pin-menu a[data-method="post"]', 1
      assert_select 'li.friendly-pin-menu a[data-method="delete"]', 1
      get '/issues/context_menu', params: { ids: [1] }
      assert_select 'li.friendly-pin-menu a[data-method="post"]', 0
      assert_select 'li.friendly-pin-menu a[data-method="delete"]', 1
    end
  end

  def test_sidebar_shell_zero_and_n
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_select 'nav#friendly-pinned[hidden][data-count="0"]'
      assert_select 'nav#friendly-pinned a.friendly-pinned-link', 0
      pin(3, 1)
      get '/my/page'
      assert_select 'nav#friendly-pinned[hidden][data-count="2"]'
      assert_equal %w[/issues/3 /issues/1], css_select('nav#friendly-pinned a.friendly-pinned-link').map { |a| a['href'] }
      assert_select 'nav#friendly-pinned a.rf-fav-link span.rf-fav-name'
      head = css_select('nav#friendly-pinned > a.rf-fav-head.friendly-pinned-head').first
      assert head, 'sidebar heading links to the issue list'
      assert_equal 'Pinned issues', head.text.strip
      assert_match %r{\A/issues\?}, head['href']
      assert_includes CGI.unescape(head['href']), 'f[]=friendly_pinned'
      assert_includes CGI.unescape(head['href']), 'v[friendly_pinned][]=1'
      assert_includes CGI.unescape(head['href']), 'op[status_id]=*'
    end
  end

  def test_assets_and_config_injected_for_logged_in
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_includes response.body, 'window.RedmineFriendlyPins'
      assert_select 'script[src*="friendly_pins"]'
      assert_select 'link[href*="friendly_pins"]'
    end
  end

  def test_nothing_for_anonymous_or_disabled
    with_settings plugin_redmine_friendly_support: ON do
      get '/issues/1'
      assert_select 'form.friendly-pin-toggle', 0
      assert_select 'nav#friendly-pinned', 0
      assert_not_includes response.body, 'RedmineFriendlyPins'
    end
    with_settings plugin_redmine_friendly_support: ON.merge('pinned_issues' => '0') do
      log_user('jsmith', 'jsmith')
      get '/issues/1'
      assert_select 'form.friendly-pin-toggle', 0
      assert_select 'nav#friendly-pinned', 0
      assert_not_includes response.body, 'RedmineFriendlyPins'
      get '/issues/context_menu', params: { ids: [1] }
      assert_select 'li.friendly-pin-menu', 0
    end
  end
end
