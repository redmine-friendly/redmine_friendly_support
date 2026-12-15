# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

# Live search fills free issue slots with issues whose checklist matches.
# Skipped when redmine_friendly_checklists is not installed.
class LiveSearchChecklistTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members,
           :member_roles, :trackers, :projects_trackers, :enabled_modules,
           :enumerations, :issue_statuses, :issues, :workflows

  ON = { 'enabled' => true, 'live_search' => true }.freeze

  def setup
    skip 'redmine_friendly_checklists not installed' unless defined?(::FriendlyChecklistItem)
    Role.find(1).add_permission!(:view_friendly_checklists)
  end

  def item(issue_id, subject, attrs = {})
    FriendlyChecklistItem.create!({ issue_id: issue_id, subject: subject, position: 1 }.merge(attrs))
  end

  def search(q, checklists: '1')
    with_settings plugin_redmine_friendly_support: ON, plugin_redmine_friendly_checklists: { 'enabled' => checklists } do
      get '/friendly/search', params: { q: q }, headers: { 'Accept' => 'application/json' }
    end
    assert_response :success
    JSON.parse(response.body)['issues']
  end

  def test_checklist_match_comes_after_subject_matches_with_item_text
    Issue.find(2).update_columns(subject: 'Zxq in subject')
    item(1, 'Otestovat zxq hledani')
    log_user('jsmith', 'jsmith')
    issues = search('ZXQ')
    assert_equal [2, 1], issues.map { |i| i['id'] }
    assert_nil issues.first['checklist']
    assert_equal 'Otestovat zxq hledani', issues.last['checklist']
    assert_equal '#1 Cannot print recipes', issues.last['label']
  end

  def test_issue_matching_subject_and_checklist_is_listed_once
    item(1, 'print recipes again')
    log_user('jsmith', 'jsmith')
    issues = search('print recipes')
    assert_equal [1], issues.map { |i| i['id'] }
    assert_nil issues.first['checklist']
  end

  def test_shows_first_matching_item_by_position
    item(1, 'zxq later', position: 3)
    item(1, 'no match', position: 1)
    item(1, 'zxq first', position: 2)
    log_user('jsmith', 'jsmith')
    assert_equal 'zxq first', search('zxq').first['checklist']
  end

  def test_section_heading_matches
    item(1, 'Faze zxq', is_section: true)
    log_user('jsmith', 'jsmith')
    assert_equal [1], search('zxq').map { |i| i['id'] }
  end

  def test_requires_checklist_permission
    Role.find(1).remove_permission!(:view_friendly_checklists)
    item(1, 'zxq hidden')
    log_user('jsmith', 'jsmith')
    assert_equal [], search('zxq')
  end

  def test_invisible_issue_is_not_returned
    dlopper = User.find_by_login('dlopper')
    assert_not Issue.find(4).visible?(dlopper), 'fixture precondition'
    item(4, 'zxq private')
    log_user('dlopper', 'foo')
    assert_equal [], search('zxq')
  end

  def test_disabled_checklists_are_not_searched
    item(1, 'zxq off')
    log_user('jsmith', 'jsmith')
    assert_equal [], search('zxq', checklists: '0')
  end

  def test_total_issue_limit_is_kept
    Issue.find_each { |i| item(i.id, "zxq #{i.id}") }
    Issue.find(2).update_columns(subject: 'Zxq subject')
    log_user('admin', 'admin')
    issues = search('zxq')
    assert_operator Issue.count, :>, 8
    assert_equal 8, issues.size
    assert_equal 2, issues.first['id']
    assert_equal issues.map { |i| i['id'] }.uniq, issues.map { |i| i['id'] }
  end

  def test_number_query_does_not_search_checklists
    item(1, 'see 3')
    log_user('jsmith', 'jsmith')
    assert_equal [3], search('3').map { |i| i['id'] }
  end
end
