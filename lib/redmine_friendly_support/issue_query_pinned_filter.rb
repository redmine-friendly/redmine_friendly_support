# frozen_string_literal: true

module RedmineFriendlySupport
  # "Pinned" issue query filter. The SQL method also guards the feature
  # switch because a saved query keeps the filter after the feature is
  # turned off (available_filters does not prune stored filters).
  module IssueQueryPinnedFilter
    def initialize_available_filters
      super
      return unless PinnedIssues.enabled? && User.current.logged?

      add_available_filter 'friendly_pinned',
                           type: :list,
                           name: l(:field_friendly_pinned),
                           values: [[l(:general_text_yes), '1'], [l(:general_text_no), '0']]
    end

    def sql_for_friendly_pinned_field(_field, operator, value)
      return nil unless PinnedIssues.enabled? && User.current.logged?

      values = Array(value).map(&:to_s)
      yes = values.include?('1')
      no = values.include?('0')
      yes, no = no, yes if operator == '!'
      return nil if yes == no

      ids = PinnedIssues.raw_ids(User.current)
      column = "#{Issue.table_name}.id"
      if yes
        ids.empty? ? '1=0' : "#{column} IN (#{ids.map(&:to_i).join(',')})"
      else
        ids.empty? ? '1=1' : "#{column} NOT IN (#{ids.map(&:to_i).join(',')})"
      end
    end
  end
end
