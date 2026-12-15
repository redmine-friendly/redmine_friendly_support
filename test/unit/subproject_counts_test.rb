# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class SubprojectCountsTest < ActiveSupport::TestCase
  fixtures :projects, :users, :members, :member_roles, :roles,
           :trackers, :projects_trackers, :enabled_modules, :issue_statuses

  SC = RedmineFriendlySupport::SubprojectCounts

  def setup
    @admin = User.find(1)
    @root = Project.generate!(is_public: true)
    @b = Project.generate_with_parent!(@root, is_public: true)
    @c = Project.generate_with_parent!(@b, is_public: true)
    @d = Project.generate_with_parent!(@b, is_public: true)
    @e = Project.generate_with_parent!(@c, is_public: true)
    @leaf_child = Project.generate_with_parent!(@root, is_public: true)
    @root.reload
  end

  def counts_for(user, project = @root, **opts)
    SC.new(project, user, **opts).counts
  end

  def test_constant_is_loaded_by_plugin_boot
    assert defined?(RedmineFriendlySupport::SubprojectCounts)
  end

  def test_counts_only_direct_children_of_each_child
    assert_equal({ @b.to_param => 2 }, counts_for(@admin))
  end

  def test_child_without_children_is_omitted
    assert_not_includes counts_for(@admin).keys, @leaf_child.to_param
  end

  def test_leaf_project_returns_empty_hash
    assert_equal({}, counts_for(@admin, @e))
  end

  def test_closed_grandchild_counts_archived_does_not
    @c.update_column(:status, Project::STATUS_CLOSED)
    @d.update_column(:status, Project::STATUS_ARCHIVED)
    assert_equal({ @b.to_param => 1 }, counts_for(@admin))
  end

  def test_archived_direct_child_has_no_key
    @b.update_column(:status, Project::STATUS_ARCHIVED)
    assert_equal({}, counts_for(@admin))
  end

  def test_private_grandchild_hidden_from_non_member
    @d.update_column(:is_public, false)
    outsider = User.generate!
    assert_equal({ @b.to_param => 1 }, counts_for(outsider))
    assert_equal({ @b.to_param => 2 }, counts_for(@admin), 'admin sees private ones')
  end

  def test_anonymous_counts_public_only
    @d.update_column(:is_public, false)
    with_settings login_required: '0' do
      assert_equal({ @b.to_param => 1 }, counts_for(User.anonymous))
    end
  end

  def test_numeric_identifier_is_keyed_by_id
    @b.update_column(:identifier, '12345')
    b = Project.find(@b.id)
    assert_equal b.id.to_s, b.to_param
    assert_equal({ b.id.to_s => 2 }, counts_for(@admin))
  end

  def test_uses_given_children_without_loading_them
    assert_equal({}, counts_for(@admin, children: [@leaf_child]))
    assert_equal({ @b.to_param => 2 }, counts_for(@admin, children: [@b]))
  end
end
