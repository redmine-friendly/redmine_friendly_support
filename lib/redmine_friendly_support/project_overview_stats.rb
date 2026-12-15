# lib/redmine_friendly_support/project_overview_stats.rb
# frozen_string_literal: true

module RedmineFriendlySupport
  class ProjectOverviewStats
    def initialize(project)
      @project = project
    end

    def tiles
      [overdue_tile] + status_tiles
    end

    private

    def overdue_tile
      query = base_query
      query.add_filter('status_id', 'o')
      query.add_filter('due_date', '<t-', ['1'])
      { key: 'overdue', label: nil, count: query.issue_count,
        query_params: query.as_params, overdue: true }
    end

    def status_tiles
      IssueStatus.where(is_closed: false).sorted.map do |status|
        query = base_query
        query.add_filter('status_id', '=', [status.id.to_s])
        { key: "status_#{status.id}", label: status.name,
          count: query.issue_count, query_params: query.as_params,
          overdue: false }
      end
    end

    def base_query
      IssueQuery.new(name: '_', project: @project, user: User.current)
    end
  end
end
