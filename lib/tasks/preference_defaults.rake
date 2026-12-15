# frozen_string_literal: true

namespace :redmine_friendly_support do
  desc 'Write the plugin default comment order / history tab to all active users (CONFIRM=1 to write, otherwise dry run)'
  task apply_preference_defaults: :environment do
    confirm = ENV['CONFIRM'] == '1'
    counts = RedmineFriendlySupport.apply_preference_defaults!(confirm: confirm)
    mode = confirm ? 'written' : 'dry run, set CONFIRM=1 to write'
    puts "users: #{counts[:users]}, changed: #{counts[:changed]}, unchanged: #{counts[:unchanged]} (#{mode})"
  end
end
