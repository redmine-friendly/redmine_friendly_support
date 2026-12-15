# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

# Session-only endpoints must not treat a format param as an API request: with
# ?format=json the session is honoured and the CSRF token is still verified
# (422 without it). Defense in depth; on core alone such a request was
# anonymous (403).
class SessionEndpointsCsrfTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows, :watchers,
           :groups_users, :user_preferences

  ON = {
    'enabled' => true, 'calendar_drag' => true, 'inline_edit' => true, 'pinned_issues' => true,
    'live_search' => true, 'quick_issue_popup' => true, 'drawer_panel' => true,
    'calendar_start_chips' => 'toggle_hide', 'project_overview_member_mode' => 'toggle_all'
  }.freeze
  JSON_H = { 'Accept' => 'application/json' }.freeze

  def setup
    @login = 'jsmith'
    @password = 'jsmith'
    Issue.find(1).update_columns(start_date: Date.new(2026, 9, 10), due_date: Date.new(2026, 9, 15),
                                 status_id: 1, assigned_to_id: nil)
    log_user(@login, @password)
  end

  def with_forgery_protection
    saved = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    with_settings(plugin_redmine_friendly_support: ON) { yield }
  ensure
    ActionController::Base.allow_forgery_protection = saved
  end

  # A rejected request makes core reset the session, so log in again (with
  # protection off, the login form is token-protected too) before the
  # positive case.
  def csrf_token
    ActionController::Base.allow_forgery_protection = false
    log_user(@login, @password)
    ActionController::Base.allow_forgery_protection = true
    get '/my/page'
    css_select('meta[name="csrf-token"]').first['content']
  end

  def pref(key)
    User.find(2).pref[key]
  end

  # Core answers a rejected token with an empty 422 for non-HTML requests; a
  # controller-level validation error would carry a JSON body instead.
  def assert_csrf_rejected
    assert_response 422
    assert response.body.blank?, "expected core's empty CSRF rejection, got: #{response.body[0, 120]}"
  end

  def test_calendar_preference_requires_token
    with_forgery_protection do
      patch '/friendly/calendar/preferences?format=json', params: { due_only: '0' }, headers: JSON_H
      assert_csrf_rejected
      assert_nil pref(RedmineFriendlySupport::CALENDAR_DUE_ONLY_PREF).presence
      patch '/friendly/calendar/preferences', params: { due_only: '0' },
                                              headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
      assert_equal '0', pref(RedmineFriendlySupport::CALENDAR_DUE_ONLY_PREF)
    end
  end

  def test_member_mode_preference_requires_token
    with_forgery_protection do
      patch '/friendly/member_mode/preferences?format=json', params: { mode: 'groups' }, headers: JSON_H
      assert_csrf_rejected
      assert_nil pref(RedmineFriendlySupport::MEMBER_MODE_PREF).presence
      patch '/friendly/member_mode/preferences', params: { mode: 'groups' },
                                                 headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
      assert_equal 'groups', pref(RedmineFriendlySupport::MEMBER_MODE_PREF)
    end
  end

  def test_issue_dates_require_token
    with_forgery_protection do
      patch '/friendly/issues/1/dates?format=json', params: { issue: { due_date: '2026-09-20' } }, headers: JSON_H
      assert_csrf_rejected
      assert_equal Date.new(2026, 9, 15), Issue.find(1).due_date
      patch '/friendly/issues/1/dates', params: { issue: { due_date: '2026-09-20' } },
                                        headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
      assert_equal Date.new(2026, 9, 20), Issue.find(1).due_date
    end
  end

  def test_inline_edit_requires_token
    with_forgery_protection do
      lock = Issue.find(1).lock_version
      patch '/friendly/issues/1/inline/subject?format=json',
            params: { issue: { subject: 'Hacked', lock_version: lock } }, headers: JSON_H
      assert_csrf_rejected
      assert_not_equal 'Hacked', Issue.find(1).subject
      patch '/friendly/issues/1/inline/subject',
            params: { issue: { subject: 'Fine', lock_version: lock } },
            headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
      assert_equal 'Fine', Issue.find(1).subject
    end
  end

  def test_quick_issue_create_requires_token
    tracker = Project.find(1).trackers.first
    params = { project_id: 1, subject: 'Csrf quick', tracker_id: tracker.id }
    with_forgery_protection do
      assert_no_difference 'Issue.count' do
        post '/friendly/quick_issue?format=json', params: params, headers: JSON_H
      end
      assert_csrf_rejected
      assert_difference 'Issue.count', 1 do
        post '/friendly/quick_issue', params: params, headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      end
      assert_response :success
    end
  end

  def test_quick_issue_draft_requires_token
    with_forgery_protection do
      post '/friendly/quick_issue/draft?format=json', params: { project_id: 1, subject: 'Draft' }, headers: JSON_H
      assert_csrf_rejected
      post '/friendly/quick_issue/draft', params: { project_id: 1, subject: 'Draft' },
                                          headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
    end
  end

  def test_pins_require_token
    with_forgery_protection do
      post '/friendly/pins/1?format=json', headers: JSON_H
      assert_csrf_rejected
      assert_empty RedmineFriendlySupport::PinnedIssues.raw_ids(User.find(2))
      post '/friendly/pins/1', headers: JSON_H.merge('X-CSRF-Token' => csrf_token)
      assert_response :success
      assert_equal [1], RedmineFriendlySupport::PinnedIssues.raw_ids(User.find(2)).map(&:to_i)
    end
  end

  def test_search_with_format_param_is_served_from_the_session
    with_forgery_protection do
      get '/friendly/search?format=json&q=recipe', headers: JSON_H
      assert_response :success
      assert JSON.parse(response.body).key?('issues')
    end
  end

  def checklist_user
    role = Role.generate!(permissions: %i[view_issues view_friendly_checklists done_friendly_checklists
                                          edit_friendly_checklists])
    user = User.generate! do |u|
      u.login = 'csrf_ck'; u.password = 'csrfpass12'; u.password_confirmation = 'csrfpass12'
      u.must_change_passwd = false
    end
    Member.create!(principal: user, project: Project.find(1), roles: [role])
    @login = 'csrf_ck'
    @password = 'csrfpass12'
    post '/logout'
    log_user(@login, @password)
  end

  def with_checklist_backend(&block)
    skip 'redmine_friendly_checklists not installed' unless defined?(::FriendlyChecklists)
    checklist_user
    with_settings(plugin_redmine_friendly_checklists: { 'enabled' => '1' }) { with_forgery_protection(&block) }
  end

  def test_checklist_toggle_requires_token
    with_checklist_backend do
      item = FriendlyChecklistItem.create!(issue_id: 1, subject: 'x', is_done: false, is_section: false, position: 1)
      post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle?format=json", headers: JSON_H
      assert_csrf_rejected
      assert_equal false, item.reload.is_done
      post "/friendly/issue_drawer/1/checklist/#{item.id}/toggle", headers: { 'X-CSRF-Token' => csrf_token }
      assert_response :success
      assert_equal true, item.reload.is_done
    end
  end

  def test_checklist_add_requires_token
    with_checklist_backend do
      assert_no_difference 'FriendlyChecklistItem.count' do
        post '/friendly/issue_drawer/1/checklist?format=json', params: { text: 'new item' }, headers: JSON_H
      end
      assert_csrf_rejected
      assert_difference 'FriendlyChecklistItem.count', 1 do
        post '/friendly/issue_drawer/1/checklist', params: { text: 'new item' },
                                                   headers: { 'X-CSRF-Token' => csrf_token }
      end
      assert_response :success
    end
  end

  def test_every_friendly_controller_is_session_only
    controllers = Dir[File.expand_path('../../app/controllers/friendly_*_controller.rb', __dir__)].map do |f|
      File.basename(f, '.rb').camelize.constantize
    end
    assert_operator controllers.size, :>=, 8
    controllers.each do |klass|
      assert_includes klass.ancestors, FriendlySessionOnlyEndpoint, klass.name
      assert_equal FriendlySessionOnlyEndpoint, klass.instance_method(:api_request?).owner, klass.name
    end
  end
end
