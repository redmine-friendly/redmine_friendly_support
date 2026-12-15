# frozen_string_literal: true

# Stores the current user's members card mode on the project overview
# (setting project_overview_member_mode = toggle_all / toggle_groups). Kept in
# the core UserPreference "others" hash, so it applies to every project.
class FriendlyMemberModePreferencesController < ApplicationController
  include FriendlySessionOnlyEndpoint
  before_action :require_login
  before_action :feature_enabled

  # PATCH /friendly/member_mode/preferences  mode=all|groups
  def update
    value = params[:mode].to_s
    return render json: { errors: ['mode must be all or groups'] }, status: :unprocessable_entity unless %w[all groups].include?(value)

    pref = User.current.pref
    pref[RedmineFriendlySupport::MEMBER_MODE_PREF] = value
    pref.save!
    render json: { mode: value }
  end

  private

  def feature_enabled
    render_403 unless RedmineFriendlySupport.member_mode_toggle?
  end
end
