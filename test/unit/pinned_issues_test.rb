# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PinnedIssuesTest < ActiveSupport::TestCase
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  P = RedmineFriendlySupport::PinnedIssues

  def setup
    @user = User.find(2)
    User.current = @user
  end

  def teardown
    User.current = nil
  end

  def stored(user = @user)
    UserPreference.find_by(user_id: user.id)&.[](P::PREF_KEY)
  end

  def test_enabled_follows_flag_and_master_switch
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'pinned_issues' => true } do
      assert P.enabled?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true } do
      assert P.enabled?, 'missing key means on'
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => true, 'pinned_issues' => '0' } do
      assert_not P.enabled?
    end
    with_settings plugin_redmine_friendly_support: { 'enabled' => false, 'pinned_issues' => true } do
      assert_not P.enabled?
    end
  end

  def test_normalize_is_strict
    assert_equal [3, 5], P.normalize([3, '5', '5', '05x', 'abc', -1, 0, nil, 3, 1.5])
    assert_equal [], P.normalize(nil)
  end

  def test_pin_appends_in_order_and_is_idempotent
    r = P.pin!(@user, [Issue.find(3), Issue.find(1)])
    assert_equal [3, 1], r[:added]
    r = P.pin!(@user, Issue.find(3))
    assert_equal [3], r[:already]
    assert_equal [3, 1], P.raw_ids(@user.reload)
    assert_equal [3, 1], stored
  end

  def test_limit_49_to_50_passes_50_to_51_is_rejected
    ids = Array.new(49) { Issue.generate!(project_id: 1, author: @user).id }
    @user.pref[P::PREF_KEY] = ids
    @user.pref.save!
    extra = Issue.generate!(project_id: 1, author: @user)
    assert_equal [extra.id], P.pin!(@user, extra)[:added]
    assert_equal 50, P.raw_ids(@user.reload).size
    another = Issue.generate!(project_id: 1, author: @user)
    assert_equal [another.id], P.pin!(@user, another)[:skipped_limit]
    assert_equal 50, P.raw_ids(@user.reload).size
  end

  def test_raw_ids_caps_corrupt_data
    @user.pref[P::PREF_KEY] = (1..80).map(&:to_s) + ['x']
    @user.pref.save!
    assert_equal (1..50).to_a, P.raw_ids(@user.reload)
  end

  def test_issues_skip_invisible_and_deleted
    hidden = Project.generate!(is_public: false)
    secret = Issue.generate!(project: hidden)
    gone = Issue.generate!(project_id: 1, author: @user)
    @user.pref[P::PREF_KEY] = [secret.id, 1, gone.id]
    @user.pref.save!
    gone.destroy
    assert_equal [1], P.issues(@user.reload).map(&:id)
  end

  def test_pin_skips_invisible_and_cleans_stale_ids
    hidden = Project.generate!(is_public: false)
    secret = Issue.generate!(project: hidden)
    @user.pref[P::PREF_KEY] = [secret.id, 999_999]
    @user.pref.save!
    r = P.pin!(@user, [secret, Issue.find(1)])
    assert_equal [1], r[:added]
    assert_equal [1], stored
  end

  def test_unpin_removes_even_unknown_ids
    @user.pref[P::PREF_KEY] = [1, 999_999, 3]
    @user.pref.save!
    assert_equal 2, P.unpin!(@user, ['999999', 3])
    assert_equal [1], stored
    assert_equal 0, P.unpin!(@user, [3])
  end

  def test_write_preserves_other_keys_and_ignores_stale_memoized_pref
    @user.pref[:friendly_other] = 'keep'
    @user.pref.save!
    stale = User.find(2)
    stale.pref
    P.pin!(@user, Issue.find(1))
    P.pin!(stale, Issue.find(3))
    pref = UserPreference.find_by(user_id: 2)
    assert_equal [1, 3], pref[P::PREF_KEY]
    assert_equal 'keep', pref[:friendly_other]
  end

  def test_first_write_creates_single_preference_row
    user = User.generate!
    UserPreference.where(user_id: user.id).delete_all
    P.pin!(user.reload, Issue.find(1))
    assert_equal 1, UserPreference.where(user_id: user.id).count
    assert_equal [1], P.raw_ids(user.reload)
  end

  def test_array_round_trips_through_serialized_others
    P.pin!(@user, Issue.find(1))
    raw = UserPreference.connection.select_value("SELECT others FROM user_preferences WHERE user_id = 2")
    assert_match(/friendly_pinned_issue_ids/, raw)
    assert_kind_of Array, UserPreference.find_by(user_id: 2)[P::PREF_KEY]
  end

  def test_anonymous_has_nothing
    assert_equal [], P.raw_ids(User.anonymous)
    assert_equal [], P.issues(User.anonymous)
    assert_equal({ added: [], already: [], skipped_limit: [] }, P.pin!(User.anonymous, Issue.find(1)))
  end

  def test_interleaved_stale_users_lose_nothing
    a = User.find(2)
    b = User.find(2)
    P.pin!(a, Issue.find(1))
    P.pin!(b, Issue.find(3))
    P.pin!(a, Issue.find(2))
    assert_equal [1, 3, 2], stored
  end
end
