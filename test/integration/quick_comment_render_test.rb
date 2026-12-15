# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class QuickCommentRenderTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :user_preferences, :journals, :journal_details

  ON = { 'enabled' => '1', 'quick_comment' => '1' }.freeze

  def setup
    RedmineFriendlySupport::QuickComment.stubs(:legacy_active?).returns(false)
    @project = Issue.find(1).project
  end

  def login_member(permissions)
    user = User.generate!
    user.update!(password: 'secret123', password_confirmation: 'secret123', must_change_passwd: false)
    role = Role.generate!(permissions: permissions)
    Member.create!(project: @project, principal: user, roles: [role])
    log_user(user.login, 'secret123')
    user
  end

  def fetch(settings = ON)
    with_settings(plugin_redmine_friendly_support: settings) { get '/issues/1' }
    assert_response :success
  end

  def assert_no_box
    assert_select 'div#rfs-quick-comment', 0
    assert_select 'script[src*=?]', 'friendly_quick_comment', 0
  end

  def test_box_rendered_for_note_author
    login_member([:view_issues, :add_issue_notes])
    saved = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    begin
      fetch
    ensure
      ActionController::Base.allow_forgery_protection = saved
    end
    assert_select 'div#rfs-quick-comment' do
      assert_select 'form#rfs-qc-form[action=?]', '/issues/1' do
        assert_select 'textarea#rfs_qc_notes[name=?]', 'issue[notes]'
        assert_select 'div.rfs-qc-actions span.rfs-qc-hint', text: /Ctrl\+Enter/
        assert_select 'div.rfs-qc-actions button.rfs-qc-submit[type=submit]'
        assert_select 'input[name=_method][value=patch]'
        assert_select 'input[name=authenticity_token]'
      end
      assert_select 'button.rfs-qc-trigger'
    end
    assert_select 'script[src*=?]', 'friendly_quick_comment'
    assert_select 'link[href*=?]', 'friendly_quick_comment'
  end

  def test_order_desc_and_asc
    user = login_member([:view_issues, :add_issue_notes])
    user.pref.comments_sorting = 'desc'
    user.pref.save!
    fetch
    assert_select 'div#rfs-quick-comment[data-order=desc]'
    user.pref.comments_sorting = 'asc'
    user.pref.save!
    fetch
    assert_select 'div#rfs-quick-comment[data-order=asc]'
  end

  def test_no_box_when_feature_off
    login_member([:view_issues, :add_issue_notes])
    fetch('enabled' => '1', 'quick_comment' => '0')
    assert_no_box
  end

  def test_no_box_when_key_missing
    login_member([:view_issues, :add_issue_notes])
    fetch('enabled' => '1')
    assert_no_box
  end

  def test_no_box_when_master_off
    login_member([:view_issues, :add_issue_notes])
    fetch('enabled' => '0', 'quick_comment' => '1')
    assert_no_box
  end

  def test_no_box_without_add_notes
    login_member([:view_issues])
    fetch
    assert_no_box
  end

  def test_no_box_when_legacy_active
    RedmineFriendlySupport::QuickComment.stubs(:legacy_active?).returns(true)
    login_member([:view_issues, :add_issue_notes])
    fetch
    assert_no_box
  end

  def test_no_private_checkbox_without_permission
    login_member([:view_issues, :add_issue_notes])
    fetch
    assert_select 'input#rfs_qc_private', 0
  end

  def test_private_checkbox_with_permission
    login_member([:view_issues, :add_issue_notes, :set_notes_private])
    fetch
    assert_select 'input#rfs_qc_private[name=?][value=?]', 'issue[private_notes]', '1'
  end

  def test_form_is_attachments_host_when_attachments_addable
    login_member([:view_issues, :add_issue_notes])
    fetch
    assert_select 'form#rfs-qc-form[data-redmine-attachments]'
  end
end
