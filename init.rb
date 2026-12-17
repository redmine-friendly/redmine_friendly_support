# frozen_string_literal: true

require File.expand_path('lib/redmine_friendly_support', __dir__)

Redmine::Plugin.register :redmine_friendly_support do
  name 'Redmine Friendly Support'
  author 'Michael Kalus'
  description 'Server-side companion for the Friendly theme: quick issue creation and more.'
  version '0.26.1'
  url 'https://github.com/redmine-friendly/redmine_friendly_support'
  author_url 'https://michaelkalus.cz'
  requires_redmine version_or_higher: '6.0'

  settings default: {
             'enabled' => true,
             'quick_issue_popup' => true,
             'quick_issue_inline_row' => true,
             'drawer_panel' => true,
             'calendar_drag' => true,
             'inline_edit' => true,
             'calendar_start_chips' => 'toggle_hide',
             'mypage_stats' => true,
             'mypage_due_lists' => true,
             'mypage_list_count' => '10',
             'mypage_default_layout' => true,
             'project_overview_tiles' => true,
             'project_overview_subproject_counts' => true,
             'project_overview_member_mode' => 'toggle_groups',
             'default_due_date' => true,
             'default_due_date_days' => '7',
             'after_create' => 'stay',
             'live_search' => true,
             'pinned_issues' => true,
             'issue_layout' => true,
             'quick_comment' => true,
             'default_comments_sorting' => 'desc',
             'default_history_tab' => 'notes',
             'home_page' => 'my_page'
           },
           partial: 'settings/redmine_friendly_support'
end
