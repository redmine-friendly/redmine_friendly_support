# frozen_string_literal: true

module RedmineFriendlySupport
  # Optional sibling plugins. Each check is duck-typed so a missing, disabled
  # or incompatible plugin simply turns the integration off.
  module Companions
    module_function

    def my_work?
      Redmine::Plugin.installed?(:redmine_friendly_my_work) &&
        defined?(::MyWork) && ::MyWork.respond_to?(:enabled?) && ::MyWork.enabled?
    end

    def recurring_tasks?
      Redmine::Plugin.installed?(:redmine_friendly_recurring_tasks) &&
        defined?(::FriendlyRecurringTasks) &&
        %i[enabled? mode_options unit_options].all? { |m| ::FriendlyRecurringTasks.respond_to?(m) } &&
        ::FriendlyRecurringTasks.enabled?
    end

    def personal_task_config(routes)
      return nil unless my_work? && %i[my_work_tasks_path my_work_view_path].all? { |m| routes.respond_to?(m) }

      { url: routes.my_work_tasks_path, listUrl: routes.my_work_view_path(view: 'all'),
        inboxUrl: routes.my_work_view_path(view: 'inbox'), checklist: my_work_checklist? }
    end

    def my_work_checklist?
      defined?(::MyWork::TaskChecklist) && ::MyWork::TaskChecklist.respond_to?(:available?) &&
        ::MyWork::TaskChecklist.available? ? true : false
    end

    def recurrence_config
      return nil unless recurring_tasks?

      {
        modes: ::FriendlyRecurringTasks.mode_options.map { |label, value| { id: value, name: label } },
        units: ::FriendlyRecurringTasks.unit_options.map { |label, value| { id: value, name: label } },
        i18n: { repeat: ::I18n.t(:frt_label_repeat), every: ::I18n.t(:frt_label_every) }
      }
    end
  end
end
