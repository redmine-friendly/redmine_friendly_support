# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditDetailTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :versions, :issue_categories, :custom_fields,
           :custom_values, :custom_fields_projects, :custom_fields_trackers,
           :journals, :journal_details, :user_preferences

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 2, new_status_id: 1)
    Issue.find(1).update_columns(status_id: 1, description: 'Some description')
    log_user('jsmith', 'jsmith')
  end

  def get_field(field, settings: ON, formatting: 'common_mark')
    with_settings(text_formatting: formatting, plugin_redmine_friendly_support: settings) do
      get "/friendly/issues/1/inline/#{field}?context=detail", headers: JSON_HEADERS
    end
    response.parsed_body
  end

  def patch_field(field, value, context: 'detail', lock: nil, settings: ON, formatting: 'common_mark')
    lock ||= Issue.find(1).lock_version
    params = { issue: { field => value, lock_version: lock }, context: context }
    with_settings(text_formatting: formatting, plugin_redmine_friendly_support: settings) do
      patch "/friendly/issues/1/inline/#{field}", params: params, headers: JSON_HEADERS
    end
    response.body.blank? ? nil : response.parsed_body
  end

  def show_attributes(settings = ON)
    with_settings(plugin_redmine_friendly_support: settings) { get '/issues/1' }
    assert_response :success
    normalized_attributes(Nokogiri::HTML5(response.body))
  end

  def normalized_attributes(doc)
    node = doc.at_css('div.attributes')
    assert node, 'div.attributes missing'
    node.css('form.friendly-pin-toggle, input[name="authenticity_token"]').each(&:remove)
    node.to_html.gsub(/\s+/, ' ').gsub(/>\s+</, '><').strip
  end

  def test_detail_description_editor_html
    body = get_field('description')
    assert_response :success
    assert_equal true, body['editable']
    assert_equal 'editor', body['input_kind']
    assert_includes body['input_html'], 'id="rf_ie_description"'
    assert_includes body['input_html'], 'name="issue[description]"'
    assert_includes body['input_html'], 'jsToolBar'
    assert_not body.key?('mode')
    assert_equal 'Some description', body['value']
  end

  def test_detail_description_accepts_table
    table = '<table><tr><td>x</td></tr></table>'
    patch_field('description', table, formatting: 'CKEditor')
    assert_response :success
    assert_equal table, Issue.find(1).description
    body = patch_field('description', table, context: 'drawer', formatting: 'CKEditor')
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_detail_description_length_limit
    body = patch_field('description', 'x' * 100_001)
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal 'Some description', Issue.find(1).description
  end

  def test_detail_attributes_parity_with_show
    show_attributes
    priority = IssuePriority.find_by!(name: 'High')
    body = patch_field('priority_id', priority.id.to_s)
    assert_response :success
    expected = show_attributes
    assert_includes expected, 'High'
    actual = normalized_attributes(Nokogiri::HTML5.fragment(body['detail']['attributes']))
    assert_equal expected, actual
  end

  def test_detail_fragments_after_status_change
    body = patch_field('status_id', '2')
    assert_response :success
    detail = body['detail']
    assert_includes detail['issue_classes'].split, 'status-2'
    journal = Journal.where(journalized_type: 'Issue', journalized_id: 1).order(:id).last
    assert_includes detail['journal'], %(id="change-#{journal.id}")
    assert_includes detail['journal'], 'has-details'
    form = Nokogiri::HTML5.fragment(detail['form'])
    assert form.at_css('#issue_status_id'), detail['form'].to_s[0, 500]
    assert_equal '2', form.at_css('#issue_status_id option[selected]')['value']
    assert_includes detail['subject'], '<h3>'
    assert_equal Issue.find(1).subject, CGI.unescapeHTML(detail['sticky_subject'])
    assert detail.key?('badge')
    assert detail.key?('avatars')
    assert_includes detail['description'], 'issue_description_wiki'
  end

  def test_detail_description_null_when_blank_and_full_width_cf
    cf = IssueCustomField.create!(name: 'RF wide', field_format: 'text', full_width_layout: '1',
                                  is_for_all: true, tracker_ids: [1], visible: true)
    CustomValue.create!(customized: Issue.find(1), custom_field: cf, value: 'Wide text')
    Issue.find(1).update_columns(description: '')
    body = patch_field('priority_id', IssuePriority.find_by!(name: 'High').id.to_s)
    assert_response :success
    assert_nil body['detail']['description']
    assert_includes body['detail']['full_width_cf'], 'Wide text'
    assert_includes body['detail']['full_width_cf'], "cf_#{cf.id}"
  end

  def test_no_pin_form_in_detail_attributes
    settings = ON.merge('pinned_issues' => true)
    with_settings(plugin_redmine_friendly_support: settings) { get '/issues/1' }
    assert_select 'div.attributes form.friendly-pin-toggle'
    body = patch_field('priority_id', IssuePriority.find_by!(name: 'High').id.to_s, settings: settings)
    assert_response :success
    assert_not_includes body['detail']['attributes'], 'friendly-pin-toggle'
  end

  def test_show_has_fw_end_marker
    with_settings(plugin_redmine_friendly_support: ON) { get '/issues/1' }
    assert_select 'span.rf-ie-fw-end', 1
    with_settings(plugin_redmine_friendly_support: ON.merge('inline_edit' => false)) { get '/issues/1' }
    assert_select 'span.rf-ie-fw-end', 0
  end

  def test_conflict_returns_detail
    stale = Issue.find(1).lock_version
    Issue.find(1).update_columns(lock_version: stale + 1)
    body = patch_field('status_id', '2', lock: stale)
    assert_response :conflict
    assert_equal 'conflict', body['code']
    assert body['detail']['attributes'].present?
    assert_nil body['detail']['journal']
    assert body['detail']['form'].present?
  end

  def test_relative_partials_resolve_under_issues
    prefixes = FriendlyInlineEditsController.new.send(:_prefixes)
    assert_equal %w[friendly_inline_edits issues], prefixes.first(2)
    lookup = ActionView::LookupContext.new(ActionController::Base.view_paths, formats: [:html])
    assert lookup.exists?('form', prefixes, true)
    assert lookup.exists?('detail_attributes', prefixes, true)
  end

  def test_hook_render_to_string_without_formats_in_fragments
    hook = Class.new(Redmine::Hook::Listener) do
      define_method(:view_issues_show_details_bottom) do |ctx|
        ctx[:controller].send(:render_to_string, partial: 'friendly_inline_edits/detail_description',
                                                 locals: { issue: ctx[:issue] })
      end
    end
    body = patch_field('priority_id', IssuePriority.find_by!(name: 'High').id.to_s)
    assert_response :success
    assert_includes body['detail']['attributes'], 'issue_description_wiki'
    assert_equal 'application/json', response.media_type
  ensure
    remove_listener(hook) if hook
  end

  def test_failing_hook_keeps_saved_change
    hook = Class.new(Redmine::Hook::Listener) do
      define_method(:view_issues_show_details_bottom) { |_ctx| raise 'boom' }
    end
    high = IssuePriority.find_by!(name: 'High')
    body = patch_field('priority_id', high.id.to_s)
    assert_response :success
    assert body.key?('detail')
    assert_nil body['detail']
    assert_equal high.id, body['value']
    assert_equal Issue.find(1).lock_version, body['lock_version']
    assert body['row_classes'].present?
    assert_equal high.id, Issue.find(1).priority_id
  ensure
    remove_listener(hook) if hook
  end

  def test_save_without_journal_has_null_journal
    current = Issue.find(1).priority_id.to_s
    body = nil
    assert_no_difference 'Journal.count' do
      body = patch_field('priority_id', current)
    end
    assert_response :success
    assert body['detail']['attributes'].present?
    assert_nil body['detail']['journal']
  end

  def remove_listener(hook)
    Redmine::Hook.class_variable_get(:@@listener_classes).delete(hook)
    Redmine::Hook.clear_listeners_instances
  end

  def test_detail_fragments_carry_editable_list
    rich = IssueCustomField.create!(name: 'RF detail rich', field_format: 'text', text_formatting: 'full',
                                    is_for_all: true, tracker_ids: [1], visible: true)
    body = patch_field('status_id', '2')
    assert_response :success
    editable = body['detail']['editable']
    assert_kind_of Array, editable
    assert_includes editable, 'priority_id'
    assert_includes editable, 'status_id'
    assert_includes editable, "cf_#{rich.id}"
  end

  def test_get_detail_is_empty_object
    body = get_field('status_id')
    assert_response :success
    assert_equal({}, body['detail'])
  end

  def test_detail_description_allows_attachments
    assert_equal true, get_field('description')['attachments']
  end

  def test_detail_description_saves_editor_attachment
    set_tmp_attachments_directory
    upload = Attachment.create!(file: uploaded_test_file('testfile.txt', 'text/plain'), author: User.find(2))
    params = { issue: { description: 'With file', lock_version: Issue.find(1).lock_version }, context: 'detail',
               attachments: { 'ckeditor_1' => { token: upload.token, filename: 'testfile.txt' } } }
    with_settings(text_formatting: 'common_mark', plugin_redmine_friendly_support: ON) do
      patch '/friendly/issues/1/inline/description', params: params, headers: JSON_HEADERS
    end
    assert_response :success
    assert_equal 'With file', Issue.find(1).description
    assert_equal Issue.find(1), upload.reload.container
  end

  def test_drawer_description_ignores_attachments
    set_tmp_attachments_directory
    upload = Attachment.create!(file: uploaded_test_file('testfile.txt', 'text/plain'), author: User.find(2))
    params = { issue: { description: 'Drawer', lock_version: Issue.find(1).lock_version }, context: 'drawer',
               attachments: { 'ckeditor_1' => { token: upload.token } } }
    with_settings(text_formatting: 'common_mark', plugin_redmine_friendly_support: ON) do
      patch '/friendly/issues/1/inline/description', params: params, headers: JSON_HEADERS
    end
    assert_nil upload.reload.container
  end
end
