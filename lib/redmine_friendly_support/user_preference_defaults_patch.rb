# frozen_string_literal: true

module RedmineFriendlySupport
  COMMENTS_SORTINGS = %w[asc desc].freeze
  HISTORY_TABS = %w[notes history properties last_tab_visited].freeze

  def self.default_comments_sorting
    plugin_choice('default_comments_sorting', COMMENTS_SORTINGS)
  end

  def self.default_history_tab
    plugin_choice('default_history_tab', HISTORY_TABS)
  end

  def self.plugin_choice(key, allowed)
    enabled? ? stored_choice(key, allowed) : ''
  end

  def self.stored_choice(key, allowed)
    value = Setting.plugin_redmine_friendly_support[key].to_s
    allowed.include?(value) ? value : ''
  end

  # Writes the configured defaults to every active user. Without confirm it
  # only counts what would change. changed/unchanged count values, not users.
  def self.apply_preference_defaults!(confirm: false)
    values = { comments_sorting: default_comments_sorting,
               history_default_tab: default_history_tab }.reject { |_, v| v.blank? }
    counts = { users: 0, changed: 0, unchanged: 0 }
    return counts if values.empty?

    User.active.find_each do |user|
      counts[:users] += 1
      pref = user.pref
      diff = values.reject { |key, value| pref[key].to_s == value }
      counts[:changed] += diff.size
      counts[:unchanged] += values.size - diff.size
      next if diff.empty? || !confirm

      diff.each { |key, value| pref[key] = value }
      pref.save!
    end
    counts
  end

  module UserPreferenceDefaultsPatch
    def comments_sorting
      super.presence || RedmineFriendlySupport.default_comments_sorting.presence
    end

    def history_default_tab
      super.presence || RedmineFriendlySupport.default_history_tab.presence
    end
  end
end

unless UserPreference.include?(RedmineFriendlySupport::UserPreferenceDefaultsPatch)
  UserPreference.prepend(RedmineFriendlySupport::UserPreferenceDefaultsPatch)
end
