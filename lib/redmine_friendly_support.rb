# frozen_string_literal: true

require_relative 'redmine_friendly_support/issues_controller_patch'
require_relative 'redmine_friendly_support/hooks'
require_relative 'redmine_friendly_support/default_due_date_hook'
require_relative 'redmine_friendly_support/checklist_source'
require_relative 'redmine_friendly_support/due_filters'
require_relative 'redmine_friendly_support/my_page_layout_patch'
require_relative 'redmine_friendly_support/my_page_due_list'
require_relative 'redmine_friendly_support/my_page_pinned_list'
require_relative 'redmine_friendly_support/my_page_stats'
require_relative 'redmine_friendly_support/project_overview_stats'
require_relative 'redmine_friendly_support/subproject_counts'
require_relative 'redmine_friendly_support/member_groups'
require_relative 'redmine_friendly_support/quick_search'
require_relative 'redmine_friendly_support/pinned_issues'
require_relative 'redmine_friendly_support/issue_query_pinned_filter'
require_relative 'redmine_friendly_support/user_preference_defaults_patch'
require_relative 'redmine_friendly_support/user_defaults_patch'
require_relative 'redmine_friendly_support/description_html'
require_relative 'redmine_friendly_support/inline_fields'
require_relative 'redmine_friendly_support/companions'
require_relative 'redmine_friendly_support/home_page_redirect'
require_relative 'redmine_friendly_support/quick_comment'

module RedmineFriendlySupport
  # Master on/off: the whole plugin is inert when this is false.
  def self.enabled?
    flag?('enabled')
  end

  # Per-feature flag, still gated by the master switch.
  def self.feature?(key)
    enabled? && flag?(key)
  end

  # Live topbar search. Settings saved before 0.8.0 lack the key.
  def self.live_search?
    enabled? && default_on_flag?('live_search')
  end

  # My Page due-list blocks and default layout. Settings saved before these
  # keys existed lack them, so a missing key means on.
  def self.mypage_due_lists?
    enabled? && default_on_flag?('mypage_due_lists')
  end

  def self.mypage_default_layout?
    enabled? && default_on_flag?('mypage_default_layout')
  end

  # Nested-subproject badges on the project overview (theme reads the data).
  def self.subproject_counts?
    enabled? && default_on_flag?('project_overview_subproject_counts')
  end

  def self.mypage_stats?
    enabled? && default_on_flag?('mypage_stats')
  end

  def self.drawer_panel?
    enabled? && default_on_flag?('drawer_panel')
  end

  def self.inline_edit?
    feature?('inline_edit')
  end

  MYPAGE_LIST_COUNT_DEFAULT = 10
  MYPAGE_LIST_COUNT_MAX = 50

  def self.mypage_list_count
    value = Integer(Setting.plugin_redmine_friendly_support['mypage_list_count'].to_s, 10)
    value.between?(1, MYPAGE_LIST_COUNT_MAX) ? value : MYPAGE_LIST_COUNT_DEFAULT
  rescue ArgumentError, TypeError
    MYPAGE_LIST_COUNT_DEFAULT
  end

  # Redmine does not merge new defaults into an already saved settings hash,
  # so a key missing from it is treated as on.
  def self.default_on_flag?(key)
    settings = Setting.plugin_redmine_friendly_support
    settings = {} unless settings.respond_to?(:key?)
    return true unless settings.key?(key) || settings.key?(key.to_sym)

    flag?(key)
  end

  # Issue calendar start chips: 'show' (core, no toggle), 'toggle_show' or
  # 'toggle_hide' (users get a "due dates only" toggle; the suffix is the
  # default for users who have not chosen yet).
  CALENDAR_START_CHIP_MODES = %w[show toggle_show toggle_hide].freeze
  CALENDAR_DUE_ONLY_PREF = :friendly_calendar_due_only

  def self.calendar_start_chips
    mode = Setting.plugin_redmine_friendly_support['calendar_start_chips'].to_s
    CALENDAR_START_CHIP_MODES.include?(mode) ? mode : 'show'
  end

  def self.calendar_due_only_toggle?
    enabled? && calendar_start_chips != 'show'
  end

  # Effective "due dates only" state for a user: their stored choice, else
  # the admin default of the current mode.
  def self.calendar_due_only?(user)
    return false unless calendar_due_only_toggle?

    stored = user.logged? ? user.pref[CALENDAR_DUE_ONLY_PREF].to_s : ''
    return stored == '1' if %w[1 0].include?(stored)

    calendar_start_chips == 'toggle_hide'
  end

  # Project overview members card: 'off' (core only), 'toggle_all' or
  # 'toggle_groups' (users get an All/Groups toggle; the suffix is the default
  # for users who have not chosen yet). Missing or invalid means toggle_all.
  MEMBER_MODES = %w[off toggle_all toggle_groups].freeze
  MEMBER_MODE_PREF = :friendly_member_mode

  def self.member_mode_setting
    settings = Setting.plugin_redmine_friendly_support
    mode = settings.respond_to?(:[]) ? settings['project_overview_member_mode'].to_s : ''
    MEMBER_MODES.include?(mode) ? mode : 'toggle_all'
  end

  def self.member_mode_toggle?
    enabled? && member_mode_setting != 'off'
  end

  def self.member_mode(user)
    stored = user.logged? ? user.pref[MEMBER_MODE_PREF].to_s : ''
    return stored if %w[all groups].include?(stored)

    member_mode_setting == 'toggle_groups' ? 'groups' : 'all'
  end

  def self.flag?(key)
    %w[1 true].include?(Setting.plugin_redmine_friendly_support[key].to_s)
  end
end

# NOTE on timing: Redmine's own Redmine::PluginLoader loads every plugin's
# init.rb (and anything it requires, including this file) from INSIDE ITS
# OWN Rails.application.config.to_prepare block (see
# lib/redmine/plugin_loader.rb). By the time this file runs, we are already
# executing inside the app's first :run_prepare_callbacks pass, which happens
# AFTER Rails::Application::Finisher's :add_to_prepare_blocks step has
# already snapshotted config.to_prepare_blocks into real
# ActiveSupport::Reloader callbacks. Registering another
# Rails.application.config.to_prepare block from here is therefore a no-op:
# it gets appended too late to ever be picked up (verified empirically: the
# prepend never lands on IssuesController, even after a fresh boot).
#
# IssuesController is still perfectly safe to reference and prepend onto
# directly here: Zeitwerk autoloading is already fully configured long
# before plugin init.rb files are evaluated, so the constant resolves
# normally. Apply the patch immediately, guarded against double-prepend
# (Redmine's plugin loader can run this file more than once, e.g. under
# app reloads in development).
unless IssuesController.include?(RedmineFriendlySupport::IssuesControllerPatch)
  IssuesController.prepend(RedmineFriendlySupport::IssuesControllerPatch)
end

RedmineFriendlySupport.install_my_page_layout_patch!

RedmineFriendlySupport::HomePageRedirect.install!

# after_initialize, not now: plugins patching IssueQuery with alias_method in
# after_plugins_loaded (additionals, additional_tags) would otherwise alias
# over this prepend and recurse forever (SystemStackError).
Rails.configuration.after_initialize do
  unless IssueQuery.include?(RedmineFriendlySupport::IssueQueryPinnedFilter)
    IssueQuery.prepend(RedmineFriendlySupport::IssueQueryPinnedFilter)
  end
end
