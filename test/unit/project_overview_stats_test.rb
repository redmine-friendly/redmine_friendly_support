# test/unit/project_overview_stats_test.rb
require File.expand_path('../../test_helper', __FILE__)

class ProjectOverviewStatsTest < ActiveSupport::TestCase
  fixtures :projects, :users, :members, :member_roles, :roles,
           :trackers, :projects_trackers, :issue_statuses, :issues,
           :enumerations, :enabled_modules

  def setup
    User.current = User.find(1) # admin: sees everything
    @project = Project.find(1)
  end

  def open_status_sum(project)
    RedmineFriendlySupport::ProjectOverviewStats.new(project).tiles
      .reject { |t| t[:overdue] }.sum { |t| t[:count] }
  end

  def overdue_count(project)
    RedmineFriendlySupport::ProjectOverviewStats.new(project).tiles
      .find { |t| t[:overdue] }[:count]
  end

  def test_open_status_tiles_sum_matches_bar_for_both_subproject_settings
    [true, false].each do |flag|
      with_settings display_subprojects_issues: (flag ? '1' : '0') do
        expected = Issue.visible.open
                     .where(@project.project_condition(flag)).count
        assert_equal expected, open_status_sum(@project),
                     "mismatch for display_subprojects_issues=#{flag}"
      end
    end
  end

  def test_overdue_counts_open_past_due_and_excludes_closed
    with_settings display_subprojects_issues: '0' do
      before = overdue_count(@project)
      open_status = IssueStatus.where(is_closed: false).sorted.first
      issue = Issue.generate!(project: @project, status: open_status,
                              due_date: User.current.today - 1)
      assert_equal before + 1, overdue_count(@project)
      issue.update_column(:status_id, IssueStatus.where(is_closed: true).first.id)
      assert_equal before, overdue_count(@project)
    end
  end

  def test_tile_order_overdue_first_then_statuses_by_position
    tiles = RedmineFriendlySupport::ProjectOverviewStats.new(@project).tiles
    assert tiles.first[:overdue], 'overdue tile must be first'
    status_labels = tiles.drop(1).map { |t| t[:label] }
    expected = IssueStatus.where(is_closed: false).sorted.map(&:name)
    assert_equal expected, status_labels
  end

  def test_status_tile_count_matches_its_own_query_params
    tiles = RedmineFriendlySupport::ProjectOverviewStats.new(@project).tiles
    tile = tiles.find { |t| !t[:overdue] }
    q = IssueQuery.new(name: '_', project: @project, user: User.current)
    q.build_from_params(tile[:query_params])
    assert_equal tile[:count], q.issue_count
  end

  # Budget guard (spec N+1 budget): the service emits exactly one query per
  # tile (overdue + one per open status), so the tile count IS the query
  # budget. Asserting the tile count is robust (no brittle SQL-count API);
  # a regression to per-issue/per-tracker fan-out would still keep this many
  # tiles, so ALSO measure queries with a subscriber and assert an upper bound.
  def test_one_tile_per_open_status_plus_overdue
    tiles = RedmineFriendlySupport::ProjectOverviewStats.new(@project).tiles
    open_count = IssueStatus.where(is_closed: false).count
    assert_equal open_count + 1, tiles.size
    assert_equal 1, tiles.count { |t| t[:overdue] }
  end

  def test_query_budget_upper_bound
    open_count = IssueStatus.where(is_closed: false).count
    count = 0
    sub = ActiveSupport::Notifications.subscribe('sql.active_record') do |*a|
      payload = a.last
      count += 1 unless payload[:name].to_s =~ /SCHEMA|TRANSACTION/
    end
    RedmineFriendlySupport::ProjectOverviewStats.new(@project).tiles
    ActiveSupport::Notifications.unsubscribe(sub)
    # One IssueQuery per tile; IssueQuery#initialize (available_filters) costs
    # several queries per tile, accepted for v1 per spec. A per-issue/per-tracker
    # fan-out would blow past this bound.
    assert count <= (open_count + 1) * 9, "too many queries: #{count}"
  end
end
