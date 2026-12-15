# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class LiveSearchTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows

  ON = { 'enabled' => true, 'live_search' => true }.freeze

  def search(params, settings = ON)
    with_settings plugin_redmine_friendly_support: settings do
      get '/friendly/search', params: params, headers: { 'Accept' => 'application/json' }
    end
  end

  def json
    JSON.parse(response.body)
  end

  def issue_ids
    json['issues'].map { |i| i['id'] }
  end

  def test_anonymous_is_rejected
    search(q: 'recipe')
    assert_includes [302, 401, 403], response.status
    assert_not_includes response.body, 'recipe'
  end

  def test_disabled_feature_returns_404
    log_user('jsmith', 'jsmith')
    search({ q: 'recipe' }, ON.merge('live_search' => false))
    assert_response 404
  end

  def test_master_switch_off_returns_404
    log_user('jsmith', 'jsmith')
    search({ q: 'recipe' }, ON.merge('enabled' => false))
    assert_response 404
  end

  def test_live_search_defaults_to_on
    assert_equal true, Redmine::Plugin.find(:redmine_friendly_support).settings[:default]['live_search']
  end

  def test_missing_key_in_saved_settings_counts_as_on
    log_user('jsmith', 'jsmith')
    search({ q: 'print recipes' }, { 'enabled' => true, 'drawer_panel' => false })
    assert_response :success
    assert_equal [1], issue_ids
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      get '/projects'
    end
    assert_match(/friendly_search[-.][^"]*\.js/, response.body)
  end

  def test_text_matches_subject_case_insensitively
    log_user('jsmith', 'jsmith')
    search(q: 'PRINT recipes')
    assert_response :success
    assert_equal [1], issue_ids
    item = json['issues'].first
    assert_equal '#1 Cannot print recipes', item['label']
    assert_equal 'eCookbook', item['project']
    assert_equal Issue.find(1).status.name, item['status']
    assert_equal false, item['closed']
  end

  def test_number_with_or_without_hash_finds_by_id
    log_user('jsmith', 'jsmith')
    search(q: '#3')
    assert_equal [3], issue_ids
    search(q: '3')
    assert_equal [3], issue_ids
  end

  def test_single_character_text_returns_nothing
    log_user('jsmith', 'jsmith')
    search(q: 'r')
    assert_response :success
    assert_equal({ 'issues' => [], 'projects' => [] }, json)
  end

  def test_like_wildcards_are_escaped
    log_user('jsmith', 'jsmith')
    search(q: '%%')
    assert_equal [], json['issues']
    assert_equal [], json['projects']
  end

  def test_invisible_issue_is_not_returned
    dlopper = User.find_by_login('dlopper')
    issue = Issue.find(4)
    assert_not issue.visible?(dlopper), 'fixture precondition'
    log_user('dlopper', 'foo')
    search(q: "##{issue.id}")
    assert_equal [], json['issues']
    search(q: issue.subject)
    assert_not_includes issue_ids, issue.id
  end

  def test_visible_issue_from_any_project_is_returned
    jsmith = User.find_by_login('jsmith')
    issue = Issue.find(4)
    assert issue.visible?(jsmith), 'fixture precondition'
    log_user('jsmith', 'jsmith')
    search(q: issue.subject)
    assert_includes issue_ids, issue.id
  end

  def test_open_issues_come_before_closed
    Issue.find(1).update_columns(subject: 'Zebra open')
    Issue.find(8).update_columns(subject: 'Zebra closed', updated_on: 1.minute.from_now)
    assert Issue.find(8).closed?, 'fixture precondition'
    log_user('jsmith', 'jsmith')
    search(q: 'zebra')
    assert_equal [1, 8], issue_ids
    assert_equal true, json['issues'].last['closed']
  end

  def test_issue_results_are_limited
    Issue.update_all(subject: 'Same words')
    log_user('admin', 'admin')
    search(q: 'same words')
    assert_operator Issue.count, :>, 8
    assert_equal 8, issue_ids.size
  end

  def test_projects_match_by_name_and_only_visible_ones
    dlopper = User.find_by_login('dlopper')
    private_project = Project.find(2)
    assert_not private_project.visible?(dlopper), 'fixture precondition'
    log_user('dlopper', 'foo')
    search(q: 'cookbook')
    identifiers = json['projects'].map { |p| p['identifier'] }
    assert_equal 'ecookbook', identifiers.first
    assert_equal 'eCookbook', json['projects'].first['name']
    assert_equal identifiers, identifiers & Project.visible(dlopper).pluck(:identifier)
    search(q: private_project.name)
    assert_equal [], json['projects']
  end

  def test_archived_project_is_not_returned
    Project.find(1).update_column(:status, Project::STATUS_ARCHIVED)
    log_user('admin', 'admin')
    search(q: 'cookbook')
    assert_not_includes json['projects'].map { |p| p['identifier'] }, 'ecookbook'
  end

  def test_current_project_issues_are_ranked_first_but_others_stay
    Issue.find(1).update_columns(subject: 'Kiwi one', updated_on: 1.minute.from_now)
    Issue.find(5).update_columns(subject: 'Kiwi five')
    assert_equal 3, Issue.find(5).project_id, 'fixture precondition'
    log_user('admin', 'admin')
    search(q: 'kiwi')
    assert_equal [1, 5], issue_ids
    search(q: 'kiwi', project: 'subproject1')
    assert_equal [5, 1], issue_ids
  end

  def test_current_project_ranking_includes_subprojects
    Issue.find(1).update_columns(subject: 'Plum one', updated_on: 1.minute.from_now)
    Issue.find(4).update_columns(subject: 'Plum four')
    Issue.find(5).update_columns(subject: 'Plum five', updated_on: 2.minutes.ago)
    log_user('admin', 'admin')
    search(q: 'plum', project: 'onlinestore')
    assert_equal 4, issue_ids.first
    search(q: 'plum', project: 'ecookbook')
    assert_equal [1, 5, 4], issue_ids
  end

  def test_current_project_ranks_projects_too
    log_user('admin', 'admin')
    search(q: 'project', project: 'subproject2')
    assert_equal 'subproject2', json['projects'].first['identifier']
  end

  def test_unknown_or_invisible_project_param_is_ignored
    log_user('dlopper', 'foo')
    search(q: 'cookbook', project: 'onlinestore')
    assert_response :success
    search(q: 'cookbook', project: 'nope')
    assert_response :success
  end

  def test_config_and_assets_injected_for_logged_user
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('quick_issue_popup' => false, 'quick_issue_inline_row' => false, 'drawer_panel' => false) do
      get '/projects'
    end
    raw = response.body[/window\.RedmineFriendlySupportConfig = (\{.*?\});/m, 1]
    cfg = JSON.parse(raw)
    assert_equal true, cfg['features']['liveSearch']
    assert_match %r{/friendly/search\z}, cfg['search']['url']
    assert_match %r{/issues/__ID__\z}, cfg['search']['issueTemplate']
    assert_match %r{/projects/__ID__\z}, cfg['search']['projectTemplate']
    assert cfg['search']['i18n']['all'].include?('%{q}')
    assert_match(/friendly_search[-.][^"]*\.js/, response.body)
    assert_match(/friendly_search[-.][^"]*\.css/, response.body)
  end

  def test_no_assets_when_disabled_or_anonymous
    with_settings plugin_redmine_friendly_support: ON do
      get '/projects'
    end
    assert_no_match(/friendly_search[-.]/, response.body)
    log_user('jsmith', 'jsmith')
    with_settings plugin_redmine_friendly_support: ON.merge('live_search' => false) do
      get '/projects'
    end
    assert_no_match(/friendly_search[-.]/, response.body)
  end
end
