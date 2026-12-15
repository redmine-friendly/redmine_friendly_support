# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditCustomFieldsTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :versions, :issue_categories, :custom_fields,
           :custom_values, :custom_fields_projects, :custom_fields_trackers

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 2, new_status_id: 1)
    Issue.find(1).update_columns(status_id: 1)
    @cf = {
      list: cf('RF list', 'list', possible_values: %w[a b c]),
      multi: cf('RF multi', 'list', possible_values: %w[a b c], multiple: true),
      bool: cf('RF bool', 'bool'),
      date: cf('RF date', 'date'),
      int: cf('RF int', 'int'),
      string: cf('RF string', 'string'),
      text: cf('RF text', 'text'),
      rich: cf('RF rich', 'text', text_formatting: 'full'),
      user: cf('RF user', 'user'),
      version: cf('RF version', 'version'),
      link: cf('RF link', 'link'),
      attachment: cf('RF attachment', 'attachment')
    }
  end

  def cf(name, format, **opts)
    IssueCustomField.create!({ name: name, field_format: format, is_for_all: true,
                               tracker_ids: [1], visible: true }.merge(opts))
  end

  def editor(field, id = 1)
    get "/friendly/issues/#{id}/inline/#{field}", headers: JSON_HEADERS
    response.parsed_body
  end

  def save_cf(field, value, id = 1)
    lock = Issue.find(id).lock_version
    patch "/friendly/issues/#{id}/inline/cf_#{field.id}",
          params: { issue: { custom_field_values: { field.id.to_s => value }, lock_version: lock } },
          headers: JSON_HEADERS
    response.body.blank? ? nil : response.parsed_body
  end

  def with_on(&block)
    with_settings(plugin_redmine_friendly_support: ON, &block)
  end

  def test_get_returns_core_input_html
    log_user('jsmith', 'jsmith')
    field = @cf[:list]
    body = with_on { editor("cf_#{field.id}") }
    assert_response :success
    assert_equal true, body['editable']
    assert_equal 'inline', body['input_kind']
    assert_includes body['input_html'], "name=\"issue[custom_field_values][#{field.id}]\""
    assert_includes body['input_html'], '<select'
    assert_includes body.keys, 'html'
    assert_includes body.keys, 'lock_version'
    assert_equal false, body['required']
  end

  def test_multiselect_round_trip_and_clear
    log_user('jsmith', 'jsmith')
    field = @cf[:multi]
    assert_equal 'block', with_on { editor("cf_#{field.id}") }['input_kind']
    body = with_on { save_cf(field, %w[a b]) }
    assert_response :success
    assert_equal %w[a b], body['value']
    assert_equal %w[a b], Array(Issue.find(1).custom_field_value(field)).sort
    body = with_on { save_cf(field, ['']) }
    assert_response :success
    assert_equal [], body['value']
    assert_equal [], Array(Issue.find(1).custom_field_value(field)).reject(&:blank?)
  end

  def test_formatted_text_uses_editor
    log_user('jsmith', 'jsmith')
    field = @cf[:rich]
    body = with_on { editor("cf_#{field.id}") }
    assert_equal 'editor', body['input_kind']
    assert_includes body['input_html'], "id=\"rf_ie_cf_#{field.id}\""
    assert_includes body['input_html'], "name=\"issue[custom_field_values][#{field.id}]\""
    assert_includes body['input_html'], '<script'
    assert_equal 'block', with_on { editor("cf_#{@cf[:text].id}") }['input_kind']
  end

  def test_attachment_cf_not_editable
    log_user('jsmith', 'jsmith')
    body = with_on { editor("cf_#{@cf[:attachment].id}") }
    assert_response :success
    assert_equal false, body['editable']
  end

  def test_cf_not_on_tracker_is_404
    log_user('jsmith', 'jsmith')
    other = IssueCustomField.create!(name: 'RF other tracker', field_format: 'string', is_for_all: true,
                                     tracker_ids: [2], visible: true)
    body = with_on { editor("cf_#{other.id}") }
    assert_response :not_found
    assert_equal 'not_found', body['code']
  end

  def test_workflow_readonly_cf
    field = @cf[:string]
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: 1,
                               field_name: field.id.to_s, rule: 'readonly')
    log_user('jsmith', 'jsmith')
    assert_equal false, with_on { editor("cf_#{field.id}") }['editable']
    body = with_on { save_cf(field, 'x') }
    assert_response :forbidden
    assert_equal 'forbidden', body['code']
    Issue.find(1).update_columns(status_id: 2)
    assert_equal true, with_on { editor("cf_#{field.id}") }['editable']
    with_on { save_cf(field, 'x') }
    assert_response :success
    assert_equal 'x', Issue.find(1).custom_field_value(field)
  end

  def test_notes_only_user_cannot_edit_cf
    Role.find(1).remove_permission!(:edit_issues, :edit_own_issues)
    log_user('jsmith', 'jsmith')
    field = @cf[:string]
    assert_equal false, with_on { editor("cf_#{field.id}") }['editable']
    body = with_on { save_cf(field, 'x') }
    assert_response :forbidden
    assert_equal 'forbidden', body['code']
  end

  def test_invalid_value_is_validation
    log_user('jsmith', 'jsmith')
    body = with_on { save_cf(@cf[:int], 'abc') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
    assert body['errors'].present?
  end

  def test_bad_param_shape
    log_user('jsmith', 'jsmith')
    body = with_on { save_cf(@cf[:string], { 'x' => 'y' }) }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    body = with_on { save_cf(@cf[:list], %w[a b]) }
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_list_value_must_be_possible
    log_user('jsmith', 'jsmith')
    body = with_on { save_cf(@cf[:list], 'zzz') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
    with_on { save_cf(@cf[:list], 'b') }
    assert_response :success
    assert_equal 'b', Issue.find(1).custom_field_value(@cf[:list])
  end

  def test_required_cf_blank
    field = IssueCustomField.create!(name: 'RF required', field_format: 'string', is_for_all: true,
                                     tracker_ids: [1], visible: true, is_required: true)
    log_user('jsmith', 'jsmith')
    assert_equal true, with_on { editor("cf_#{field.id}") }['required']
    body = with_on { save_cf(field, '') }
    assert_response :unprocessable_entity
    assert_equal 'validation', body['code']
  end

  def test_invisible_cf_is_404
    field = IssueCustomField.create!(name: 'RF hidden', field_format: 'string', is_for_all: true,
                                     tracker_ids: [1], visible: false, role_ids: [2])
    log_user('jsmith', 'jsmith')
    body = with_on { editor("cf_#{field.id}") }
    assert_response :not_found
    assert_equal 'not_found', body['code']
    body = with_on { save_cf(field, 'x') }
    assert_response :not_found
  end

  # Core's date edit tag emits a datepicker <script> (calendar_for) addressing
  # the input by id; the id rewrite must reach that script too.
  def test_date_cf_detail_input_and_script_use_prefixed_id
    log_user('jsmith', 'jsmith')
    field = @cf[:date]
    with_on { get "/friendly/issues/1/inline/cf_#{field.id}?context=detail", headers: JSON_HEADERS }
    assert_response :success
    html = response.parsed_body['input_html']
    fragment = Nokogiri::HTML5.fragment(html)
    input = fragment.at_css("input[name='issue[custom_field_values][#{field.id}]']")
    assert input, html
    assert_equal "rf_ie_cf_#{field.id}", input['id']
    assert_not_includes html, 'issue_custom_field_values_'
    fragment.css('script').each { |script| assert_includes script.content, "rf_ie_cf_#{field.id}" }
  end

  def test_other_formats_render_inputs_and_save
    log_user('jsmith', 'jsmith')
    %i[bool date int string user version link].each do |key|
      body = with_on { editor("cf_#{@cf[key].id}") }
      assert_equal true, body['editable'], key
      assert_equal 'inline', body['input_kind'], key
      assert_includes body['input_html'], "issue[custom_field_values][#{@cf[key].id}]", key
    end
    { bool: '1', date: '2026-10-20', int: '42', string: 'hello', link: 'example' }.each do |key, value|
      with_on { save_cf(@cf[key], value) }
      assert_response :success, key
      assert_equal value, Issue.find(1).custom_field_value(@cf[key]), key
    end
    assert_difference 'JournalDetail.where(property: "cf").count', 1 do
      with_on { save_cf(@cf[:string], 'changed') }
    end
  end
end
