# frozen_string_literal: true

module RedmineFriendlySupport
  # Default My Page layout for users without a stored layout (core falls back
  # to Redmine::MyPage.default_layout on every read). Evaluated per call so it
  # follows the plugin switches; plugin off => core default.
  module MyPageLayoutPatch
    DUE_LISTS = %w[friendly_overdue friendly_this_week friendly_next_week].freeze

    def default_layout
      return super unless RedmineFriendlySupport.mypage_default_layout?

      layout = {}
      layout['top'] = ['friendly_stats'] if RedmineFriendlySupport.mypage_stats?
      layout['left'] = RedmineFriendlySupport.mypage_due_lists? ? DUE_LISTS.dup : ['issuesassignedtome']
      layout['right'] = ['activity']
      layout
    end
  end

  def self.install_my_page_layout_patch!
    return if Redmine::MyPage.singleton_class.include?(MyPageLayoutPatch)

    Redmine::MyPage.singleton_class.prepend(MyPageLayoutPatch)
  end
end
