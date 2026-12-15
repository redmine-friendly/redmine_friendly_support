# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class IssueQueryPinnedFilterTest < ActiveSupport::TestCase
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'pinned_issues' => true }.freeze
  P = RedmineFriendlySupport::PinnedIssues

  def setup
    @user = User.find(2)
    User.current = @user
    P.pin!(@user, [Issue.find(1), Issue.find(3)])
  end

  def teardown
    User.current = nil
  end

  def ids_for(operator, values)
    q = IssueQuery.new(name: '_', user: @user)
    q.filters = { 'status_id' => { operator: '*', values: [''] },
                  'friendly_pinned' => { operator: operator, values: values } }
    q.issues.map(&:id).sort
  end

  def all_ids
    q = IssueQuery.new(name: '_', user: @user)
    q.filters = { 'status_id' => { operator: '*', values: [''] } }
    q.issues.map(&:id).sort
  end

  def test_filter_is_available_only_when_enabled_and_logged_in
    with_settings plugin_redmine_friendly_support: ON do
      assert IssueQuery.new(name: '_').available_filters.key?('friendly_pinned')
      User.current = User.anonymous
      assert_not IssueQuery.new(name: '_').available_filters.key?('friendly_pinned')
    end
    with_settings plugin_redmine_friendly_support: ON.merge('pinned_issues' => '0') do
      assert_not IssueQuery.new(name: '_').available_filters.key?('friendly_pinned')
    end
  end

  def test_yes_no_and_negation
    with_settings plugin_redmine_friendly_support: ON do
      assert_equal [1, 3], ids_for('=', ['1'])
      assert_equal all_ids - [1, 3], ids_for('=', ['0'])
      assert_equal all_ids - [1, 3], ids_for('!', ['1'])
      assert_equal [1, 3], ids_for('!', ['0'])
      assert_equal all_ids, ids_for('=', %w[1 0])
    end
  end

  def test_empty_pin_list
    P.unpin!(@user, [1, 3])
    with_settings plugin_redmine_friendly_support: ON do
      assert_equal [], ids_for('=', ['1'])
      assert_equal all_ids, ids_for('=', ['0'])
    end
  end

  def test_saved_query_is_unrestricted_after_disabling
    with_settings plugin_redmine_friendly_support: ON.merge('pinned_issues' => '0') do
      assert_equal all_ids, ids_for('=', ['1'])
    end
  end

  def test_sql_uses_table_name
    with_settings plugin_redmine_friendly_support: ON do
      sql = IssueQuery.new(name: '_', user: @user).sql_for_friendly_pinned_field('friendly_pinned', '=', ['1'])
      assert_equal "#{Issue.table_name}.id IN (1,3)", sql
    end
  end
end
