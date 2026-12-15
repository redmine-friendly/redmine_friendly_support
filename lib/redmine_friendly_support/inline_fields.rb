# frozen_string_literal: true

module RedmineFriendlySupport
  # Which issue fields the inline editors may change for a user. Shared by the
  # inline edit endpoint and the drawer partials so both decide the same way.
  module InlineFields
    FIELDS = %w[subject status_id assigned_to_id due_date description].freeze
    STANDARD = (FIELDS + %w[priority_id done_ratio start_date fixed_version_id category_id]).freeze
    CF = /\Acf_(\d+)\z/
    ALWAYS_REQUIRED = %w[subject status_id].freeze

    module_function

    def field?(name)
      STANDARD.include?(name) || CF.match?(name.to_s)
    end

    def custom_value(issue, field)
      id = CF.match(field.to_s)&.[](1)&.to_i
      return nil unless id

      issue.custom_field_values.detect { |v| v.custom_field.id == id }
    end

    def editable?(issue, user, field)
      return custom_field_editable?(issue, user, field) if CF.match?(field.to_s)
      return false unless STANDARD.include?(field)
      return false unless issue.safe_attribute_names(user).include?(field)
      return false if field == 'done_ratio' && !Issue.use_field_for_done_ratio?
      return false if field == 'category_id' && !issue.project.issue_categories.any?
      return true unless field == 'status_id'

      issue.new_statuses_allowed_to(user).any? { |s| s.id != issue.status_id }
    end

    # Detail context: formatted long text custom fields count as editable.
    def editable_fields(issue, user)
      cfs = issue.custom_field_values.map { |v| "cf_#{v.custom_field.id}" }
      (STANDARD + cfs).select { |f| editable?(issue, user, f) }
    end

    def custom_field_editable?(issue, user, field)
      value = custom_value(issue, field)
      return false if value.nil? || value.custom_field.field_format == 'attachment'
      return false unless issue.safe_attribute_names(user).include?('custom_field_values')

      issue.editable_custom_field_values(user).any? { |v| v.custom_field.id == value.custom_field.id }
    end

    def required?(issue, user, field)
      value = custom_value(issue, field)
      return value.custom_field.is_required? || issue.required_attribute?(value.custom_field.id.to_s, user) if value
      return false unless STANDARD.include?(field)

      ALWAYS_REQUIRED.include?(field) || issue.required_attribute?(field, user)
    end
  end
end
