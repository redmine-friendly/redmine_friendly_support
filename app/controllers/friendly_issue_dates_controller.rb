# frozen_string_literal: true

# Moves an issue's start and/or due date from the theme calendar (drag and
# drop). Same authorization and save path as core IssuesController#update,
# limited to the two date fields: Issue#safe_attribute_names decides what the
# user may change (edit permission, workflow read-only fields, dates derived
# from subtasks), a journal is written and the core edit hooks run, so other
# plugins and notifications see an ordinary edit. JSON in, JSON out; normal
# session + CSRF token, no REST API key.
class FriendlyIssueDatesController < ApplicationController
  include FriendlyIssueUpdate
  include FriendlySessionOnlyEndpoint

  FIELDS = %w[start_date due_date].freeze

  before_action :require_login
  before_action :feature_enabled
  before_action :find_issue

  # PATCH /friendly/issues/:id/dates
  #   issue[start_date], issue[due_date], issue[lock_version] (optional)
  def update
    attrs = params.fetch(:issue, {}).permit(*FIELDS).to_h
    return render_errors([l(:error_friendly_calendar_drag_nothing)], :unprocessable_entity) if attrs.empty?
    unless (attrs.keys - @issue.safe_attribute_names(User.current)).empty?
      return render_errors([l(:error_friendly_calendar_drag_forbidden)], :forbidden)
    end

    @issue.init_journal(User.current)
    @issue.safe_attributes = attrs
    # Optimistic locking: the calendar sends the version it rendered, so an
    # edit made elsewhere in the meantime raises StaleObjectError (409)
    # instead of being silently overwritten.
    version = params.dig(:issue, :lock_version)
    @issue.lock_version = version.to_i if version.present?
    if save_issue
      render json: { id: @issue.id, start_date: @issue.start_date&.iso8601,
                     due_date: @issue.due_date&.iso8601, lock_version: @issue.lock_version }
    else
      render_errors(@issue.errors.full_messages, :unprocessable_entity)
    end
  rescue ActiveRecord::StaleObjectError
    render_errors([l(:notice_issue_update_conflict)], :conflict)
  end

  private

  def feature_enabled
    render_403 unless RedmineFriendlySupport.feature?('calendar_drag')
  end
end
