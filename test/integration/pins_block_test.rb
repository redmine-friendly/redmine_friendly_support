# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class PinsBlockTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles, :roles,
           :issues, :issue_statuses, :trackers, :enabled_modules, :enumerations,
           :projects_trackers, :user_preferences

  ON = { 'enabled' => true, 'pinned_issues' => true }.freeze
  P = RedmineFriendlySupport::PinnedIssues

  def setup
    @user = User.find(2)
    @user.pref.my_page_layout = { 'left' => ['friendly_pinned'] }
    @user.pref.my_page_settings = {}
    @user.pref.save!
  end

  def test_block_is_discovered_with_labels
    assert Redmine::MyPage.blocks.key?('friendly_pinned')
    %i[cs en].each do |locale|
      assert I18n.exists?('my.blocks.friendly_pinned', locale), locale.to_s
    end
  end

  def get_page
    log_user('jsmith', 'jsmith')
    get '/my/page'
    assert_response :success
  end

  def pin(*issues)
    User.current = @user
    P.pin!(@user, issues)
    User.current = nil
  end

  def test_rows_in_pin_order_with_default_columns
    pin(Issue.find(3), Issue.find(1))
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      rows = css_select('#block-friendly_pinned table.list.issues tr.hascontextmenu').map { |tr| tr['id'] }
      assert_equal %w[issue-3 issue-1], rows
      %w[subject project status due_date].each do |c|
        assert_select "#block-friendly_pinned table.list.issues tr#issue-3 td.#{c}"
      end
      assert_select '#block-friendly_pinned h3 a[href*=?]', 'friendly_pinned'
      assert_select '#block-friendly_pinned h3 a[href*=?]', 'status_id'
    end
  end

  def test_stored_sort_wins_over_pin_order
    pin(Issue.find(3), Issue.find(1))
    @user.pref.my_page_settings = { 'friendly_pinned' => { sort: [%w[id asc]] } }
    @user.pref.save!
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      rows = css_select('#block-friendly_pinned table.list.issues tr.hascontextmenu').map { |tr| tr['id'] }
      assert_equal %w[issue-1 issue-3], rows
      assert_select '#block-friendly_pinned table.list.issues th a.sort', 1
    end
  end

  def test_sort_via_header_is_stored_and_rerendered
    pin(Issue.find(3), Issue.find(1), Issue.find(2))
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      post '/my/page', params: { settings: { friendly_pinned: { sort: 'subject' } } }, xhr: true
      assert_response :success
      assert_equal 'subject', @user.reload.pref.my_page_settings('friendly_pinned')[:sort]
      subjects = [1, 2, 3].sort_by { |i| Issue.find(i).subject }.map { |i| "issue-#{i}" }
      assert_includes response.body, 'block-friendly_pinned'
      html = Nokogiri::HTML.fragment(response.body.scan(/\.html\("(.*?)"\)|replaceWith\("(.*)"\)/m).flatten.compact.first.to_s.gsub('\\n', "\n").gsub('\\"', '"').gsub('\\/', '/'))
      rows = html.css('tr.hascontextmenu').map { |tr| tr['id'] }
      assert_equal subjects, rows
      assert_not_equal %w[issue-3 issue-1 issue-2], rows
    end
  end

  def test_empty_state
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      assert_select '#block-friendly_pinned tr.hascontextmenu', 0
      assert_select '#block-friendly_pinned p.nodata'
    end
  end

  def test_closed_pinned_issue_stays
    closed = Issue.find(8)
    assert closed.closed?
    pin(closed)
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      assert_select "#block-friendly_pinned tr#issue-#{closed.id}", 1
    end
  end

  def test_subject_html_is_escaped
    User.current = @user
    issue = Issue.generate!(project_id: 1, author: @user, subject: '<b>"x"</b>')
    User.current = nil
    pin(issue)
    with_settings plugin_redmine_friendly_support: ON do
      get_page
      assert_select "#block-friendly_pinned tr#issue-#{issue.id} td.subject b", 0
      assert_includes response.body, '&lt;b&gt;'
    end
  end

  def test_disabled_renders_no_table
    pin(Issue.find(1))
    with_settings plugin_redmine_friendly_support: ON.merge('pinned_issues' => '0') do
      get_page
      assert_select '#block-friendly_pinned table', 0
    end
  end
end
