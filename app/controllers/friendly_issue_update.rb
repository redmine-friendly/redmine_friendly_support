# frozen_string_literal: true

# Shared save path for the plugin's single-issue JSON endpoints (calendar
# drag, inline edit). Mirrors core IssuesController#update: edit hooks run
# inside one transaction, a failed save rolls back.
module FriendlyIssueUpdate
  private

  def find_issue
    @issue = Issue.find_by(id: params[:id])
    issue_not_found unless @issue&.visible?
  end

  def issue_not_found
    render_404
  end

  def save_issue
    saved = false
    Issue.transaction do
      call_hook(:controller_issues_edit_before_save,
                { params: params, issue: @issue, journal: @issue.current_journal })
      raise ActiveRecord::Rollback unless @issue.save

      call_hook(:controller_issues_edit_after_save,
                { params: params, issue: @issue, journal: @issue.current_journal })
      saved = true
    end
    saved
  end

  def render_errors(messages, status, code: nil, **extra)
    body = { errors: messages }
    body[:code] = code if code
    render json: body.merge(extra), status: status
  end
end
