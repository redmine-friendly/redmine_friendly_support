# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class SubprojectCountsRenderTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :trackers, :projects_trackers, :issue_statuses, :enabled_modules

  ON = { 'enabled' => true, 'project_overview_subproject_counts' => true }.freeze
  NODE = 'script[type="application/json"][data-rf-subproject-counts]'

  def setup
    @root = Project.generate!(is_public: true)
    @b = Project.generate_with_parent!(@root, is_public: true)
    Project.generate_with_parent!(@b, is_public: true)
    Project.generate_with_parent!(@b, is_public: true)
    @flat = Project.generate!(is_public: true)
    Project.generate_with_parent!(@flat, is_public: true)
  end

  def counts_json
    node = css_select(NODE).first
    assert node, 'data node expected'
    JSON.parse(node.text)
  end

  def test_node_lists_counts_when_enabled
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: ON do
      get "/projects/#{@root.identifier}"
      assert_response :success
      assert_equal({ @b.to_param => 2 }, counts_json)
    end
  end

  def test_no_node_when_flag_off
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: ON.merge('project_overview_subproject_counts' => '0') do
      get "/projects/#{@root.identifier}"
      assert_response :success
      assert_select NODE, 0
    end
  end

  def test_no_node_when_plugin_disabled
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: ON.merge('enabled' => '0') do
      get "/projects/#{@root.identifier}"
      assert_response :success
      assert_select NODE, 0
    end
  end

  def test_no_node_without_nested_subprojects
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: ON do
      get "/projects/#{@flat.identifier}"
      assert_response :success
      assert_select NODE, 0
    end
  end

  def test_missing_key_means_on_and_checkbox_checked
    log_user('admin', 'admin')
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      get "/projects/#{@root.identifier}"
      assert_equal({ @b.to_param => 2 }, counts_json)
      get '/settings/plugin/redmine_friendly_support'
      assert_response :success
      assert_select 'input[type=checkbox][name=?][checked=checked]', 'settings[project_overview_subproject_counts]'
    end
  end

  def test_partial_escapes_script_breakout
    key = '</script><script>alert(1)</script>'
    html = ApplicationController.render(partial: 'projects/friendly_subproject_counts', locals: { counts: { key => 1 } })
    assert_equal 1, html.scan('</script>').size, 'only the closing tag of the data node'
    node = Nokogiri::HTML.fragment(html).at_css('script[data-rf-subproject-counts]')
    assert_equal({ key => 1 }, JSON.parse(node.text))
  end
end
