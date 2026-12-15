# frozen_string_literal: true

module RedmineFriendlySupport
  module IssuesControllerPatch
    # Core's own before_action (build_new_issue_from_params) already built
    # @issue by the time this action body runs. Core's #new then renders
    # synchronously inside its respond_to block, so the overlay MUST happen
    # before we call super -- adjusting @issue after super is too late, the
    # response is already rendered. Consume the draft (delete from session)
    # either way, so a reload always starts clean.
    def new
      draft = session.delete(:friendly_quick_issue_draft)
      if draft && @issue && @issue.new_record? &&
         draft['project_id'].to_s == @issue.project&.id.to_s
        # Drop blank values before overlaying: a missing/blank field in the
        # draft (e.g. priority_id never set in the popup) must not wipe out
        # a core default the full form already applied to @issue.
        attrs = draft.slice(
          'subject', 'tracker_id', 'assigned_to_id', 'priority_id', 'description'
        ).reject { |_k, v| v.blank? }
        @issue.safe_attributes = attrs
        if draft['checklist_text'].present? && !params.key?(:friendly_checklist)
          params[:friendly_checklist] = { text: draft['checklist_text'] }
        end
        if draft['recurrence'].is_a?(Hash) && !params.key?(:friendly_recurrence)
          params[:friendly_recurrence] = draft['recurrence']
        end
      end
      super
    end
  end
end
