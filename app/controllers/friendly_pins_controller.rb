# frozen_string_literal: true

# Pin / unpin issues for the current user. Session-only endpoint:
# FriendlySessionOnlyEndpoint keeps CSRF verification on whatever the format
# parameter says (?format=json), and routes use format: false.
class FriendlyPinsController < ApplicationController
  include FriendlySessionOnlyEndpoint
  P = RedmineFriendlySupport::PinnedIssues

  skip_before_action :check_if_login_required
  before_action :feature_enabled
  before_action :require_pin_login
  before_action :find_visible_issue, only: %i[create]
  before_action :load_bulk_ids, only: %i[bulk_create bulk_destroy]

  def create
    result = P.pin!(User.current, @issue)
    if result[:skipped_limit].any?
      return respond_pins(pinned: false, message: limit_message, flash_key: :error,
                          status: :unprocessable_entity, default: issue_path(@issue), error: true)
    end

    respond_pins(pinned: true, message: l(:notice_friendly_pinned), default: issue_path(@issue))
  end

  def destroy
    P.unpin!(User.current, [params[:issue_id]])
    respond_pins(pinned: false, message: l(:notice_friendly_unpinned), default: my_page_path)
  end

  def bulk_create
    found = Issue.visible.where(id: @ids).index_by(&:id)
    result = P.pin!(User.current, @ids.filter_map { |id| found[id] })
    message = l(:notice_friendly_pinned_bulk, added: result[:added].size,
                already: result[:already].size, skipped: result[:skipped_limit].size)
    respond_pins(pinned: result[:added].any? || result[:already].any?, message: message,
                 flash_key: result[:skipped_limit].any? ? :warning : :notice, default: my_page_path,
                 extra: { added: result[:added].size, already: result[:already].size,
                          skipped_limit: result[:skipped_limit].size })
  end

  def bulk_destroy
    count = P.unpin!(User.current, @ids)
    respond_pins(pinned: false, message: l(:notice_friendly_unpinned_bulk, count: count),
                 default: my_page_path, extra: { removed: count })
  end

  private

  def feature_enabled
    render_404 unless P.enabled?
  end

  def require_pin_login
    return if User.current.logged?

    respond_to do |format|
      format.html { require_login }
      format.json { render json: { error: l(:notice_friendly_pin_login) }, status: :unauthorized }
    end
  end

  def find_visible_issue
    @issue = Issue.visible.find_by(id: params[:issue_id])
    render_404 unless @issue
  end

  def load_bulk_ids
    raw = params[:ids]
    unless raw.is_a?(Array) && raw.length.between?(1, P::MAX_REQUEST)
      return render_bulk_error(l(:error_friendly_pin_request, max: P::MAX_REQUEST))
    end

    @ids = P.normalize(raw.map(&:to_s))
    render_bulk_error(l(:error_friendly_pin_request, max: P::MAX_REQUEST)) if @ids.empty?
  end

  def render_bulk_error(message)
    respond_to do |format|
      format.html do
        flash[:error] = message
        redirect_back_or_default my_page_path
      end
      format.json { render json: { error: message }, status: :unprocessable_entity }
    end
  end

  def limit_message
    l(:error_friendly_pin_limit, max: P::MAX)
  end

  def respond_pins(pinned:, message:, default:, flash_key: :notice, status: :ok, error: false, extra: {})
    respond_to do |format|
      format.html do
        flash[flash_key] = message
        redirect_back_or_default default
      end
      format.json do
        body = pins_payload.merge(pinned: pinned).merge(extra)
        body[:error] = message if error
        render json: body, status: status
      end
    end
  end

  def pins_payload
    pins = P.issues(User.current)
    { count: pins.size,
      pins: pins.map { |i| { id: i.id, subject: i.subject, project: i.project.name, url: issue_path(i) } } }
  end
end
