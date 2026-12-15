# frozen_string_literal: true

# Server-side content for the theme's issue-detail drawer. Runs under the
# normal Redmine session and authorization; no REST API, no CSRF bypass.
# Renders its OWN curated partial from the Issue model API (never core view
# partials), so it stays decoupled from core markup across Redmine versions.
class FriendlyIssueDrawersController < ApplicationController
  include FriendlySessionOnlyEndpoint
  helper :friendly_inline_edit

  before_action :require_login
  before_action :feature_enabled
  before_action :find_issue

  # GET /friendly/issue_drawer/:id
  def show
    @journals = @issue.visible_journals_with_index.select { |j| j.notes.present? }
    load_checklist
    render partial: 'panel', layout: false
  end

  # POST /friendly/issue_drawer/:id/checklist/:item_id/toggle
  def toggle_checklist_item
    source = RedmineFriendlySupport::ChecklistSource
    item = source.find_item(@issue, params[:item_id])
    return render_404 unless item
    return render_403 unless source.can_toggle?(item, User.current)
    source.toggle(item, User.current)
    load_checklist
    render partial: 'checklist', layout: false
  rescue RedmineFriendlySupport::ChecklistSource::Forbidden
    render_403
  end

  # POST /friendly/issue_drawer/:id/checklist
  def add_checklist_items
    source = RedmineFriendlySupport::ChecklistSource
    return render_403 unless source.can_add?(@issue, User.current)
    text = params[:text]
    return render(plain: l(:error_friendly_checklist_empty), status: 422) unless text.is_a?(String) && text.strip.present?

    source.add(@issue, User.current, text)
    load_checklist
    render partial: 'checklist', layout: false
  rescue RedmineFriendlySupport::ChecklistSource::Forbidden
    render_403
  rescue RedmineFriendlySupport::ChecklistSource::Invalid => e
    render plain: e.message, status: 422
  end

  # PATCH /friendly/issue_drawer/:id/checklist/:item_id
  def update_checklist_item
    edit_checklist { |source| source.rename(@issue, User.current, params[:item_id], params[:subject]) }
  end

  # DELETE /friendly/issue_drawer/:id/checklist/:item_id
  def destroy_checklist_item
    edit_checklist { |source| source.destroy(@issue, User.current, params[:item_id]) }
  end

  # POST /friendly/issue_drawer/:id/checklist/reorder
  def reorder_checklist
    edit_checklist { |source| source.reorder(@issue, User.current, params[:ids]) }
  end

  private

  def edit_checklist
    source = RedmineFriendlySupport::ChecklistSource
    return render_403 unless source.can_edit?(@issue, User.current)

    yield source
    load_checklist
    render partial: 'checklist', layout: false
  rescue RedmineFriendlySupport::ChecklistSource::Forbidden
    render_403
  rescue ActiveRecord::RecordNotFound
    render_404
  rescue RedmineFriendlySupport::ChecklistSource::Invalid => e
    render plain: e.message, status: 422
  end

  def load_checklist
    source = RedmineFriendlySupport::ChecklistSource
    @checklist = source.items_for(@issue)
    @checklist_can_add = source.can_add?(@issue, User.current)
  end

  def feature_enabled
    render_403 unless RedmineFriendlySupport.drawer_panel?
  end

  # Numeric id only (Issue is found by id, unlike Project which also accepts a
  # slug). Issue.find RAISES RecordNotFound -- it never returns nil. Visibility
  # (default subject: User.current) collapses "no access" into a plain 404.
  def find_issue
    @issue = Issue.find(params[:id])
    render_404 unless @issue.visible?
  rescue ActiveRecord::RecordNotFound
    render_404
  end
end
