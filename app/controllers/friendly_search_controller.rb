# frozen_string_literal: true

# JSON results for the live topbar search (setting live_search). Read-only;
# visibility comes from Issue.visible / Project.visible for the current user.
class FriendlySearchController < ApplicationController
  include FriendlySessionOnlyEndpoint
  before_action :require_login
  before_action :feature_enabled

  # GET /friendly/search?q=...&project=<identifier>
  def index
    render json: RedmineFriendlySupport::QuickSearch.new(User.current, params[:project]).call(params[:q])
  end

  private

  def feature_enabled
    render_404 unless RedmineFriendlySupport.live_search?
  end
end
