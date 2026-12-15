# frozen_string_literal: true

module RedmineFriendlySupport
  # The single seam between the drawer and whatever provides checklists.
  # Two backends, chosen at call time:
  #   * redmine_friendly_checklists (in-house) when installed AND enabled;
  #   * RedmineUP Checklists (top-level ::Checklist) as the fallback, so PROD
  #     keeps working until the in-house plugin is switched on there.
  #
  # Both backends store non-checkable "section" header rows (is_section) among
  # real items. find_item (toggle) never returns them. items_for lists them
  # only for the in-house backend, flagged section: true, so the drawer can
  # show headers and send a full order list; they never count as done/total.
  #
  # Toggle permission is evaluated PER ITEM (the in-house plugin also lets an
  # item's assignee tick it), so items_for carries a :togglable flag.
  module ChecklistSource
    class Forbidden < StandardError; end
    class Invalid < StandardError; end

    # Raw multi-line text accepted from the popup / drawer before parsing.
    MAX_TEXT = 20_000

    module_function

    def friendly?
      defined?(::FriendlyChecklists).present? && ::FriendlyChecklists.enabled?
    end

    def legacy?
      !friendly? && defined?(::Checklist).present?
    end

    def available?
      friendly? || legacy?
    end

    # Read-only, minimal view: [{ id:, subject:, checked:, togglable: }] ;
    # [] when absent or (in-house backend) not visible to the user.
    def items_for(issue, user = User.current)
      if friendly?
        return [] unless ::FriendlyChecklists::Policy.can_view?(user, issue)
        issue.friendly_checklist_items.order(:position, :id).map do |c|
          entry(c, !c.is_section && ::FriendlyChecklists::Policy.can_toggle?(user, c)).merge(section: !!c.is_section)
        end
      elsif legacy?
        editable = user.allowed_to?(:edit_issues, issue.project)
        legacy_scope(issue).order(:position).map { |c| entry(c, editable) }
      else
        []
      end
    end

    # Whether user may toggle this (already scoped) item.
    def can_toggle?(item, user)
      if friendly?
        ::FriendlyChecklists::Policy.can_toggle?(user, item)
      else
        legacy? && user.allowed_to?(:edit_issues, item.issue.project)
      end
    end

    # SCOPED lookup: the item ONLY if it belongs to issue and is a real
    # (non-section) item, else nil. This is the IDOR guard for the toggle
    # route's arbitrary :item_id.
    def find_item(issue, item_id)
      if friendly?
        issue.friendly_checklist_items.items.find_by(id: item_id)
      elsif legacy?
        legacy_scope(issue).find_by(id: item_id)
      end
    end

    # Flip done/not-done on an already-scoped item. The in-house backend goes
    # through its public API (history + issue lock_version) and re-checks
    # authorization itself; its NotAuthorized surfaces as Forbidden.
    def toggle(item, user)
      return item.update(is_done: !item.is_done) unless friendly?

      begin
        ::FriendlyChecklists.toggle!(item, user, done: !item.is_done)
      rescue ::FriendlyChecklists::NotAuthorized
        raise Forbidden
      end
    end

    # Adding is in-house backend only; the RedmineUP fallback stays
    # read/toggle.
    def can_add?(issue, user = User.current)
      friendly? && ::FriendlyChecklists::Policy.can_edit?(user, issue)
    end

    # Whether a NEW issue in project would accept checklist text (the same
    # rule the checklist plugin's own new-issue editor uses).
    def can_add_on_create?(project, user = User.current)
      return false unless friendly? && project

      ::FriendlyChecklists::FormItems.editable?(Issue.new(project: project, author: user), user)
    end

    def can_edit?(issue, user = User.current)
      can_add?(issue, user)
    end

    def rename(issue, user, item_id, subject)
      raise Invalid, I18n.t(:error_friendly_checklist_blank_subject) if subject.to_s.strip.empty?

      guard(issue, user) { ::FriendlyChecklists.update_item!(any_item!(issue, item_id), user, 'subject' => subject.to_s) }
    end

    def destroy(issue, user, item_id)
      guard(issue, user) { ::FriendlyChecklists.destroy_item!(any_item!(issue, item_id), user) }
    end

    def reorder(issue, user, ids)
      guard(issue, user) { ::FriendlyChecklists.reorder!(issue, user, Array(ids)) }
    end

    def text_too_long?(text)
      text.to_s.length > MAX_TEXT
    end

    # Parse one-line-per-item text (`# x` = section) and append through the
    # in-house public API (auth, limits, history). Every refusal surfaces as
    # Forbidden or Invalid(message).
    def add(issue, user, text)
      raise Forbidden unless can_add?(issue, user)
      raise Invalid, I18n.t(:error_friendly_checklist_too_long, max: MAX_TEXT) if text_too_long?(text)

      ::FriendlyChecklists.add_items!(issue: issue, user: user,
                                      items: ::FriendlyChecklists::TextParser.parse(text.to_s))
    rescue ::FriendlyChecklists::NotAuthorized
      raise Forbidden
    rescue ::FriendlyChecklists::LimitExceeded => e
      key = e.scope == :request ? :fcl_error_too_many_at_once : :fcl_error_too_many
      raise Invalid, (e.limit ? I18n.t(key, count: e.limit) : e.message)
    rescue ::FriendlyChecklists::Invalid => e
      raise Invalid, (e.key ? I18n.t(e.key, **e.args) : e.message)
    rescue ActiveRecord::RecordInvalid => e
      raise Invalid, e.record.errors.full_messages.join(', ')
    end

    def any_item!(issue, item_id)
      issue.friendly_checklist_items.find_by(id: item_id) || raise(ActiveRecord::RecordNotFound)
    end

    def guard(issue, user)
      raise Forbidden unless can_edit?(issue, user)

      yield
    rescue ::FriendlyChecklists::NotAuthorized
      raise Forbidden
    rescue ::FriendlyChecklists::Invalid => e
      raise Invalid, (e.key ? I18n.t(e.key, **e.args) : e.message)
    rescue ActiveRecord::RecordInvalid => e
      raise Invalid, e.record.errors.full_messages.join(', ')
    end

    def entry(item, togglable)
      { id: item.id, subject: item.subject, checked: !!item.is_done, togglable: !!togglable }
    end

    def legacy_scope(issue)
      ::Checklist.where(issue_id: issue.id).where(is_section: [false, nil])
    end
  end
end
