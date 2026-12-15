# frozen_string_literal: true

module RedmineFriendlySupport
  # Core reads the comment order through User#wants_comments_in_reverse_order?,
  # which checks the raw stored value; route it through the pref accessor so the
  # admin default from UserPreferenceDefaultsPatch applies there too.
  module UserDefaultsPatch
    def wants_comments_in_reverse_order?
      pref.comments_sorting == 'desc'
    end
  end
end

unless User.include?(RedmineFriendlySupport::UserDefaultsPatch)
  User.prepend(RedmineFriendlySupport::UserDefaultsPatch)
end
