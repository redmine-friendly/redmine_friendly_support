# frozen_string_literal: true

# Server-side backing for the theme's quick-create popup. Everything runs under
# the normal Redmine session and authorization; no REST API, no CSRF bypass.
class FriendlyQuickIssuesController < ApplicationController
  include FriendlySessionOnlyEndpoint
  before_action :require_login
  before_action :feature_enabled

  # GET /friendly/quick_issue/bootstrap
  def bootstrap
    project = find_addable_project(params[:project_id])
    render json: {
      projects: addable_projects.map { |p| { id: p.id, name: p.name } },
      trackers: project ? target_trackers(project).map { |t| { id: t.id, name: t.name } } : [],
      assignable_users: project ? assignable_users_for(project).map { |u| { id: u.id, name: u.name } } : [],
      defaults: project ? { tracker_id: target_trackers(project).first&.id,
                            priority_id: IssuePriority.default&.id } : {},
      selected_project_id: project&.id,
      checklist_editable: RedmineFriendlySupport::ChecklistSource.can_add_on_create?(project)
    }
  end

  # POST /friendly/quick_issue
  def create
    project = find_visible_project(params[:project_id])
    return render_404 unless project
    return render_403 unless User.current.allowed_to?(:add_issues, project)

    # Normalize the input ONCE, from the same nested-or-flat source
    # safe_attributes= will receive, and run the legitimacy checks against
    # THAT normalized hash. Checking the flat params directly here would let
    # a request that sends tracker_id/assigned_to_id nested under
    # issue[...] (and omits the flat key) skip these guards entirely while
    # still reaching safe_attributes= via safe_issue_params.
    issue_params = safe_issue_params
    return render_checklist_too_long if checklist_too_long?(checklist_text_param)

    if issue_params[:tracker_id].present? &&
       target_trackers(project).none? { |t| t.id.to_s == issue_params[:tracker_id].to_s }
      return render json: { ok: false,
                             field_errors: { 'tracker_id' => ['Invalid tracker for this project'] } },
                    status: 422
    end
    if issue_params[:assigned_to_id].present? &&
       assignable_users_for(project).none? { |u| u.id.to_s == issue_params[:assigned_to_id].to_s }
      return render json: { ok: false,
                             field_errors: { 'assigned_to_id' => ['Invalid assignee for this project'] } },
                    status: 422
    end

    issue = Issue.new(project: project, author: User.current)
    issue.safe_attributes = issue_params
    # Run the same pre-save hook core runs, so other plugins (e.g. default due
    # date) still apply to quick-created issues. See Task 5.
    Redmine::Hook.call_hook(:controller_issues_new_before_save,
                            params: params, issue: issue, request: request)

    if issue.save
      render json: { ok: true, id: issue.id, issue_url: issue_url(issue) }
    else
      render json: { ok: false,
                     field_errors: field_errors(issue),
                     form_errors: base_errors(issue) },
             status: 422
    end
  end

  # POST /friendly/quick_issue/draft
  # Stash the popup's current fields (incl. description, which must never go in a
  # URL) in the session, then hand back the full-form URL to redirect to.
  def draft
    project = find_visible_project(params[:project_id])
    return render_404 unless project
    return render_403 unless User.current.allowed_to?(:add_issues, project)
    return render_checklist_too_long if checklist_too_long?(params[:checklist_text])

    session[:friendly_quick_issue_draft] = {
      'project_id' => project.id,
      'subject' => params[:subject].to_s,
      'tracker_id' => params[:tracker_id],
      'assigned_to_id' => params[:assigned_to_id],
      'priority_id' => params[:priority_id],
      'description' => params[:description].to_s,
      'checklist_text' => params[:checklist_text].is_a?(String) ? params[:checklist_text] : '',
      'recurrence' => recurrence_draft_param
    }
    render json: { redirect_url: new_project_issue_path(project) }
  end

  private

  def recurrence_draft_param
    raw = params[:friendly_recurrence]
    return nil unless raw.is_a?(ActionController::Parameters)

    raw.permit(:mode, :every, :unit).to_h.transform_values(&:to_s).presence
  end

  def checklist_text_param
    raw = params[:friendly_checklist]
    raw.respond_to?(:key?) ? raw[:text] : nil
  end

  def checklist_too_long?(text)
    RedmineFriendlySupport::ChecklistSource.text_too_long?(text)
  end

  def render_checklist_too_long
    message = l(:error_friendly_checklist_too_long, max: RedmineFriendlySupport::ChecklistSource::MAX_TEXT)
    render json: { ok: false, field_errors: { 'friendly_checklist' => [message] } }, status: 422
  end

  # Both the popup and the inline add-task row post through these same
  # endpoints, so either feature being on is enough to keep them live (the
  # master switch still gates both via RedmineFriendlySupport.feature?).
  def feature_enabled
    render_403 unless RedmineFriendlySupport.feature?('quick_issue_popup') ||
                       RedmineFriendlySupport.feature?('quick_issue_inline_row')
  end

  # Projects the current user may add issues to (visible + :add_issues).
  def addable_projects
    Project.visible.where(id: Project.allowed_to(User.current, :add_issues).select(:id)).sorted
  end

  # Resolves a project param that may be either a numeric id OR a Redmine
  # identifier (slug) -- Project.find accepts both natively -- scoped to
  # visibility, WITHOUT ever raising on bad/array input.
  #
  # The popup's contextProjectId() reads body.project-<slug> and sends the
  # textual identifier (e.g. "ecookbook") as project_id on the first
  # bootstrap call, but Project.visible.find(...) is find-by-PRIMARY-KEY
  # only -- on PostgreSQL a non-numeric id raises ActiveRecord::StatementInvalid
  # (invalid integer) -> HTTP 500. .to_s rejects Array params (e.g.
  # project_id[]=1&project_id[]=2) and the rescue turns "not found" /
  # "invalid" into a plain nil instead of a raised exception.
  def find_visible_project(pid)
    return nil if pid.blank?
    project = Project.find(pid.to_s) rescue nil
    return nil unless project && project.visible?
    project
  end

  # Same resolution as find_visible_project, additionally scoped to
  # :add_issues. Used where "not addable" and "not found" are handled
  # identically by the caller (bootstrap: a nil project just yields empty
  # trackers/users/defaults, never an error).
  def find_addable_project(pid)
    project = find_visible_project(pid)
    return nil unless project && User.current.allowed_to?(:add_issues, project)
    project
  end

  def target_trackers(project)
    Issue.allowed_target_trackers(project)
  end

  # The assignable users for the popup, computed EXACTLY the way the full
  # new-issue form computes them (app/views/issues/_attributes.html.erb uses
  # @issue.assignable_users, and Redmine builds that @issue with the current
  # user as author). Issue#assignable_users adds the author on top of
  # project.assignable_users, which is how the full form is able to offer
  # "assign to me" even for a user who is not themselves an assignable
  # project member. Using project.assignable_users directly here (as before)
  # left the popup's list -- and the create action's assignee-legitimacy
  # guard, below -- out of step with the full form. (draft has no such guard:
  # it stashes params unvalidated and lets the full form re-validate on
  # submit, which already uses this same author-inclusive set.)
  def assignable_users_for(project)
    Issue.new(project: project, author: User.current).assignable_users
  end

  # Permit only the fields the quick-create popup is allowed to set. Accepts
  # either a nested params[:issue] => {...} shape or the flat top-level
  # params the popup posts today; safe_attributes= enforces workflow and
  # field-visibility rules on top of this whitelist.
  def safe_issue_params
    source = params[:issue].is_a?(ActionController::Parameters) ? params[:issue] : params
    source.permit(:subject, :tracker_id, :assigned_to_id, :priority_id, :description)
  end

  # attribute-scoped messages (shown next to the field)
  def field_errors(issue)
    issue.errors.messages.each_with_object({}) do |(attr, msgs), acc|
      next if attr == :base
      key = attr.to_s.start_with?('friendly_checklist') ? 'friendly_checklist' : attr.to_s
      acc[key] = (acc[key] || []) + msgs
    end
  end

  # base / whole-form messages (trigger escalation to the full form)
  def base_errors(issue)
    issue.errors.messages[:base] || []
  end
end
