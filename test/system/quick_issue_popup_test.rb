# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

begin
  require 'application_system_test_case'
rescue LoadError, StandardError
  # No system test support at all in this environment (e.g. core does not
  # ship application_system_test_case.rb here). Fall through: the class
  # below is defined against Minitest::Test instead, and its single test
  # skips cleanly.
end

QUICK_ISSUE_POPUP_TEST_BASE_CLASS = defined?(ApplicationSystemTestCase) ? ApplicationSystemTestCase : Minitest::Test

class QuickIssuePopupTest < QUICK_ISSUE_POPUP_TEST_BASE_CLASS
  if defined?(ApplicationSystemTestCase)
    fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles,
             :trackers, :projects_trackers, :enabled_modules, :enumerations,
             :issue_statuses, :workflows

    def setup
      super
      role = Role.generate!(permissions: [:view_issues, :add_issues])
      user = User.generate! do |u|
        u.login = 'sys1'
        u.password = 'syspass111'
        u.password_confirmation = 'syspass111'
        u.must_change_passwd = false
      end
      Member.create!(principal: user, project: Project.find(1), roles: [role])

      begin
        # The very first `visit` inside log_user is what actually launches
        # the browser session (driven_by :selenium in
        # ApplicationSystemTestCase lazily boots Chrome/chromedriver on
        # first use). This is the ONLY point a genuine "no JS-capable
        # driver in this environment" condition can surface, so the rescue
        # is scoped tightly to it -- once this succeeds, the browser is
        # confirmed up and running, and anything the test body itself does
        # from here on (Capybara::ElementNotFound, a failed assertion, a
        # real popup regression) must be allowed to fail normally instead
        # of being reported as a skip.
        log_user('sys1', 'syspass111')
      rescue Selenium::WebDriver::Error::WebDriverError => e
        skip "no JS-capable driver in this environment (#{e.class}: #{e.message})"
      end
    end

    def test_popup_creates_issue
      visit '/projects/ecookbook/issues'
      find('a.rf-new-issue, #top-menu a.new-issue, a.new-issue').click
      assert_selector '#rf-quick-issue'
      fill_in 'rf-qi-subject', with: 'Via popup'
      click_button 'rf-qi-create'
      assert_current_path %r{/issues/\d+}
      assert_text 'Via popup'
    end
  else
    def test_popup_creates_issue
      skip 'no JS-capable driver in this environment (ApplicationSystemTestCase unavailable)'
    end
  end
end
