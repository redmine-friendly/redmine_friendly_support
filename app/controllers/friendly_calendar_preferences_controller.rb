# frozen_string_literal: true

# Stores the current user's "due dates only" choice for the issue calendar
# (setting calendar_start_chips = toggle_show / toggle_hide). Kept in the
# core UserPreference "others" hash, so it follows the user across devices.
class FriendlyCalendarPreferencesController < ApplicationController
  include FriendlySessionOnlyEndpoint
  before_action :require_login
  before_action :feature_enabled

  # PATCH /friendly/calendar/preferences  due_only=1|0
  def update
    value = params[:due_only].to_s
    return render json: { errors: ['due_only must be 1 or 0'] }, status: :unprocessable_entity unless %w[1 0].include?(value)

    pref = User.current.pref
    pref[RedmineFriendlySupport::CALENDAR_DUE_ONLY_PREF] = value
    pref.save!
    render json: { due_only: value == '1' }
  end

  private

  def feature_enabled
    render_403 unless RedmineFriendlySupport.calendar_due_only_toggle?
  end
end
