# frozen_string_literal: true

# Session-only endpoints: core skips CSRF verification (and accepts API key
# auth) when api_request? is true, and api_request? follows params[:format],
# which a plain ?format=json query parameter sets. Forcing it false keeps the
# token check on for every request, whatever the format parameter says.
# Public on purpose: core defines it public and other plugins call it on the
# controller from hooks.
module FriendlySessionOnlyEndpoint
  def api_request?
    false
  end
end
