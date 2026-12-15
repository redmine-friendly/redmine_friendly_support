# frozen_string_literal: true

module RedmineFriendlySupport
  # Builds the four My Page stat tiles. Each tile is backed by one IssueQuery
  # (see DueFilters), so the count and the click-through /issues link derive
  # from the SAME filters and always agree. Operates on User.current.
  class MyPageStats
    KEYS = DueFilters::KEYS

    def tiles
      KEYS.map { |key| build_tile(key) }
    end

    private

    def build_tile(key)
      query = DueFilters.apply(DueFilters.base_query('_'), key)
      { key: key, count: query.issue_count, query_params: query.as_params }
    end
  end
end
