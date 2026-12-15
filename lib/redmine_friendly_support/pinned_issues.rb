# frozen_string_literal: true

module RedmineFriendlySupport
  # Per-user pinned issues stored in UserPreference#others as an ordered
  # array of issue ids. Every write is a read-modify-write serialized by a
  # row lock on the user (the preference row may not exist yet, and
  # user_preferences.user_id has no unique index). Never call User#lock!:
  # in Redmine it locks the account.
  module PinnedIssues
    PREF_KEY = :friendly_pinned_issue_ids
    MAX = 50
    MAX_REQUEST = 100

    module_function

    def enabled?
      RedmineFriendlySupport.enabled? && RedmineFriendlySupport.default_on_flag?('pinned_issues')
    end

    def normalize(values)
      Array(values).filter_map do |v|
        if v.is_a?(Integer)
          v
        elsif v.is_a?(String) && v.match?(/\A\d+\z/)
          v.to_i
        end
      end.select(&:positive?).uniq
    end

    def raw_ids(user)
      return [] unless user&.logged?

      normalize(user.pref[PREF_KEY]).first(MAX)
    end

    def issues(user)
      ids = raw_ids(user)
      return [] if ids.empty?

      found = Issue.visible(user).where(id: ids).includes(:project, :status).index_by(&:id)
      ids.filter_map { |id| found[id] }
    end

    def pinned?(user, issue)
      raw_ids(user).include?(issue.id)
    end

    def pin!(user, issues)
      result = { added: [], already: [], skipped_limit: [] }
      return result unless user&.logged?

      candidates = Array(issues).select { |issue| issue.visible?(user) }
      write(user) do |ids|
        visible = Issue.visible(user).where(id: ids).pluck(:id)
        ids.select! { |id| visible.include?(id) }
        candidates.each do |issue|
          if ids.include?(issue.id)
            result[:already] << issue.id
          elsif ids.length < MAX
            ids << issue.id
            result[:added] << issue.id
          else
            result[:skipped_limit] << issue.id
          end
        end
      end
      result
    end

    def unpin!(user, ids)
      return 0 unless user&.logged?

      remove = normalize(ids)
      removed = 0
      write(user) do |current|
        before = current.length
        current.reject! { |id| remove.include?(id) }
        removed = before - current.length
      end
      removed
    end

    def write(user)
      User.transaction do
        User.lock.find(user.id)
        pref = UserPreference.find_by(user_id: user.id) || UserPreference.new(user: user)
        ids = normalize(pref[PREF_KEY]).first(MAX)
        yield ids
        pref[PREF_KEY] = ids
        pref.save!
      end
      user.association(:preference).reset
    end
  end
end
