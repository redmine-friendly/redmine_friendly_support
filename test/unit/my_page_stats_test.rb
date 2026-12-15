# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MyPageStatsTest < ActiveSupport::TestCase
  fixtures :projects, :users, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers

  def setup
    @user = User.find(2)
    User.current = @user
  end

  def teardown
    User.current = nil
  end

  # Map tile key -> count for concise assertions.
  def counts
    RedmineFriendlySupport::MyPageStats.new.tiles.each_with_object({}) do |t, h|
      h[t[:key]] = t[:count]
    end
  end

  def open_status
    IssueStatus.where(is_closed: false).first
  end

  def closed_status
    IssueStatus.where(is_closed: true).first
  end

  def make_issue(attrs = {})
    Issue.generate!({
      project_id: 1,
      tracker_id: 1,
      author: @user,
      assigned_to: @user,
      status: open_status,
      subject: 'stat tile fixture'
    }.merge(attrs))
  end

  # First day of NEXT calendar week, using the same start-of-week logic as
  # the service (core's 'w'/'nw' date operators).
  def start_of_next_week
    today = User.current.today
    first = I18n.t('general_first_day_of_week').to_i
    dow = today.cwday
    days_since_start = dow >= first ? dow - first : dow + 7 - first
    today - days_since_start + 7
  end

  def test_tiles_shape_and_order
    tiles = RedmineFriendlySupport::MyPageStats.new.tiles
    assert_equal %i[open overdue this_week next_week], tiles.map { |t| t[:key] }
    tiles.each do |t|
      assert_kind_of Integer, t[:count]
      assert_equal 1, t[:query_params][:set_filter]
    end
  end

  def test_open_counts_open_issue_assigned_to_me
    before = counts[:open]
    make_issue
    assert_equal before + 1, counts[:open]
  end

  def test_open_ignores_issue_assigned_to_other_user
    before = counts[:open]
    make_issue(assigned_to: User.find(3))
    assert_equal before, counts[:open]
  end

  def test_overdue_counts_open_past_due_and_excludes_closed
    before = counts[:overdue]
    make_issue(due_date: User.current.today - 1)                       # counts
    make_issue(due_date: User.current.today - 1, status: closed_status) # excluded (closed)
    assert_equal before + 1, counts[:overdue]
  end

  def test_this_week_counts_today_and_excludes_past_due
    before_week = counts[:this_week]
    before_overdue = counts[:overdue]
    make_issue(due_date: User.current.today) # this week, not overdue
    assert_equal before_week + 1, counts[:this_week]
    assert_equal before_overdue, counts[:overdue] # no overlap
  end

  def test_this_week_excludes_next_week
    before = counts[:this_week]
    make_issue(due_date: User.current.today + 8) # certainly beyond end of this week
    assert_equal before, counts[:this_week]
  end

  def test_next_week_counts_issue_due_next_week
    before = counts[:next_week]
    make_issue(due_date: start_of_next_week)
    assert_equal before + 1, counts[:next_week]
  end

  def test_next_week_excludes_issue_due_this_week
    before_next_week = counts[:next_week]
    before_this_week = counts[:this_week]
    make_issue(due_date: User.current.today)
    assert_equal before_next_week, counts[:next_week]
    assert_equal before_this_week + 1, counts[:this_week]
  end

  def test_next_week_excludes_closed_issue_due_next_week
    before = counts[:next_week]
    make_issue(due_date: start_of_next_week + 6, status: closed_status)
    assert_equal before, counts[:next_week]
  end

  def test_inactive_project_is_excluded
    before = counts[:open]
    project = Project.find(1)
    make_issue(project_id: project.id)
    project.update!(status: Project::STATUS_ARCHIVED) rescue project.archive
    assert_equal before, counts[:open]
  ensure
    Project.find(1).unarchive rescue nil
  end

  # Each tile's query_params must reproduce the same count when used to build
  # a fresh query, since that is exactly what happens when the tile link is
  # clicked through to /issues.
  def test_tile_click_through_query_reproduces_count
    RedmineFriendlySupport::MyPageStats.new.tiles.each do |t|
      q = IssueQuery.new(name: '_')
      q.build_from_params(t[:query_params])
      assert_equal t[:count], q.issue_count,
                   "tile #{t[:key]} count must match its click-through query"
    end
  end

  # An issue assigned to the user but in a project the user is not a member
  # of (and thus cannot see) must not be counted.
  def test_open_excludes_issue_not_visible_to_user
    before = counts[:open]
    project = Project.generate!(is_public: false)
    project.trackers = [Tracker.find(1)]
    project.enabled_module_names = ['issue_tracking']
    project.save!
    issue = Issue.new(
      project: project,
      tracker: Tracker.find(1),
      author: @user,
      assigned_to: @user,
      status: open_status,
      subject: 'stat tile fixture (not visible)'
    )
    issue.save!
    assert_not issue.visible?(@user), 'fixture issue must not be visible to @user for this test to be meaningful'
    assert_equal before, counts[:open]
  end
end
