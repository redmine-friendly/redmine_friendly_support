# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DefaultDueDateTest < ActiveSupport::TestCase
  def apply(issue, settings = {})
    with_settings plugin_redmine_friendly_support: {
      'enabled' => true, 'default_due_date' => true, 'default_due_date_days' => '7'
    }.merge(settings) do
      RedmineFriendlySupport::DefaultDueDateHook.instance.controller_issues_new_before_save(issue: issue)
    end
  end

  def test_offsets_from_start_date
    [3, 7, 14, 3650].each do |days|
      issue = Issue.new(start_date: Date.new(2026, 12, 30))
      apply(issue, 'default_due_date_days' => days.to_s)
      assert_equal Date.new(2026, 12, 30) + days, issue.due_date
    end
  end

  def test_missing_start_uses_today
    travel_to Time.zone.local(2026, 9, 21, 12) do
      issue = Issue.new(start_date: nil)
      apply(issue)
      assert_equal Date.new(2026, 9, 28), issue.due_date
    end
  end

  def test_explicit_and_invalid_dates_are_preserved
    ['2026-12-31', 'invalid-date'].each do |value|
      issue = Issue.new(due_date: value)
      apply(issue)
      assert_equal value, issue.due_date_before_type_cast
    end
  end

  def test_switches
    %w[enabled default_due_date].each do |key|
      [false, '0', nil].each do |value|
        issue = Issue.new
        apply(issue, key => value)
        assert_nil issue.due_date
      end
    end
  end

  def test_invalid_offsets_fall_back_to_seven
    [nil, '', '0', '-3', '1.5', '7days', '3651', '999999999999', 'abc'].each do |value|
      issue = Issue.new(start_date: Date.new(2026, 9, 21))
      apply(issue, 'default_due_date_days' => value)
      assert_equal Date.new(2026, 9, 28), issue.due_date, value.inspect
    end
  end

  def test_existing_issue_is_unchanged
    issue = Issue.new
    issue.stubs(:new_record?).returns(false)
    apply(issue)
    assert_nil issue.due_date
  end

  def test_missing_issue_is_ignored
    assert_nil apply(nil)
  end
end
