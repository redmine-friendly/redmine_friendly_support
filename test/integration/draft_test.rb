# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DraftTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :workflows

  def setup
    role = Role.generate!(permissions: [:view_issues, :add_issues])
    user = User.generate! do |u|
      u.login = 'draft1'; u.password = 'draftpass1'; u.password_confirmation = 'draftpass1'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    log_user('draft1', 'draftpass1')
  end

  def test_draft_is_stored_and_prefills_new_form_then_clears
    # NOTE (test adaptation, same as create_test.rb): Issue.allowed_target_trackers
    # defaults to User.current, which in-process is still AnonymousUser here --
    # log_user only authenticates the test session via real HTTP requests. Use
    # the project's own trackers instead of the permission-filtered scope.
    tracker = Project.find(1).trackers.first
    post '/friendly/quick_issue/draft', params: {
      project_id: 1, subject: 'Draft subj', tracker_id: tracker.id,
      description: 'Long text that must not appear in any URL'
    }
    assert_response :success
    redirect_url = JSON.parse(@response.body)['redirect_url']
    assert redirect_url.present?

    get redirect_url
    assert_response :success
    assert_select 'input#issue_subject[value=?]', 'Draft subj'
    assert_select 'textarea#issue_description', text: /Long text that must not appear/

    # Consumed: a second visit no longer prefills.
    get redirect_url
    assert_select 'input#issue_subject[value=?]', 'Draft subj', count: 0
  end

  # FIX M1: the popup never surfaces a visible priority <select> (see
  # FriendlyQuickIssuesController#bootstrap / friendly_support.js), so a
  # draft's priority_id is routinely blank. Before the fix,
  # IssuesControllerPatch#new overlaid the draft's slice() verbatim,
  # including that blank priority_id, which wiped out the full form's own
  # core default (build_new_issue_from_params already set @issue.priority to
  # IssuePriority.default before this patch runs). Blank values must be
  # dropped from the overlay so the core default survives untouched.
  def test_draft_with_blank_priority_does_not_blank_core_default
    tracker = Project.find(1).trackers.first
    post '/friendly/quick_issue/draft', params: {
      project_id: 1, subject: 'No priority set', tracker_id: tracker.id
      # priority_id intentionally omitted -- this is what the popup sends
      # today since it has no visible priority control.
    }
    assert_response :success
    redirect_url = JSON.parse(@response.body)['redirect_url']

    get redirect_url
    assert_response :success
    default_priority = IssuePriority.default
    assert default_priority, 'fixtures must provide a default issue priority for this test to be meaningful'
    assert_select "select#issue_priority_id option[value='#{default_priority.id}'][selected]"
  end
end
