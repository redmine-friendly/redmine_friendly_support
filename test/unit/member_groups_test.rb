# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MemberGroupsTest < ActiveSupport::TestCase
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles,
           :trackers, :projects_trackers, :enabled_modules, :issue_statuses

  MG = RedmineFriendlySupport::MemberGroups

  def setup
    @manager = Role.find(1)
    @developer = Role.find(2)
    @reporter = Role.find(3)
    @project = Project.generate!(is_public: true)
    @group = Group.generate!(lastname: 'IS')
    @g1 = User.generate!(firstname: 'Ales', lastname: 'Dvorak')
    @g2 = User.generate!(firstname: 'Bedrich', lastname: 'Hora')
    @group.users << @g1
    @group.users << @g2
    @solo = User.generate!(firstname: 'Petr', lastname: 'Maly')
  end

  def add(principal, roles, project = @project)
    Member.create!(principal: principal, project: project, role_ids: Array(roles).map(&:id))
  end

  def row(result, role)
    result.find { |r| r[:role] == role }
  end

  def test_constant_is_loaded_by_plugin_boot
    assert defined?(RedmineFriendlySupport::MemberGroups)
  end

  def test_group_members_collapse_under_the_group_and_direct_users_stay
    add(@group, @developer)
    add(@solo, @developer)
    dev = row(MG.new(@project).roles, @developer)
    assert_equal [@group], dev[:groups].map { |g| g[:group] }
    assert_equal [@g1, @g2].sort, dev[:groups].first[:users]
    assert_equal [@solo], dev[:users]
    assert MG.new(@project).any_group?
  end

  def test_no_groups_means_any_group_false
    add(@solo, @developer)
    assert_not MG.new(@project).any_group?
  end

  def test_user_with_direct_role_a_and_group_role_b
    add(@group, @developer)
    Member.find_by(project: @project, user_id: @g2.id).tap do |m|
      m.role_ids = m.role_ids | [@manager.id]
      m.save!
    end
    result = MG.new(@project).roles
    assert_equal [@g2], row(result, @manager)[:users]
    assert_equal [], row(result, @manager)[:groups]
    assert_equal [], row(result, @developer)[:users]
    assert_includes row(result, @developer)[:groups].first[:users], @g2
  end

  def test_user_with_role_both_directly_and_via_group_is_in_both_places
    add(@group, @developer)
    m = Member.find_by(project: @project, user_id: @g1.id)
    m.member_roles << MemberRole.new(role: @developer)
    m.save!
    dev = row(MG.new(@project).roles, @developer)
    assert_equal [@g1], dev[:users]
    assert_includes dev[:groups].first[:users], @g1
  end

  def test_user_in_two_groups_is_in_both_expanders
    other = Group.generate!(lastname: 'Vyvoj')
    other.users << @g1
    add(@group, @developer)
    add(other, @developer)
    dev = row(MG.new(@project).roles, @developer)
    by_group = dev[:groups].to_h { |g| [g[:group], g[:users]] }
    assert_includes by_group[@group], @g1
    assert_equal [@g1], by_group[other]
    assert_equal [], dev[:users]
  end

  def test_group_in_two_roles_with_asymmetric_inherited_roles
    add(@group, [@developer, @reporter])
    user_member = Member.find_by(project: @project, user_id: @g1.id)
    MemberRole.where(member_id: user_member.id, role_id: @reporter.id).delete_all
    result = MG.new(@project).roles
    assert_equal [@g1, @g2].sort, row(result, @developer)[:groups].first[:users]
    assert_equal [@g2], row(result, @reporter)[:groups].first[:users]
  end

  def test_two_level_inherit_members_subprojects
    add(@group, @developer)
    add(@solo, @manager)
    child = Project.generate_with_parent!(@project, is_public: true)
    child.update!(inherit_members: true)
    grandchild = Project.generate_with_parent!(child, is_public: true)
    grandchild.update!(inherit_members: true)
    [child, grandchild].each do |p|
      result = MG.new(p.reload).roles
      dev = row(result, @developer)
      assert_equal [@group], dev[:groups].map { |g| g[:group] }, "group listed in #{p.identifier}"
      assert_equal [@g1, @g2].sort, dev[:groups].first[:users]
      assert_equal [], dev[:users]
      assert_equal [@solo], row(result, @manager)[:users], "inherited direct user in #{p.identifier}"
    end
  end

  def test_orphan_inherited_from_counts_as_direct
    add(@group, @developer)
    mr = MemberRole.joins(:member).find_by(members: { project_id: @project.id, user_id: @g1.id })
    mr.update_column(:inherited_from, 999_999_999)
    dev = row(MG.new(@project).roles, @developer)
    assert_equal [@g1], dev[:users]
    assert_equal [@g2], dev[:groups].first[:users]
  end

  def test_cycle_counts_as_direct
    add(@solo, @developer)
    other = User.generate!
    add(other, @developer)
    a = MemberRole.joins(:member).find_by(members: { project_id: @project.id, user_id: @solo.id })
    b = MemberRole.joins(:member).find_by(members: { project_id: @project.id, user_id: other.id })
    a.update_column(:inherited_from, b.id)
    b.update_column(:inherited_from, a.id)
    assert_equal [@solo, other].sort, row(MG.new(@project).roles, @developer)[:users]
  end

  def test_root_in_group_not_listed_in_that_role_shows_user_directly
    add(@group, @developer)
    mr = MemberRole.joins(:member).find_by(members: { project_id: @project.id, user_id: @g1.id })
    mr.update_column(:role_id, @reporter.id)
    result = MG.new(@project).roles
    assert_equal [@g1], row(result, @reporter)[:users]
    assert_equal [], row(result, @reporter)[:groups]
    assert_equal [@g2], row(result, @developer)[:groups].first[:users]
  end

  def test_builtin_group_is_listed_by_name_not_as_expander
    add(GroupNonMember.load_instance, @reporter)
    add(@solo, @developer)
    result = MG.new(@project).roles
    assert_equal [GroupNonMember.load_instance], row(result, @reporter)[:users]
    assert_equal [], row(result, @reporter)[:groups]
    assert_not MG.new(@project).any_group?
  end

  def test_locked_user_is_skipped_like_core
    add(@group, @developer)
    @g1.lock!
    dev = row(MG.new(@project).roles, @developer)
    assert_equal [@g2], dev[:groups].first[:users]
  end

  def test_roles_are_ordered_like_core
    add(@solo, @reporter)
    add(@group, @developer)
    add(User.generate!, @manager)
    roles = MG.new(@project).roles.map { |r| r[:role] }
    assert_equal roles.sort, roles
    assert_equal @project.principals_by_role.keys.sort, roles
  end

  def test_query_count_does_not_grow_with_members
    add(@group, @developer)
    add(@solo, @manager)
    small = count_queries { MG.new(@project).roles }
    4.times { @group.users << User.generate! }
    3.times { add(User.generate!, @reporter) }
    large = count_queries { MG.new(@project.reload).roles }
    assert_equal small, large
  end

  private

  def count_queries
    n = 0
    sub = ActiveSupport::Notifications.subscribe('sql.active_record') do |*, payload|
      n += 1 unless payload[:name] == 'SCHEMA' || payload[:cached]
    end
    yield
    n
  ensure
    ActiveSupport::Notifications.unsubscribe(sub)
  end
end
