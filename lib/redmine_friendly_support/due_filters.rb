# frozen_string_literal: true

module RedmineFriendlySupport
  # Shared "my issues by due date" filters used by the My Page stat tiles and
  # the due-list blocks, so counts and lists always agree.
  module DueFilters
    KEYS = %i[open overdue this_week next_week].freeze

    # A non-blank name is required: without it Query#valid? is false and
    # Query#statement silently drops ALL filters. Core My Page blocks also
    # render the name as the block heading.
    def self.base_query(name)
      query = IssueQuery.new(name: name, user: User.current)
      query.add_filter('assigned_to_id', '=', ['me'])
      query.add_filter('project.status', '=', [Project::STATUS_ACTIVE.to_s])
      query
    end

    def self.apply(query, key)
      query.add_filter('status_id', 'o')
      case key
      when :overdue
        query.add_filter('due_date', '<t-', ['1'])
      when :this_week
        query.add_filter('due_date', '><t+', [days_until_end_of_week.to_s])
      when :next_week
        query.add_filter('due_date', 'nw')
      end
      query
    end

    # Days from today to the last day of the current week (inclusive), using
    # the same start-of-week logic as core's 'w'/'nw' date operators.
    def self.days_until_end_of_week(today = User.current.today,
                                    first_day = I18n.t(:general_first_day_of_week).to_i)
      dow = today.cwday
      days_since_start = dow >= first_day ? dow - first_day : dow + 7 - first_day
      6 - days_since_start
    end
  end
end
