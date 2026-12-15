# frozen_string_literal: true

# Inline editing of one issue field from the issue list (double-click a
# cell). GET returns what the editor needs (current value, workflow-allowed
# options, fresh lock_version, current cell HTML); PATCH saves through the
# same path as the issue form (safe_attributes, journal, edit hooks,
# optimistic locking). JSON only; every error carries { code, errors } so
# the client can tell them from core's empty 403/422 (expired session, CSRF).
class FriendlyInlineEditsController < ApplicationController
  include FriendlyIssueUpdate
  include FriendlySessionOnlyEndpoint

  COLUMNS = { 'subject' => :subject, 'status_id' => :status,
              'assigned_to_id' => :assigned_to, 'due_date' => :due_date,
              'description' => :description, 'priority_id' => :priority, 'done_ratio' => :done_ratio,
              'start_date' => :start_date, 'fixed_version_id' => :fixed_version,
              'category_id' => :category }.freeze
  OPTION_FIELDS = %w[priority_id done_ratio fixed_version_id category_id].freeze
  CONTEXTS = %w[list drawer detail].freeze
  LOCK_VERSION = /\A\d{1,9}\z/
  CORE_CF_ID = /\Aissue_custom_field_values_/
  DATE_VALUE = /\A(\d{4})-\d{2}-\d{2}\z/

  helper :queries
  helper :custom_fields
  helper :journals
  helper :projects
  helper :issue_relations
  helper :watchers
  helper :attachments
  helper :repositories
  helper :timelog
  helper :issues
  helper :friendly_inline_edit

  # Relative partials rendered by core issue views and other plugins' hooks
  # (detail fragments) resolve under issues/ as in IssuesController.
  def self.local_prefixes
    [controller_path, 'issues']
  end
  private_class_method :local_prefixes

  before_action :require_login
  before_action :feature_enabled
  before_action :find_field
  before_action :find_context
  before_action :find_issue
  before_action :find_custom_value

  # GET /friendly/issues/:id/inline/:field
  def show
    unless editable_field?(@issue)
      return render json: { field: @field, editable: false, reason: l(:label_friendly_inline_edit_readonly),
                            lock_version: @issue.lock_version }.merge(context_payload(@issue))
    end

    body = { field: @field, editable: true, value: field_value(@issue), lock_version: @issue.lock_version,
             required: required?(@issue) }
    body.merge!(description_input(@issue)) if @field == 'description'
    body.merge!(custom_field_input(@custom_value)) if @custom_value
    options = options_for(@issue)
    body[:options] = options if options
    render json: body.merge(context_payload(@issue))
  end

  # PATCH /friendly/issues/:id/inline/:field
  #   issue[<field>] or issue[custom_field_values][<id>], issue[lock_version] (required)
  def update
    attrs = params[:issue].is_a?(ActionController::Parameters) ? params[:issue] : nil
    lock = attrs && attrs[:lock_version].is_a?(String) ? attrs[:lock_version] : ''
    unless LOCK_VERSION.match?(lock)
      return render_errors([l(:error_friendly_inline_edit_lock_version)], :unprocessable_entity, code: 'lock_version')
    end
    unless editable_field?(@issue)
      return render_errors([l(:error_friendly_inline_edit_forbidden)], :forbidden, code: 'forbidden')
    end

    raw = @custom_value ? custom_field_param(attrs) : attrs[@field]
    unless @custom_value ? !raw.nil? : raw.is_a?(String) && allowed_value?(@issue, raw)
      return render_errors([l(:error_friendly_inline_edit_value)], :unprocessable_entity, code: 'value')
    end

    if @field == 'description'
      raise ActiveRecord::StaleObjectError.new(@issue, 'update') if lock.to_i != @issue.lock_version

      raw = @context == 'detail' ? detail_description(raw) : prepared_description(@issue, raw)
      return if performed?
    end

    @issue.init_journal(User.current)
    @issue.safe_attributes = if @custom_value
                               { 'custom_field_values' => { @custom_value.custom_field.id.to_s => raw } }
                             else
                               { @field => raw }
                             end
    unless value_applied?(@issue, raw)
      return render_errors([l(:error_friendly_inline_edit_value)], :unprocessable_entity, code: 'value')
    end
    save_editor_attachments(@issue) if @field == 'description' && @context == 'detail'

    @issue.lock_version = lock.to_i
    if save_issue
      journal = @issue.current_journal
      render json: { value: field_value(@issue), row_classes: @issue.css_classes,
                     lock_version: @issue.lock_version }.merge(context_payload(@issue, journal, reload: true))
    else
      render_errors(@issue.errors.full_messages, :unprocessable_entity,
                    code: 'validation', open_issue: @field == 'status_id')
    end
  rescue ActiveRecord::StaleObjectError
    fresh = Issue.find_by(id: @issue.id)
    return issue_not_found unless fresh&.visible?

    render_errors([l(:notice_issue_update_conflict)], :conflict, code: 'conflict',
                  value: field_value(fresh), row_classes: fresh.css_classes, lock_version: fresh.lock_version,
                  **context_payload(fresh))
  end

  private

  def find_context
    @context = params[:context].to_s.presence || 'drawer'
    return if CONTEXTS.include?(@context)

    render_errors([l(:error_friendly_inline_edit_value)], :unprocessable_entity, code: 'value')
  end

  # GET in context=detail carries an empty detail object; the fragments are
  # only needed after a save (200) or a conflict (409).
  def context_payload(issue, journal = nil, reload: false)
    case @context
    when 'list' then { html: cell_html(issue) }
    when 'detail' then { detail: request.get? ? {} : detail_payload(issue, journal, reload) }
    else { html: cell_html(issue) }.merge(drawer_payload(issue))
    end
  end

  # The change is already committed here: a failing third-party hook or
  # partial must not turn the saved edit into an error response.
  def detail_payload(issue, journal, reload)
    fresh = reload ? Issue.find(issue.id) : issue
    journal = fresh.visible_journals_with_index.detect { |j| j.id == journal.id } if journal&.persisted?
    journal = nil unless journal.is_a?(Journal) && journal.indice
    @issue = fresh
    @project = fresh.project
    @allowed_statuses = fresh.new_statuses_allowed_to(User.current)
    @priorities = IssuePriority.active
    with_html_formats { view_context.friendly_inline_detail_fragments(fresh, journal) }
  rescue StandardError => e
    Rails.logger.error("friendly inline edit detail fragments failed: #{e.class}: #{e.message}\n" \
                       "#{Array(e.backtrace&.first(10)).join("\n")}")
    nil
  end

  # Hooks of other plugins call render_to_string without formats; under
  # IssuesController#show they inherit html, here they would inherit json.
  def with_html_formats
    old = lookup_context.formats
    lookup_context.formats = [:html]
    yield
  ensure
    lookup_context.formats = old
  end

  def drawer_payload(issue)
    return {} unless RedmineFriendlySupport::InlineFields::FIELDS.include?(@field)

    fields = RedmineFriendlySupport::InlineFields::FIELDS.index_with do |f|
      render_to_string(partial: "friendly_issue_drawers/field_#{f}", formats: [:html], locals: { issue: issue })
    end
    { drawer_html: fields[@field], drawer_fields: fields }
  end

  def feature_enabled
    return if RedmineFriendlySupport.inline_edit?

    render_errors([l(:error_friendly_inline_edit_disabled)], :forbidden, code: 'disabled')
  end

  def find_field
    @field = params[:field].to_s
    render_errors([l(:error_friendly_inline_edit_not_found)], :not_found, code: 'not_found') unless
      RedmineFriendlySupport::InlineFields.field?(@field)
  end

  def find_custom_value
    return unless RedmineFriendlySupport::InlineFields::CF.match?(@field)

    @custom_value = RedmineFriendlySupport::InlineFields.custom_value(@issue, @field)
    issue_not_found unless @custom_value&.custom_field&.visible_by?(@issue.project, User.current)
  end

  def custom_field_param(attrs)
    values = attrs[:custom_field_values]
    return nil unless values.is_a?(ActionController::Parameters)

    raw = values[@custom_value.custom_field.id.to_s]
    return raw if raw.is_a?(String)
    return nil unless raw.is_a?(Array) && @custom_value.custom_field.multiple?

    raw.all?(String) ? raw : nil
  end

  def editor_custom_field?(cf)
    cf.field_format == 'text' && cf.full_text_formatting?
  end

  def prefixed_ids(html)
    fragment = Nokogiri::HTML5.fragment(html)
    fragment.css('[id]').each { |n| n['id'] = n['id'].sub(CORE_CF_ID, 'rf_ie_cf_') }
    fragment.css('[for]').each { |n| n['for'] = n['for'].sub(CORE_CF_ID, 'rf_ie_cf_') }
    fragment.css('script').each { |n| n.content = n.content.gsub('issue_custom_field_values_', 'rf_ie_cf_') }
    fragment.to_html
  end

  def custom_field_input(custom_value)
    cf = custom_value.custom_field
    if editor_custom_field?(cf)
      dom_id = "rf_ie_cf_#{cf.id}"
      textarea = view_context.text_area_tag("issue[custom_field_values][#{cf.id}]", custom_value.value.to_s,
                                            id: dom_id, class: 'wiki-edit', rows: 10)
      return { input_kind: 'editor', input_html: textarea + view_context.wikitoolbar_for(dom_id) }
    end

    block = cf.field_format == 'text' || (cf.multiple? && cf.edit_tag_style.to_s != 'check_box')
    { input_kind: block ? 'block' : 'inline', input_html: prefixed_ids(view_context.custom_field_tag(:issue, custom_value).to_s) }
  end

  def custom_values_of(value)
    Array(value).map(&:to_s).reject(&:empty?).uniq.sort
  end

  def issue_not_found
    render_errors([l(:error_friendly_inline_edit_not_found)], :not_found, code: 'not_found')
  end

  def editable_field?(issue)
    return false unless RedmineFriendlySupport::InlineFields.editable?(issue, User.current, @field)
    return true unless @custom_value && @context == 'list'

    !editor_custom_field?(@custom_value.custom_field)
  end

  def required?(issue)
    RedmineFriendlySupport::InlineFields.required?(issue, User.current, @field)
  end

  def field_value(issue)
    if @custom_value
      value = RedmineFriendlySupport::InlineFields.custom_value(issue, @field)&.value
      return @custom_value.custom_field.multiple? ? custom_values_of(value) : value
    end

    case @field
    when 'due_date' then issue.due_date&.iso8601
    when 'start_date' then issue.start_date&.iso8601
    when 'description' then issue.description.to_s
    else issue.send(@field)
    end
  end

  def cell_html(issue)
    name = @custom_value ? :"cf_#{@custom_value.custom_field.id}" : COLUMNS[@field]
    column = IssueQuery.new.available_columns.detect { |c| c.name == name }
    return view_context.column_content(column, issue).to_s if column

    value = RedmineFriendlySupport::InlineFields.custom_value(issue, @field)
    value ? view_context.show_value(value).to_s : ''
  end

  def allowed_value?(issue, raw)
    case @field
    when 'status_id'
      issue.new_statuses_allowed_to(User.current).any? { |s| s.id.to_s == raw }
    when 'assigned_to_id'
      raw.empty? ? !required?(issue) : issue.assignable_users.any? { |u| u.id.to_s == raw }
    when 'due_date', 'start_date'
      year = DATE_VALUE.match(raw)&.[](1)&.to_i
      raw.empty? || (!year.nil? && year.between?(1900, 9999) && !(Date.iso8601(raw) rescue nil).nil?)
    when *OPTION_FIELDS
      options_for(issue).any? { |o| o[:value].to_s == raw }
    else
      true
    end
  end

  def description_input(issue)
    return { mode: description_mode(issue) } unless @context == 'detail'

    textarea = view_context.text_area_tag('issue[description]', issue.description.to_s,
                                          id: 'rf_ie_description', class: 'wiki-edit', rows: 10)
    { input_kind: 'editor', input_html: textarea + view_context.wikitoolbar_for('rf_ie_description'),
      attachments: issue.attachments_addable? }
  end

  def save_editor_attachments(issue)
    uploads = params[:attachments]
    return unless uploads.respond_to?(:to_unsafe_hash) && issue.attachments_addable?

    issue.save_attachments(uploads)
  end

  def detail_description(raw)
    return raw if raw.length <= RedmineFriendlySupport::DescriptionHtml::MAX_LENGTH

    render_errors([l(:error_friendly_inline_edit_value)], :unprocessable_entity, code: 'value')
    nil
  end

  def description_mode(issue)
    RedmineFriendlySupport::DescriptionHtml.mode(Setting.text_formatting, issue.description)
  end

  def prepared_description(issue, raw)
    dh = RedmineFriendlySupport::DescriptionHtml
    case description_mode(issue)
    when 'rich'
      dh.prepare(raw)
    when 'text'
      raise dh::Unsupported, 'length' if raw.length > dh::MAX_LENGTH

      raw
    else
      raise dh::Unsupported, 'full_form'
    end
  rescue RedmineFriendlySupport::DescriptionHtml::Unsupported
    render_errors([l(:error_friendly_inline_edit_unsupported_format)], :unprocessable_entity, code: 'value')
    nil
  end

  def value_applied?(issue, raw)
    if @custom_value
      value = RedmineFriendlySupport::InlineFields.custom_value(issue, @field)&.value
      return custom_values_of(value) == custom_values_of(raw) if @custom_value.custom_field.multiple?

      return value.to_s == raw
    end

    case @field
    when 'status_id' then issue.status_id.to_s == raw
    when 'assigned_to_id' then issue.assigned_to_id.to_s == raw
    when *OPTION_FIELDS then issue.public_send(@field).to_s == raw
    else true
    end
  end

  def options_for(issue)
    case @field
    when 'status_id'
      issue.new_statuses_allowed_to(User.current).map { |s| { value: s.id, label: s.name } }
    when 'assigned_to_id'
      users = issue.assignable_users
      options = []
      options << { value: nil, label: l(:label_friendly_inline_edit_unassigned) } unless required?(issue)
      options << { value: User.current.id, label: "<< #{l(:label_me)} >>" } if users.include?(User.current)
      users.each do |u|
        option = { value: u.id, label: u.name }
        option[:group] = true if u.is_a?(Group)
        options << option
      end
      options
    when 'priority_id'
      priorities = IssuePriority.active.to_a
      priorities.unshift(issue.priority) if issue.priority && !priorities.include?(issue.priority)
      priorities.map { |p| { value: p.id, label: p.name } }
    when 'done_ratio'
      values = (0..100).step(done_ratio_step).to_a
      values = (values + [issue.done_ratio]).uniq.sort
      values.map { |v| { value: v, label: "#{v} %" } }
    when 'fixed_version_id'
      options = blank_option(issue)
      issue.assignable_versions.each { |v| options << { value: v.id, label: view_context.format_version_name(v) } }
      options
    when 'category_id'
      options = blank_option(issue)
      issue.project.issue_categories.each { |c| options << { value: c.id, label: c.name } }
      options
    end
  end

  def blank_option(issue)
    required?(issue) ? [] : [{ value: nil, label: '' }]
  end

  def done_ratio_step
    step = Setting.issue_done_ratio_interval.to_i
    step.between?(1, 100) ? step : 10
  end
end
