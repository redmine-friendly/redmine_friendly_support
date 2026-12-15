# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class QuickCommentTest < ActiveSupport::TestCase
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles,
           :trackers, :projects_trackers, :enabled_modules, :issue_statuses,
           :issues, :enumerations, :workflows

  QC = RedmineFriendlySupport::QuickComment

  def test_legacy_inactive_when_not_installed
    Redmine::Plugin.stubs(:installed?).with(:redmine_quick_comment).returns(false)
    assert_equal false, QC.legacy_active?
  end

  def test_legacy_active_when_installed_and_enabled
    Redmine::Plugin.stubs(:installed?).with(:redmine_quick_comment).returns(true)
    QC.stubs(:legacy_settings).returns('enabled' => '1')
    assert_equal true, QC.legacy_active?
  end

  def test_legacy_inactive_when_installed_but_disabled
    Redmine::Plugin.stubs(:installed?).with(:redmine_quick_comment).returns(true)
    QC.stubs(:legacy_settings).returns('enabled' => '0')
    assert_equal false, QC.legacy_active?
  end

  def test_show_requires_feature_notes_and_no_legacy
    issue = Issue.find(1)
    user = User.find(2)
    QC.stubs(:legacy_active?).returns(false)
    on = { 'enabled' => '1', 'quick_comment' => '1' }

    with_settings(plugin_redmine_friendly_support: on) do
      assert_equal true, QC.show?(issue, user)
      Role.anonymous.remove_permission!(:add_issue_notes)
      assert_equal false, QC.show?(issue, User.anonymous)
    end
    with_settings(plugin_redmine_friendly_support: { 'enabled' => '1' }) do
      assert_equal false, QC.show?(issue, user)
    end
    with_settings(plugin_redmine_friendly_support: on.merge('enabled' => '0')) do
      assert_equal false, QC.show?(issue, user)
    end

    QC.stubs(:legacy_active?).returns(true)
    with_settings(plugin_redmine_friendly_support: on) do
      assert_equal false, QC.show?(issue, user)
    end
  end
end
