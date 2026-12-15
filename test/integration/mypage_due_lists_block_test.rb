# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class MypageDueListsBlockTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :members, :member_roles,
           :roles, :issues, :issue_statuses, :trackers, :enabled_modules,
           :enumerations, :projects_trackers, :user_preferences

  BLOCKS = %w[friendly_overdue friendly_this_week friendly_next_week].freeze
  ON = { 'enabled' => true, 'mypage_due_lists' => true, 'mypage_list_count' => '10' }.freeze

  def setup
    @user = User.find(2)
    @user.pref.my_page_layout = { 'left' => BLOCKS.dup }
    @user.pref.my_page_settings = {}
    @user.pref.save!
    User.current = @user
    @overdue = Issue.generate!(project_id: 1, tracker_id: 1, author: @user, assigned_to: @user,
                               subject: 'Overdue fixture', due_date: @user.today - 3)
    @this_week = Issue.generate!(project_id: 1, tracker_id: 1, author: @user, assigned_to: @user,
                                 subject: 'This week fixture', due_date: @user.today)
    User.current = nil
  end

  def test_blocks_are_discovered_with_labels
    BLOCKS.each { |b| assert Redmine::MyPage.blocks.key?(b), b }
    %i[cs en].each do |locale|
      I18n.with_locale(locale) do
        labels = Redmine::MyPage.block_options.map(&:first)
        BLOCKS.each do |b|
          assert I18n.exists?("my.blocks.#{b}", locale), "#{locale} my.blocks.#{b}"
          assert_includes labels, I18n.t("my.blocks.#{b}"), "#{locale} #{b}"
        end
      end
    end
  end

  def test_blocks_render_core_issue_tables
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      BLOCKS.each { |b| assert_select "#block-#{b}", 1 }
      assert_select '#block-friendly_overdue h3 a[href*=?]', 'set_filter=1'
      assert_select "#block-friendly_overdue table.list.issues tr#issue-#{@overdue.id}"
      assert_select "#block-friendly_overdue table.list.issues tr#issue-#{@this_week.id}", 0
      assert_select "#block-friendly_this_week table.list.issues tr#issue-#{@this_week.id}"
      assert_select '#block-friendly_overdue table.list.issues td.id', minimum: 1
      assert_select '#block-friendly_overdue table.list.issues td.project', 0
      assert_select '#block-friendly_overdue table.list.issues td.due_date', minimum: 1
    end
  end

  def test_row_count_follows_setting
    User.current = @user
    3.times { |i| Issue.generate!(project_id: 1, tracker_id: 1, author: @user, assigned_to: @user, due_date: @user.today - (i + 5)) }
    User.current = nil
    with_settings plugin_redmine_friendly_support: ON.merge('mypage_list_count' => '2') do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_select '#block-friendly_overdue table.list.issues tr.issue', 2
    end
  end

  def test_blocks_render_nothing_when_flag_off
    with_settings plugin_redmine_friendly_support: ON.merge('mypage_due_lists' => '0') do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      assert_response :success
      BLOCKS.each { |b| assert_select "#block-#{b}", 0 }
    end
  end

  def test_blocks_render_nothing_when_plugin_disabled
    with_settings plugin_redmine_friendly_support: ON.merge('enabled' => '0') do
      log_user('jsmith', 'jsmith')
      get '/my/page'
      BLOCKS.each { |b| assert_select "#block-#{b}", 0 }
    end
  end

  def test_gear_column_update_replaces_block_with_new_columns
    with_settings plugin_redmine_friendly_support: ON do
      log_user('jsmith', 'jsmith')
      post '/my/page', params: { settings: { 'friendly_overdue' => { columns: %w[project subject due_date] } } }, xhr: true
      assert_response :success
      assert_includes response.body, '#block-friendly_overdue'
      assert_includes response.body, 'td class=\\"project'
      assert_equal %w[project subject due_date], @user.reload.pref.my_page_settings('friendly_overdue')[:columns]
    end
  end
end
