# frozen_string_literal: true

module RedmineFriendlySupport
  # Live results for the topbar search box: issues (by number or subject) and
  # projects (by name or identifier) the user can see. A current project only
  # ranks its own issues/subprojects first, it never filters the others out.
  class QuickSearch
    MIN_LENGTH = 2
    ISSUE_LIMIT = 8
    PROJECT_LIMIT = 5
    EMPTY = { issues: [], projects: [] }.freeze

    def initialize(user, project_identifier = nil)
      @user = user
      @project_identifier = project_identifier.to_s
    end

    def call(query)
      q = query.to_s.strip
      number = q[/\A#?(\d+)\z/, 1]
      return EMPTY if number.nil? && q.length < MIN_LENGTH

      { issues: issues(q, number), projects: q.length < MIN_LENGTH ? [] : projects(q) }
    end

    private

    def like(q)
      "%#{ActiveRecord::Base.sanitize_sql_like(q.downcase)}%"
    end

    def current_ids
      return @current_ids if defined?(@current_ids)

      project = @project_identifier.present? && ::Project.visible(@user).find_by(identifier: @project_identifier)
      @current_ids = project ? project.self_and_descendants.pluck(:id) : []
    end

    def rank(column)
      return [] if current_ids.empty?

      [Arel.sql("CASE WHEN #{column} IN (#{current_ids.map(&:to_i).join(',')}) THEN 0 ELSE 1 END")]
    end

    def issues(q, number)
      scope = issue_scope
      found = (number ? scope.where(id: number.to_i) : scope.where('LOWER(issues.subject) LIKE ?', like(q)))
              .limit(ISSUE_LIMIT).map { |i| issue_entry(i) }
      return found if number || found.size >= ISSUE_LIMIT

      found + checklist_issues(q, found.map { |i| i[:id] }, ISSUE_LIMIT - found.size)
    end

    def issue_scope
      order = rank('issues.project_id') + ['issue_statuses.is_closed ASC', 'issues.updated_on DESC', 'issues.id DESC']
      ::Issue.visible(@user).joins(:status).preload(:project, :status).reorder(*order)
    end

    def issue_entry(issue, checklist = nil)
      entry = { id: issue.id, label: "##{issue.id} #{issue.subject}", project: issue.project.name,
                status: issue.status.name, closed: issue.closed? }
      checklist ? entry.merge(checklist: checklist) : entry
    end

    # Issues whose checklist item or heading matches, when redmine_friendly_checklists
    # is on and the user may see checklists in the issue's project.
    def checklist_issues(q, exclude_ids, limit)
      return [] unless ChecklistSource.friendly?

      matching = ::FriendlyChecklistItem.where('LOWER(subject) LIKE ?', like(q))
      list = issue_scope.where(id: matching.select(:issue_id)).where.not(id: exclude_ids)
                        .where(::Project.allowed_to_condition(@user, :view_friendly_checklists))
                        .limit(limit).to_a
      texts = matching.where(issue_id: list.map(&:id)).reorder(:position, :id).pluck(:issue_id, :subject)
                      .each_with_object({}) { |(id, text), h| h[id] ||= text }
      list.map { |i| issue_entry(i, texts[i.id]) }
    end

    def projects(q)
      ::Project.visible(@user)
               .where('LOWER(projects.name) LIKE :q OR LOWER(projects.identifier) LIKE :q', q: like(q))
               .reorder(*(rank('projects.id') + ['projects.lft ASC']))
               .limit(PROJECT_LIMIT)
               .map { |p| { id: p.id, identifier: p.identifier, name: p.name } }
    end
  end
end
