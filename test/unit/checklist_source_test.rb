# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class ChecklistSourceTest < ActiveSupport::TestCase
  fixtures :projects, :users, :roles, :members, :member_roles, :issues,
           :issue_statuses, :trackers, :enabled_modules, :enumerations

  def test_available_reflects_backend_presence
    assert_equal RedmineFriendlySupport::ChecklistSource.friendly? || defined?(::Checklist).present?,
                 RedmineFriendlySupport::ChecklistSource.available?
  end

  def test_items_for_returns_empty_array_without_backend
    skip 'Checklist backend installed; absent-path not exercised' if RedmineFriendlySupport::ChecklistSource.available?
    assert_equal [], RedmineFriendlySupport::ChecklistSource.items_for(Issue.find(1))
  end

  def test_find_item_returns_nil_without_backend
    skip 'Checklist backend installed' if RedmineFriendlySupport::ChecklistSource.available?
    assert_nil RedmineFriendlySupport::ChecklistSource.find_item(Issue.find(1), 1)
  end

  # Present-path cases (the test instance has the RedmineUP Checklist model
  # installed, so these run rather than skip). RedmineUP mixes in
  # non-checkable "section" header rows (is_section = true) alongside real
  # checkable items -- both items_for and find_item must exclude them so
  # sections never render as toggleable checkboxes and never skew the
  # x/y done count (see task-4 rulings).
  def test_items_for_excludes_section_rows
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    section = ::Checklist.create!(issue_id: issue.id, subject: 'A section', position: 1, is_section: true)
    item = ::Checklist.create!(issue_id: issue.id, subject: 'Real item', is_done: false, position: 2, is_section: false)

    result = RedmineFriendlySupport::ChecklistSource.items_for(issue)

    assert_equal [{ id: item.id, subject: 'Real item', checked: false, togglable: false }], result
    refute(result.any? { |i| i[:id] == section.id })
  end

  def test_items_for_includes_null_is_section_rows_as_normal_items
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    item = ::Checklist.create!(issue_id: issue.id, subject: 'Legacy item', is_done: false, position: 1, is_section: nil)

    result = RedmineFriendlySupport::ChecklistSource.items_for(issue)

    assert_includes result, { id: item.id, subject: 'Legacy item', checked: false, togglable: false }
  end

  def test_find_item_finds_null_is_section_rows
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    item = ::Checklist.create!(issue_id: issue.id, subject: 'Legacy item', is_done: false, position: 1, is_section: nil)

    assert_equal item, RedmineFriendlySupport::ChecklistSource.find_item(issue, item.id)
  end

  def test_find_item_excludes_section_rows
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    section = ::Checklist.create!(issue_id: issue.id, subject: 'A section', position: 1, is_section: true)

    assert_nil RedmineFriendlySupport::ChecklistSource.find_item(issue, section.id)
  end

  def test_find_item_scoped_to_issue
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    other_issue = Issue.find(2)
    item = ::Checklist.create!(issue_id: other_issue.id, subject: 'Other issue item', is_done: false, position: 1, is_section: false)

    assert_nil RedmineFriendlySupport::ChecklistSource.find_item(issue, item.id)
    assert_equal item, RedmineFriendlySupport::ChecklistSource.find_item(other_issue, item.id)
  end

  def test_toggle_flips_is_done
    skip 'RedmineUP backend not active' unless RedmineFriendlySupport::ChecklistSource.legacy?
    issue = Issue.find(1)
    item = ::Checklist.create!(issue_id: issue.id, subject: 'Toggle me', is_done: false, position: 1, is_section: false)

    RedmineFriendlySupport::ChecklistSource.toggle(item, User.find(2))

    assert_equal true, item.reload.is_done
  end
end
