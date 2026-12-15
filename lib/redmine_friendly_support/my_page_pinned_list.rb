# frozen_string_literal: true

module RedmineFriendlySupport
  # Query and issues for the pinned-issues My Page block. Default order is
  # the pin order; a sort saved via the block gear wins.
  class MyPagePinnedList
    include Redmine::I18n

    DEFAULT_COLUMNS = %w[subject project status due_date].freeze

    def initialize(settings, user = User.current)
      @settings = settings || {}
      @user = user
    end

    def query
      @query ||= begin
        q = IssueQuery.new(name: l(:label_friendly_pinned_issues), user: @user)
        q.add_filter('friendly_pinned', '=', ['1'])
        q.add_filter('status_id', '*', [''])
        q.column_names = @settings[:columns].presence || DEFAULT_COLUMNS
        q.sort_criteria = @settings[:sort] if @settings[:sort].present?
        q
      end
    end

    def issues
      list = query.issues(limit: PinnedIssues::MAX)
      return list if @settings[:sort].present?

      ids = PinnedIssues.raw_ids(@user)
      list.sort_by { |i| ids.index(i.id) || ids.size }
    end
  end
end
