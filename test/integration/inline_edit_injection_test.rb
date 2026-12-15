# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditInjectionTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles, :trackers,
           :projects_trackers, :enabled_modules, :enumerations, :issue_statuses, :issues,
           :workflows, :custom_fields, :custom_fields_projects, :custom_fields_trackers, :custom_values

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze

  def test_injected_on_issue_list_for_logged_user
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON) { get '/projects/ecookbook/issues' }
    assert_response :success
    assert_select 'script[src*=?]', 'friendly_inline_edit'
    assert_select 'link[href*=?]', 'friendly_inline_edit'
    assert_includes response.body, 'window.RedmineFriendlyInlineEdit'
    assert_includes response.body, '/friendly/issues/__ID__/inline/__FIELD__'
    srcs = css_select('script[src]').map { |s| s['src'] }
    core = srcs.index { |src| src =~ %r{/friendly_inline_edit(-[0-9a-f]+)?\.js} }
    list = srcs.index { |src| src =~ %r{/friendly_inline_edit_list(-[0-9a-f]+)?\.js} }
    assert core, 'core script missing'
    assert list, 'list script missing'
    assert_operator core, :<, list
  end

  def test_not_injected_when_off
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('inline_edit' => false)) { get '/projects/ecookbook/issues' }
    assert_select 'script[src*=?]', 'friendly_inline_edit', count: 0
  end

  def test_not_injected_for_anonymous
    with_settings(plugin_redmine_friendly_support: ON) { get '/projects/ecookbook/issues' }
    assert_select 'script[src*=?]', 'friendly_inline_edit', count: 0
  end

  def test_issue_show_gets_core_and_detail_with_detail_config
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON) { get '/issues/1' }
    assert_response :success
    srcs = script_srcs
    core = script_index(srcs, 'friendly_inline_edit')
    detail = script_index(srcs, 'friendly_inline_edit_detail')
    assert core, 'core script missing'
    assert detail, 'detail script missing'
    assert_operator core, :<, detail
    assert_nil script_index(srcs, 'friendly_inline_edit_list')
    assert_select 'link[href*=?]', 'friendly_inline_edit'
    assert_includes response.body, '"detail":{"issueId":1'
    assert_includes detail_config['editable'], 'description'
    assert_includes response.body, '"reverseComments":'
    assert_includes response.body, '"discardAny":'
  end

  def test_issue_show_editable_lists_fields_the_user_may_edit
    WorkflowTransition.where(role_id: 1, tracker_id: 1).delete_all
    WorkflowTransition.create!(role_id: 1, tracker_id: 1, old_status_id: 1, new_status_id: 2)
    Issue.find(1).update_columns(status_id: 1)
    string = IssueCustomField.create!(name: 'RF edit string', field_format: 'string', is_for_all: true,
                                      tracker_ids: [1], visible: true)
    rich = IssueCustomField.create!(name: 'RF edit rich', field_format: 'text', text_formatting: 'full',
                                    is_for_all: true, tracker_ids: [1], visible: true)
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON) { get '/issues/1' }
    assert_response :success
    editable = detail_config['editable']
    assert_kind_of Array, editable
    %w[subject status_id priority_id description].each { |f| assert_includes editable, f }
    assert_includes editable, "cf_#{string.id}"
    assert_includes editable, "cf_#{rich.id}", 'formatted text cf is editable on the detail page'
    assert_not detail_config.key?('descriptionEditable')
  end

  def test_issue_show_editable_empty_without_edit_permissions
    Role.find(1).update!(permissions: [:view_issues])
    WorkflowTransition.where(role_id: 1).delete_all
    IssueCustomField.create!(name: 'RF edit string', field_format: 'string', is_for_all: true,
                             tracker_ids: [1], visible: true)
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON) { get '/issues/1' }
    assert_response :success
    assert_equal [], detail_config['editable']
  end

  def test_issue_show_not_injected_for_anonymous
    with_settings(plugin_redmine_friendly_support: ON) { get '/issues/1' }
    assert_response :success
    assert_select 'script[src*=?]', 'friendly_inline_edit', count: 0
    refute_includes response.body, '"detail":{"issueId"'
  end

  def test_issue_show_not_injected_when_off
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('inline_edit' => false)) { get '/issues/1' }
    assert_response :success
    assert_select 'script[src*=?]', 'friendly_inline_edit', count: 0
  end

  def test_issue_list_has_no_detail_config
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON) { get '/projects/ecookbook/issues' }
    refute_includes response.body, '"detail":{"issueId"'
    assert_nil script_index(script_srcs, 'friendly_inline_edit_detail')
  end

  def test_my_page_with_drawer_gets_core_and_drawer_without_list
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('drawer_panel' => true)) { get '/my/page' }
    assert_response :success
    srcs = script_srcs
    assert script_index(srcs, 'friendly_inline_edit'), 'core script missing'
    assert script_index(srcs, 'friendly_inline_edit_drawer'), 'drawer script missing'
    assert_nil script_index(srcs, 'friendly_inline_edit_list')
    assert_select 'link[href*=?]', 'friendly_inline_edit'
    assert_includes response.body, '"discard":'
  end

  def test_calendar_with_drawer_gets_drawer_script
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('drawer_panel' => true)) { get '/projects/ecookbook/issues/calendar' }
    assert_response :success
    assert script_index(script_srcs, 'friendly_inline_edit_drawer'), 'drawer script missing'
    assert_nil script_index(script_srcs, 'friendly_inline_edit_list')
  end

  def test_issue_list_with_drawer_orders_core_list_drawer
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('drawer_panel' => true)) { get '/projects/ecookbook/issues' }
    srcs = script_srcs
    core = script_index(srcs, 'friendly_inline_edit')
    list = script_index(srcs, 'friendly_inline_edit_list')
    drawer = script_index(srcs, 'friendly_inline_edit_drawer')
    assert core && list && drawer, srcs.inspect
    assert_operator core, :<, list
    assert_operator list, :<, drawer
  end

  def test_drawer_off_keeps_list_but_no_drawer_script
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('drawer_panel' => false)) { get '/projects/ecookbook/issues' }
    srcs = script_srcs
    assert script_index(srcs, 'friendly_inline_edit_list'), 'list script missing'
    assert_nil script_index(srcs, 'friendly_inline_edit_drawer')
  end

  def test_drawer_off_injects_nothing_on_my_page
    log_user('jsmith', 'jsmith')
    with_settings(plugin_redmine_friendly_support: ON.merge('drawer_panel' => false)) { get '/my/page' }
    assert_select 'script[src*=?]', 'friendly_inline_edit', count: 0
  end

  private

  def detail_config
    json = response.body[/window\.RedmineFriendlyInlineEdit = (\{.*\});$/, 1]
    assert json, 'inline edit config missing'
    JSON.parse(json)['detail']
  end

  def script_srcs
    css_select('script[src]').map { |s| s['src'] }
  end

  def script_index(srcs, name)
    srcs.index { |src| src =~ %r{/#{name}(-[0-9a-f]+)?\.js} }
  end
end
