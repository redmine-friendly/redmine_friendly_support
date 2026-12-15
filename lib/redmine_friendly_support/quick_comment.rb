# frozen_string_literal: true

module RedmineFriendlySupport
  # Quick comment box on the issue page. Steps aside while the legacy
  # redmine_quick_comment plugin is installed and enabled.
  module QuickComment
    module_function

    def legacy_active?
      Redmine::Plugin.installed?(:redmine_quick_comment) &&
        %w[1 true].include?(legacy_settings['enabled'].to_s)
    end

    def legacy_settings
      Setting.plugin_redmine_quick_comment || {}
    end

    def show?(issue, user)
      RedmineFriendlySupport.feature?('quick_comment') &&
        issue.notes_addable?(user) && !legacy_active?
    end
  end
end
