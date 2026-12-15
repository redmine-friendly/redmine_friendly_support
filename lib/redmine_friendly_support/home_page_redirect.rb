# frozen_string_literal: true

module RedmineFriendlySupport
  # Instance home page (setting home_page): where a signed-in user lands when
  # opening "/" (WelcomeController#index). Anonymous users and 'core' keep the
  # core welcome page. Missing or invalid setting means my_page.
  module HomePageRedirect
    TARGETS = {
      'my_page' => :my_page_path,
      'my_work' => :my_work_path,
      'projects' => :projects_path,
      'issues' => :issues_path
    }.freeze
    CHOICES = (%w[core] + TARGETS.keys).freeze
    DEFAULT = 'my_page'

    def self.setting
      settings = Setting.plugin_redmine_friendly_support
      value = settings.respond_to?(:[]) ? settings['home_page'].to_s : ''
      CHOICES.include?(value) ? value : DEFAULT
    end

    def self.my_work_available?
      RedmineFriendlySupport::Companions.my_work?
    end

    # Route helper name to redirect to, or nil for the core welcome page.
    def self.target_for(user)
      return nil unless RedmineFriendlySupport.enabled? && user.logged?

      choice = setting
      return nil if choice == 'core'

      choice = DEFAULT if choice == 'my_work' && !my_work_available?
      TARGETS[choice]
    end

    # before_action, not prepend: an alias_method chain on #index (e.g. the
    # legacy redmine_home_page_redirector) plus prepend recurses forever.
    module WelcomeControllerPatch
      private

      def friendly_home_page_redirect
        target = RedmineFriendlySupport::HomePageRedirect.target_for(User.current)
        redirect_to(send(target)) if target
      end
    end

    def self.install!
      return if WelcomeController.include?(WelcomeControllerPatch)

      WelcomeController.include(WelcomeControllerPatch)
      WelcomeController.before_action :friendly_home_page_redirect, only: :index
    end
  end
end
