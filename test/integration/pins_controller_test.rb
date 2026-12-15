# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PinsControllerTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'pinned_issues' => true }.freeze
  JSON_H = { 'Accept' => 'application/json' }.freeze
  P = RedmineFriendlySupport::PinnedIssues

  def pins
    P.raw_ids(User.find(2))
  end

  def with_forgery_protection
    saved = ActionController::Base.allow_forgery_protection
    ActionController::Base.allow_forgery_protection = true
    yield
  ensure
    ActionController::Base.allow_forgery_protection = saved
  end

  def csrf_token
    get '/my/page'
    css_select('meta[name="csrf-token"]').first['content']
  end

  def test_html_pin_and_unpin_redirect_with_flash
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1', params: { back_url: '/issues/1' }
      assert_redirected_to '/issues/1'
      assert_equal [1], pins
      assert flash[:notice].present?
      delete '/friendly/pins/1'
      assert_redirected_to '/my/page'
      assert_equal [], pins
    end
  end

  def test_foreign_back_url_is_ignored
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1', params: { back_url: 'https://evil.example/x' }
      assert_redirected_to '/issues/1'
    end
  end

  def test_json_via_accept
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1', headers: JSON_H
      assert_response :success
      body = JSON.parse(response.body)
      assert_equal true, body['pinned']
      assert_equal 1, body['count']
      assert_equal({ 'id' => 1, 'subject' => Issue.find(1).subject,
                     'project' => Issue.find(1).project.name, 'url' => '/issues/1' }, body['pins'].first)
      delete '/friendly/pins/1', headers: JSON_H
      assert_equal false, JSON.parse(response.body)['pinned']
    end
  end

  def test_json_suffix_is_not_routed
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1.json'
      assert_response :not_found
    end
  end

  def test_csrf_enforced_for_json_and_format_params
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      with_forgery_protection do
        post '/friendly/pins/1', headers: JSON_H
        assert_response 422
        post '/friendly/pins/1?format=json'
        assert_response 422
        post '/friendly/pins/1?format=xml'
        assert_response 422
        assert_equal [], pins
      end
    end
  end

  def test_valid_token_passes
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      with_forgery_protection do
        token = csrf_token
        post '/friendly/pins/1', headers: JSON_H.merge('X-CSRF-Token' => token)
        assert_response :success
        assert_equal [1], pins
      end
    end
  end

  def test_anonymous
    with_settings plugin_redmine_friendly_support: ON do
      post '/friendly/pins/1', headers: JSON_H
      assert_response 401
      post '/friendly/pins/1'
      assert_response :redirect
      assert_match %r{/login}, response.location
    end
  end

  def test_anonymous_with_login_required
    with_settings plugin_redmine_friendly_support: ON, login_required: '1' do
      post '/friendly/pins/1', headers: JSON_H
      assert_response 401
      assert JSON.parse(response.body).key?('error')
      post '/friendly/pins/1'
      assert_response :redirect
      assert_match %r{/login}, response.location
    end
  end

  def test_invisible_issue_is_404_but_can_be_unpinned
    hidden = Project.generate!(is_public: false)
    secret = Issue.generate!(project: hidden)
    u = User.find(2)
    u.pref[P::PREF_KEY] = [secret.id]
    u.pref.save!
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post "/friendly/pins/#{secret.id}", headers: JSON_H
      assert_response :not_found
      delete "/friendly/pins/#{secret.id}"
      assert_redirected_to '/my/page'
      assert_equal [], UserPreference.find_by(user_id: 2)[P::PREF_KEY]
    end
  end

  def test_disabled_feature_is_404
    with_settings plugin_redmine_friendly_support: ON.merge('pinned_issues' => '0') do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1', headers: JSON_H
      assert_response :not_found
    end
  end

  def test_limit_returns_422_with_message
    u = User.find(2)
    u.pref[P::PREF_KEY] = Array.new(50) { Issue.generate!(project_id: 1, author: u).id }
    u.pref.save!
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins/1', headers: JSON_H
      assert_response 422
      body = JSON.parse(response.body)
      assert_match(/50/, body['error'])
      assert_equal false, body['pinned']
    end
  end

  def test_bulk_pin_keeps_request_order_and_unpin
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins', params: { ids: %w[3 1 2] }, headers: JSON_H
      assert_response :success
      body = JSON.parse(response.body)
      assert_equal 3, body['added']
      assert_equal [3, 1, 2], pins
      delete '/friendly/pins', params: { ids: %w[1 2], back_url: '/issues' }
      assert_redirected_to '/issues'
      assert_equal [3], pins
    end
  end

  def test_bulk_rejects_oversized_or_empty_requests
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/friendly/pins', params: { ids: (1..101).map(&:to_s) }, headers: JSON_H
      assert_response 422
      post '/friendly/pins', params: { ids: ['x'] }, headers: JSON_H
      assert_response 422
      post '/friendly/pins', headers: JSON_H
      assert_response 422
    end
  end
end
