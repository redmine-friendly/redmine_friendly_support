# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MyPageDueListTest < ActiveSupport::TestCase
  fixtures :projects, :users, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers

  L = RedmineFriendlySupport::MyPageDueList

  def setup
    @user = User.find(2)
    User.current = @user
  end

  def teardown
    User.current = nil
  end

  def make_issue(attrs = {})
    Issue.generate!({ project_id: 1, tracker_id: 1, author: @user, assigned_to: @user,
                      status: IssueStatus.where(is_closed: false).first,
                      subject: 'due list fixture' }.merge(attrs))
  end

  def test_query_name_is_localized_heading
    I18n.with_locale(:en) do
      assert_equal 'Overdue', L.new(:overdue, {}).query.name
      assert_equal 'This week', L.new(:this_week, {}).query.name
      assert_equal 'Next week', L.new(:next_week, {}).query.name
    end
  end

  def test_filters_per_key
    assert_equal '<t-', L.new(:overdue, {}).query.operator_for('due_date')
    assert_equal '><t+', L.new(:this_week, {}).query.operator_for('due_date')
    assert_equal 'nw', L.new(:next_week, {}).query.operator_for('due_date')
    assert_equal 'o', L.new(:overdue, {}).query.operator_for('status_id')
  end

  def test_rejects_unknown_key
    assert_raises(ArgumentError) { L.new(:open, {}) }
  end

  def test_default_columns_and_sort
    q = L.new(:overdue, {}).query
    assert_equal %i[id subject status due_date], q.columns.map(&:name)
    assert_equal [%w[due_date asc], %w[priority desc]], q.sort_criteria.to_a
  end

  def test_user_columns_and_sort_win
    q = L.new(:overdue, { columns: %w[project subject], sort: 'subject' }).query
    assert_equal %i[id project subject], q.columns.map(&:name)
    assert_equal [%w[subject asc]], q.sort_criteria.to_a
  end

  def test_nil_settings_use_defaults
    q = L.new(:this_week, nil).query
    assert_equal %i[id subject status due_date], q.columns.map(&:name)
  end

  def test_issues_limited_by_setting_and_sorted_by_due_date
    3.times { |i| make_issue(due_date: User.current.today - (i + 1)) }
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'mypage_list_count' => '2' } do
      issues = L.new(:overdue, {}).issues
      assert_equal 2, issues.size
      assert issues.first.due_date <= issues.last.due_date
    end
  end

  def test_list_matches_tile_filter
    make_issue(due_date: User.current.today - 2)
    list_ids = L.new(:overdue, {}).query.issue_ids.sort
    tile = RedmineFriendlySupport::MyPageStats.new.tiles.find { |t| t[:key] == :overdue }
    assert_operator list_ids.size, :>=, 1
    assert_equal tile[:count], list_ids.size
  end
end
