# frozen_string_literal: true

module FriendlyInlineEditHelper
  FIELD_LABELS = { 'status_id' => :field_status, 'subject' => :field_subject,
                   'assigned_to_id' => :field_assigned_to, 'due_date' => :field_due_date,
                   'description' => :field_description }.freeze

  def friendly_inline_attrs(issue, field)
    return {} unless RedmineFriendlySupport.inline_edit? && User.current.logged?
    return {} unless RedmineFriendlySupport::InlineFields.editable?(issue, User.current, field)

    attrs = { 'data-rf-field' => field, 'tabindex' => '0', 'role' => 'button',
              'aria-label' => l(:label_friendly_inline_edit_edit, field: l(FIELD_LABELS[field])) }
    attrs['data-rf-mode'] = friendly_description_mode(issue) if field == 'description'
    attrs
  end

  def friendly_description_mode(issue)
    RedmineFriendlySupport::DescriptionHtml.mode(Setting.text_formatting, issue.description)
  end

  def friendly_drawer_field(issue, field)
    render partial: "friendly_issue_drawers/field_#{field}", locals: { issue: issue }
  end

  def friendly_inline_detail_fragments(issue, journal)
    {
      attributes: friendly_detail_partial('detail_attributes', issue: issue),
      subject: render_issue_subject_with_tree(issue).to_s,
      sticky_subject: h(issue.subject),
      description: issue.description? ? friendly_detail_partial('detail_description', issue: issue) : nil,
      full_width_cf: friendly_detail_partial('detail_full_width_cf', issue: issue),
      issue_classes: issue.css_classes,
      editable: RedmineFriendlySupport::InlineFields.editable_fields(issue, User.current),
      badge: issue_status_type_badge(issue.status).to_s,
      avatars: friendly_detail_avatars(issue),
      journal: journal ? friendly_detail_partial('detail_journal', issue: issue, journal: journal) : nil,
      form: issue.attributes_editable? ? render(partial: 'issues/form', formats: [:html]).to_s : nil
    }
  end

  def friendly_detail_partial(name, locals)
    render(partial: "friendly_inline_edits/#{name}", formats: [:html], locals: locals).to_s
  end

  def friendly_detail_avatars(issue)
    avatars = [author_avatar(issue.author, size: '50')]
    avatars << assignee_avatar(issue.assigned_to, size: '22', class: 'avatar-child') if issue.assigned_to
    safe_join(avatars.compact, "\n").to_s
  end
end
