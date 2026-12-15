# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DueFiltersTest < ActiveSupport::TestCase
  fixtures :projects, :users, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers, :user_preferences

  F = RedmineFriendlySupport::DueFilters

  def setup
    @user = User.find(2)
    User.current = @user
  end

  def teardown
    User.current = nil
    travel_back
  end

  def open_status
    IssueStatus.where(is_closed: false).first
  end

  def make_issue(attrs = {})
    Issue.generate!({ project_id: 1, tracker_id: 1, author: @user, assigned_to: @user,
                      status: open_status, subject: 'due filters fixture' }.merge(attrs))
  end

  def ids_for(key)
    q = F.base_query('_')
    F.apply(q, key)
    q.issue_ids
  end

  # 2026-10-12 is a Monday, 2026-10-18 a Sunday.
  def test_days_until_end_of_week_monday_start
    assert_equal 6, F.days_until_end_of_week(Date.new(2026, 10, 12), 1)
    assert_equal 0, F.days_until_end_of_week(Date.new(2026, 10, 18), 1)
    assert_equal 2, F.days_until_end_of_week(Date.new(2026, 10, 16), 1)
  end

  def test_days_until_end_of_week_sunday_start
    assert_equal 6, F.days_until_end_of_week(Date.new(2026, 10, 18), 7)
    assert_equal 5, F.days_until_end_of_week(Date.new(2026, 10, 12), 7)
    assert_equal 0, F.days_until_end_of_week(Date.new(2026, 10, 17), 7)
  end

  def test_base_query_requires_and_keeps_name
    q = F.base_query('Po terminu')
    assert_equal 'Po terminu', q.name
    assert q.valid?
    assert_equal ['me'], q.values_for('assigned_to_id')
    assert_equal [Project::STATUS_ACTIVE.to_s], q.values_for('project.status')
  end

  def test_apply_operators
    { overdue: '<t-', next_week: 'nw' }.each do |key, op|
      q = F.apply(F.base_query('_'), key)
      assert_equal 'o', q.operator_for('status_id'), key
      assert_equal op, q.operator_for('due_date'), key
    end
    assert_equal ['1'], F.apply(F.base_query('_'), :overdue).values_for('due_date')
    q = F.apply(F.base_query('_'), :this_week)
    assert_equal '><t+', q.operator_for('due_date')
    assert_equal [F.days_until_end_of_week.to_s], q.values_for('due_date')
    q = F.apply(F.base_query('_'), :open)
    assert_nil q.operator_for('due_date')
  end

  # this_week + next_week must cover exactly the core 'w' remainder + 'nw'
  # with no gap or overlap, for both week starts and every weekday.
  def test_week_boundaries_match_core_for_both_week_starts
    { cs: 1, en: 7 }.each_key do |locale|
      (12..18).each do |day|
        travel_to Time.utc(2026, 10, day, 12, 0, 0) do
          I18n.with_locale(locale) do
            today = User.current.today
            first = I18n.t(:general_first_day_of_week).to_i
            end_of_week = today + F.days_until_end_of_week
            inside = make_issue(due_date: end_of_week)
            outside = make_issue(due_date: end_of_week + 1)
            this_week = ids_for(:this_week)
            next_week = ids_for(:next_week)
            assert_includes this_week, inside.id, "#{locale} #{today}"
            assert_not_includes this_week, outside.id, "#{locale} #{today}"
            assert_includes next_week, outside.id, "#{locale} #{today}"
            assert_not_includes next_week, inside.id, "#{locale} #{today}"
            assert_equal first == 1 ? 7 : 6, end_of_week.cwday, "#{locale} #{today}"
          end
        end
      end
    end
  end

  # User's "today" differs from UTC: 2026-10-14 23:30 UTC is already
  # 2026-10-15 in Tokyo, so an issue due 2026-10-14 is overdue for that user.
  def test_overdue_uses_user_time_zone
    @user.pref.update!(time_zone: 'Tokyo')
    travel_to Time.utc(2026, 10, 14, 23, 30, 0) do
      assert_equal Date.new(2026, 10, 15), User.current.today
      issue = make_issue(due_date: Date.new(2026, 10, 14))
      assert_includes ids_for(:overdue), issue.id
      assert_not_includes ids_for(:this_week), issue.id
    end
  end
end
