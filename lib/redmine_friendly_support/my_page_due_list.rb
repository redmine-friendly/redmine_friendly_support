# frozen_string_literal: true

module RedmineFriendlySupport
  # Query and issues for one due-list My Page block. The query name is the
  # localized heading because core's my/blocks/issues partial renders it as
  # the block title. Per-user columns/sort saved via the block gear win.
  class MyPageDueList
    include Redmine::I18n

    KEYS = %i[overdue this_week next_week].freeze
    DEFAULT_COLUMNS = %w[subject status due_date].freeze
    DEFAULT_SORT = [%w[due_date asc], %w[priority desc]].freeze

    def initialize(key, settings)
      raise ArgumentError, "unknown due list #{key.inspect}" unless KEYS.include?(key)

      @key = key
      @settings = settings || {}
    end

    def query
      @query ||= begin
        q = DueFilters.apply(DueFilters.base_query(l(:"label_friendly_mypage_#{@key}")), @key)
        q.column_names = @settings[:columns].presence || DEFAULT_COLUMNS
        q.sort_criteria = @settings[:sort].presence || DEFAULT_SORT
        q
      end
    end

    def issues
      query.issues(limit: RedmineFriendlySupport.mypage_list_count)
    end
  end
end
