# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MyPagePinnedListTest < ActiveSupport::TestCase
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'pinned_issues' => true }.freeze
  P = RedmineFriendlySupport::PinnedIssues
  L = RedmineFriendlySupport::MyPagePinnedList

  def setup
    @user = User.find(2)
    User.current = @user
    P.pin!(@user, [Issue.find(3), Issue.find(1)])
  end

  def teardown
    User.current = nil
  end

  def test_query_filters_and_default_columns
    with_settings plugin_redmine_friendly_support: ON do
      q = L.new({}, @user).query
      assert q.filters.key?('friendly_pinned')
      assert_equal ['1'], q.filters['friendly_pinned'][:values]
      assert q.filters.key?('status_id')
      assert_equal %i[subject project status due_date], q.columns.map(&:name) - [:id]
      assert q.name.present?
    end
  end

  def test_settings_columns_respected
    with_settings plugin_redmine_friendly_support: ON do
      q = L.new({ columns: %w[subject tracker] }, @user).query
      assert_equal %i[subject tracker], q.columns.map(&:name) - [:id]
    end
  end

  def test_pin_order_by_default
    with_settings plugin_redmine_friendly_support: ON do
      assert_equal [3, 1], L.new({}, @user).issues.map(&:id)
    end
  end

  def test_stored_sort_wins_over_pin_order
    with_settings plugin_redmine_friendly_support: ON do
      assert_equal [1, 3], L.new({ sort: [%w[id asc]] }, @user).issues.map(&:id)
    end
  end
end
