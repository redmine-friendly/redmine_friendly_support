# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditContextTest < Redmine::IntegrationTest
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
    Issue.find(1).update_columns(status_id: 1)
    @list = IssueCustomField.create!(name: 'RF list', field_format: 'list', possible_values: %w[a b c],
                                     is_for_all: true, tracker_ids: [1], visible: true)
    @rich = IssueCustomField.create!(name: 'RF rich', field_format: 'text', text_formatting: 'full',
                                     is_for_all: true, tracker_ids: [1], visible: true)
    @check = IssueCustomField.create!(name: 'RF check', field_format: 'list', possible_values: %w[a b],
                                      multiple: true, edit_tag_style: 'check_box',
                                      is_for_all: true, tracker_ids: [1], visible: true)
    log_user('jsmith', 'jsmith')
  end

  def get_field(field, context = nil, id = 1)
    path = "/friendly/issues/#{id}/inline/#{field}"
    path += "?context=#{context}" if context
    with_settings(plugin_redmine_friendly_support: ON) { get path, headers: JSON_HEADERS }
    response.parsed_body
  end

  def patch_field(field, value, context = nil, lock = nil, cf: nil)
    lock ||= Issue.find(1).lock_version
    issue = cf ? { custom_field_values: { cf.id.to_s => value }, lock_version: lock } : { field => value, lock_version: lock }
    params = { issue: issue }
    params[:context] = context if context
    with_settings(plugin_redmine_friendly_support: ON) do
      patch "/friendly/issues/1/inline/#{field}", params: params, headers: JSON_HEADERS
    end
    response.body.blank? ? nil : response.parsed_body
  end

  def test_missing_context_behaves_as_drawer
    body = get_field('status_id')
    assert body.key?('drawer_fields')
    assert body.key?('drawer_html')
  end

  def test_list_context_has_no_drawer_payload
    body = get_field('status_id', 'list')
    assert_response :success
    assert_not body.key?('drawer_fields')
    assert_not body.key?('drawer_html')
    assert body['html'].present?
    body = patch_field('status_id', '2', 'list')
    assert_response :success
    assert_not body.key?('drawer_fields')
    assert body['html'].present?
  end

  def test_invalid_context_is_422
    body = get_field('status_id', 'foo')
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_drawer_payload_only_for_drawer_fields
    body = get_field('priority_id', 'drawer')
    assert_response :success
    assert_not body.key?('drawer_fields')
    assert_not body.key?('drawer_html')
    assert body['html'].present?
  end

  def test_detail_context_has_detail_and_no_html
    body = get_field('status_id', 'detail')
    assert_response :success
    assert_equal({}, body['detail'])
    assert_not body.key?('html')
    assert_not body.key?('drawer_fields')
  end

  def test_list_html_for_new_columns
    priority = IssuePriority.find_by!(name: 'High')
    body = patch_field('priority_id', priority.id.to_s, 'list')
    assert_response :success
    assert_includes body['html'], 'High'
    body = patch_field("cf_#{@list.id}", 'b', 'list', cf: @list)
    assert_response :success
    assert_includes body['html'], 'b'
  end

  def test_conflict_carries_context_payload
    stale = Issue.find(1).lock_version
    Issue.find(1).update_columns(lock_version: stale + 1)
    body = patch_field('status_id', '2', 'list', stale)
    assert_response :conflict
    assert_not body.key?('drawer_fields')
    assert body['html'].present?
  end

  def test_list_context_editor_cf_not_editable
    body = get_field("cf_#{@rich.id}", 'list')
    assert_equal false, body['editable']
    assert body['reason'].present?
    patch_field("cf_#{@rich.id}", 'x', 'list', cf: @rich)
    assert_response :forbidden
    assert_equal 'forbidden', response.parsed_body['code']
  end

  def test_detail_and_drawer_editor_cf_editable
    %w[detail drawer].each do |context|
      body = get_field("cf_#{@rich.id}", context)
      assert_equal true, body['editable']
      assert_equal 'editor', body['input_kind']
    end
    patch_field("cf_#{@rich.id}", 'x', 'detail', cf: @rich)
    assert_response :success
  end

  def test_input_html_ids_are_prefixed
    body = get_field("cf_#{@list.id}", 'detail')
    html = body['input_html']
    assert_includes html, %(id="rf_ie_cf_#{@list.id}")
    assert_not_includes html, 'issue_custom_field_values_'
    assert_includes html, %(name="issue[custom_field_values][#{@list.id}]")
  end

  def test_check_box_ids_and_labels_are_prefixed
    html = get_field("cf_#{@check.id}", 'detail')['input_html']
    assert_not_includes html, 'issue_custom_field_values_'
    assert_includes html, %(name="issue[custom_field_values][#{@check.id}][]")
  end
end
