# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MemberModeRenderTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :trackers, :projects_trackers, :issue_statuses, :enabled_modules,
           :user_preferences

  ON = { 'enabled' => true, 'project_overview_member_mode' => 'toggle_all' }.freeze
  TPL = 'template[data-rf-member-groups]'

  def setup
    @developer = Role.find(2)
    @project = Project.generate!(is_public: true)
    @group = Group.generate!(lastname: 'IS <b>x</b>')
    @in_group = User.generate!(firstname: 'Ales', lastname: 'Dvorak')
    @group.users << @in_group
    @solo = User.generate!(firstname: 'Petr', lastname: 'Maly')
    Member.create!(principal: @group, project: @project, role_ids: [@developer.id])
    Member.create!(principal: @solo, project: @project, role_ids: [@developer.id])
    @plain = Project.generate!(is_public: true)
    Member.create!(principal: @solo, project: @plain, role_ids: [@developer.id])
  end

  def overview(project = @project, settings = ON)
    with_settings plugin_redmine_friendly_support: settings do
      get "/projects/#{project.identifier}"
    end
    assert_response :success
  end

  def tpl
    Nokogiri::HTML4(response.body).at_css(TPL)
  end

  def test_template_lists_groups_with_members_and_direct_users
    log_user('jsmith', 'jsmith')
    overview
    node = tpl
    assert node, 'template expected'
    assert_equal 'all', node['data-mode']
    assert_equal '1', node['data-toggle']
    assert_match %r{/friendly/member_mode/preferences\z}, node['data-url']
    %w[data-label data-all data-groups data-error].each do |attr|
      assert node[attr].present?, attr
      assert_no_match(/translation missing/i, node[attr], attr)
    end
    line = node.css('p').find { |p| p.at_css('span.label').text.start_with?(@developer.name) }
    btn = line.at_css('button.rf-mm-toggle[type=button][aria-expanded=false]')
    assert_equal "#{@group.name} (1)", btn.text
    members = line.at_css("span.rf-mm-members##{btn['aria-controls']}[hidden]")
    assert_equal [@in_group.name], members.css('a').map(&:text)
    direct = line.css('> a').map(&:text)
    assert_equal [@solo.name], direct
  end

  def test_separator_follows_the_group_button_not_its_members_block
    other = Group.generate!(lastname: 'Vyvoj')
    other.users << User.generate!
    Member.create!(principal: other, project: @project, role_ids: [@developer.id])
    log_user('jsmith', 'jsmith')
    overview
    line = tpl.css('p').find { |p| p.at_css('span.label').text.start_with?(@developer.name) }
    groups = line.css('span.rf-mm-group')
    assert_equal 2, groups.size
    groups.each do |g|
      after = g.next_sibling
      assert_not after&.text&.start_with?(','), 'no separator after the members block'
    end
    assert_equal ',', groups.first.at_css('button').next_sibling.text.strip
    assert_equal ',', groups.last.at_css('button').next_sibling.text.strip, 'direct user follows the last group'
    assert_equal '', line.css('> a').last.next_sibling.to_s.strip
  end

  def test_group_name_is_escaped
    log_user('jsmith', 'jsmith')
    overview
    assert_not_includes response.body, '<b>x</b>'
    assert_includes response.body, 'IS &lt;b&gt;x&lt;/b&gt;'
  end

  def test_assets_injected_on_overview_only
    log_user('jsmith', 'jsmith')
    overview
    assert_match(/friendly_member_mode(-\h+)?\.js/, response.body)
    assert_match(/friendly_member_mode(-\h+)?\.css/, response.body)
    with_settings plugin_redmine_friendly_support: ON do
      get '/projects'
    end
    assert_no_match(/friendly_member_mode(-\h+)?\.js/, response.body)
  end

  def test_user_choice_and_default_mode
    log_user('jsmith', 'jsmith')
    overview(@project, ON.merge('project_overview_member_mode' => 'toggle_groups'))
    assert_equal 'groups', tpl['data-mode']
    user = User.find_by_login('jsmith')
    user.pref[:friendly_member_mode] = 'all'
    user.pref.save!
    overview(@project, ON.merge('project_overview_member_mode' => 'toggle_groups'))
    assert_equal 'all', tpl['data-mode']
  end

  def test_missing_key_means_toggle_all
    log_user('jsmith', 'jsmith')
    overview(@project, { 'enabled' => true })
    assert_equal 'all', tpl['data-mode']
  end

  def test_nothing_when_off_or_plugin_disabled
    log_user('jsmith', 'jsmith')
    overview(@project, ON.merge('project_overview_member_mode' => 'off'))
    assert_nil tpl
    assert_no_match(/friendly_member_mode(-\h+)?\.js/, response.body)
    overview(@project, ON.merge('enabled' => '0'))
    assert_nil tpl
  end

  def test_nothing_on_project_without_groups
    log_user('jsmith', 'jsmith')
    overview(@plain)
    assert_nil tpl
  end

  def test_anonymous_on_public_project_gets_template_without_toggle
    overview(@project, ON.merge('project_overview_member_mode' => 'toggle_groups'))
    node = tpl
    assert node
    assert_equal '0', node['data-toggle']
    assert_equal 'groups', node['data-mode']
    assert_includes node.css('span.rf-mm-members a').map(&:text), @in_group.name
  end

  def test_subproject_counts_node_still_rendered_alongside
    child = Project.generate_with_parent!(@project, is_public: true)
    Project.generate_with_parent!(child, is_public: true)
    log_user('admin', 'admin')
    overview(@project, ON.merge('project_overview_subproject_counts' => true))
    assert_select 'script[type="application/json"][data-rf-subproject-counts]', 1
    assert tpl
  end
end
