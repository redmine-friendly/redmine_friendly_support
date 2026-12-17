# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class InlineEditDescriptionTest < Redmine::IntegrationTest
  fixtures :projects, :users, :email_addresses, :roles, :members, :member_roles, :trackers,
           :projects_trackers, :enabled_modules, :enumerations, :issue_statuses, :issues, :workflows

  ON = { 'enabled' => true, 'inline_edit' => true }.freeze
  JSON_HEADERS = { 'Accept' => 'application/json', 'X-Requested-With' => 'XMLHttpRequest' }.freeze

  def setup
    Issue.find(1).update_columns(description: '<p>Old <b>text</b></p>')
    log_user('jsmith', 'jsmith')
  end

  def editor(formatting = 'CKEditor')
    with_settings(text_formatting: formatting, plugin_redmine_friendly_support: ON) do
      get '/friendly/issues/1/inline/description', headers: JSON_HEADERS
    end
    response.parsed_body
  end

  def save(value, formatting = 'CKEditor', lock = Issue.find(1).lock_version)
    with_settings(text_formatting: formatting, plugin_redmine_friendly_support: ON) do
      patch '/friendly/issues/1/inline/description',
            params: { issue: { description: value, lock_version: lock } }, headers: JSON_HEADERS
    end
    response.parsed_body
  end

  def test_mode_rich_for_simple_ckeditor_html
    body = editor
    assert_response :success
    assert_equal 'rich', body['mode']
    assert_equal '<p>Old <b>text</b></p>', body['value']
  end

  def test_mode_full_form_for_complex_html
    Issue.find(1).update_columns(description: '<table><tr><td>x</td></tr></table>')
    assert_equal 'full_form', editor['mode']
  end

  def test_mode_text_for_markdown_and_full_form_for_quill
    assert_equal 'text', editor('common_mark')['mode']
    assert_equal 'text', editor('textile')['mode']
    assert_equal 'full_form', editor('quill')['mode']
  end

  def test_rich_save_stores_canonical_html_with_journal
    old = Issue.find(1).description
    body = nil
    assert_difference 'Journal.count', 1 do
      body = save('<div>New <b>bold</b><br></div>')
    end
    assert_response :success
    assert_equal '<p>New <strong>bold</strong></p>', Issue.find(1).description
    detail = Issue.find(1).journals.last.details.detect { |d| d.prop_key == 'description' }
    assert_equal old, detail.old_value
    assert_equal '<p>New <strong>bold</strong></p>', detail.value
    # Rendering needs the formatter of a CKEditor plugin; without one core prints the markup as text.
    return unless Redmine::WikiFormatting.format_names.include?('CKEditor')

    assert_match %r{<strong>bold</strong>}, body['html']
  end

  def test_rich_save_rejects_unsupported_formatting_without_change
    body = save('<p style="color:red">x</p>')
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
    assert_equal '<p>Old <b>text</b></p>', Issue.find(1).description
  end

  def test_rich_save_rejects_unsafe_links
    ['javascript:alert(1)', 'ftp://h/x', '//evil.example', 'java&#x09;script:x'].each do |href|
      save(%(<p><a href="#{href}">x</a></p>))
      assert_response :unprocessable_entity, href
    end
    assert_equal '<p>Old <b>text</b></p>', Issue.find(1).description
  end

  def test_blank_rich_input_clears_description
    save('<p><br></p>')
    assert_response :success
    assert_equal '', Issue.find(1).description.to_s
  end

  def test_too_long_is_422
    save('<p>' + ('x' * 100_001) + '</p>')
    assert_response :unprocessable_entity
  end

  def test_text_mode_saves_verbatim
    save("# Title\n\n*x*", 'common_mark')
    assert_response :success
    assert_equal "# Title\r\n\r\n*x*", Issue.find(1).description
  end

  def test_full_form_description_rejects_light_edit
    Issue.find(1).update_columns(description: '<table><tr><td>x</td></tr></table>')
    body = save('<p>x</p>')
    assert_response :unprocessable_entity
    assert_equal 'value', body['code']
  end

  def test_readonly_description_is_403
    WorkflowPermission.create!(role_id: 1, tracker_id: 1, old_status_id: Issue.find(1).status_id,
                               field_name: 'description', rule: 'readonly')
    save('<p>x</p>')
    assert_response :forbidden
  end

  def test_conflict_returns_fresh_state
    stale = Issue.find(1).lock_version
    other = Issue.find(1)
    other.init_journal(User.find(1))
    other.description = '<table><tr><td>t</td></tr></table>'
    other.save!
    body = save('<p>Mine</p>', 'CKEditor', stale)
    assert_response :conflict
    assert_equal Issue.find(1).lock_version, body['lock_version']
  end
end
