# frozen_string_literal: true

module RedmineFriendlySupport
  # Adapted from redmine_default_due_date: the controller hook is shared by
  # the full form, REST creation and Friendly quick creation on Redmine 6.
  class DefaultDueDateHook < Redmine::Hook::Listener
    DEFAULT_DAYS = 7
    MAX_DAYS = 3650

    def controller_issues_new_before_save(context = {})
      issue = context[:issue]
      return unless issue && issue.new_record?
      return unless RedmineFriendlySupport.feature?('default_due_date')
      # Preserve explicit values, including invalid input so core validation
      # can report it instead of silently replacing it with a valid date.
      return if issue.due_date.present? || issue.due_date_before_type_cast.present?

      issue.due_date = (issue.start_date || Date.current) + offset_days
    end

    private

    def offset_days
      raw = Setting.plugin_redmine_friendly_support['default_due_date_days'].to_s
      days = raw.match?(/\A[0-9]{1,4}\z/) ? raw.to_i : 0
      (1..MAX_DAYS).cover?(days) ? days : DEFAULT_DAYS
    end
  end
end
