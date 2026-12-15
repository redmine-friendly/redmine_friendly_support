# frozen_string_literal: true

require File.expand_path('../../test_helper', __FILE__)

class DescriptionHtmlTest < ActiveSupport::TestCase
  DH = RedmineFriendlySupport::DescriptionHtml
  VECTORS = JSON.parse(File.read(File.expand_path('../fixtures/friendly_description_vectors.json', __dir__)))

  def test_vectors
    VECTORS.each do |v|
      if v['error']
        assert_raises(DH::Unsupported, "expected error for #{v['in'].inspect}") { DH.prepare(v['in']) }
      else
        assert_equal v['out'], DH.prepare(v['in']), "input #{v['in'].inspect}"
      end
    end
  end

  def test_canonical_output_is_stable
    VECTORS.reject { |v| v['error'] }.each do |v|
      once = DH.prepare(v['in'])
      assert_equal once, DH.prepare(once)
    end
  end

  IDEMPOTENT_ONLY = [
    '<div><p>a</p><p>b</p></div>',
    '<div><ul><li>a</li></ul></div>',
    '<ul><li><div><p>a</p></div></li></ul>',
    '<div> <p>a</p> <div><p>b</p></div> </div>',
    '<blockquote><div>q</div></blockquote>',
    '<p>a</p>\n<span>\n</span>\n<p>b</p>',
    '<p>a</p>\n<font>\n</font>\n<p>b</p>'
  ].freeze

  def test_idempotent_only_inputs_are_stable
    IDEMPOTENT_ONLY.each do |input|
      once = DH.prepare(input)
      refute_equal '', once
      assert_equal once, DH.prepare(once), input
    end
  end

  def test_unwrapped_span_with_block_raises
    ['<div><span><p>a</p></span></div>', '<p>a</p> <span><p>b</p></span>', '<font><ul><li>a</li></ul></font>'].each do |input|
      assert_raises(DH::Unsupported, input) { DH.prepare(input) }
    end
  end

  def test_valid_href
    ['', '?q', '../x', '/a', '#a', 'HTTPS://x', 'mailto:a@b.cz', "\u3000javascript:x"].each { |h| assert DH.valid_href?(h), h.inspect }
    ['javascript:x', ' javascript:x', '//h', 'a\\b', "a\tb", 'ftp://h'].each { |h| refute DH.valid_href?(h), h.inspect }
  end

  def test_blank
    assert DH.blank?('')
    assert DH.blank?('<p><br></p>')
    assert DH.blank?('<p><a title="x"></a></p>')
    refute DH.blank?('<p><a href="/x"></a></p>')
    refute DH.blank?('<p>x</p>')
  end

  def test_modes
    assert_equal 'rich', DH.mode('CKEditor', "<p>a</p>\r\n<p><b>b</b>&nbsp;</p>")
    assert_equal 'rich', DH.mode('CKEditor', '')
    assert_equal 'rich', DH.mode('CKEditor', nil)
    assert_equal 'full_form', DH.mode('CKEditor', '<table><tr><td>x</td></tr></table>')
    assert_equal 'full_form', DH.mode('CKEditor', 'x' * (DH::MAX_LENGTH + 1))
    assert_equal 'text', DH.mode('textile', '<p>x</p>')
    assert_equal 'text', DH.mode('common_mark', '# x')
    assert_equal 'full_form', DH.mode('quill', '<p>x</p>')
    assert_equal 'full_form', DH.mode('', 'x')
  end

  def test_too_long_raises
    assert_raises(DH::Unsupported) { DH.prepare('<p>' + ('x' * DH::MAX_LENGTH) + '</p>') }
  end

  def test_parser_limits_raise_unsupported
    assert_raises(DH::Unsupported) { DH.prepare('<blockquote>' * 600 + 'x') }
  end

  def test_nil_and_ascii_encodings_accepted
    assert_equal '', DH.prepare(nil)
    assert_equal '<p>a</p>', DH.prepare((+'<p>a</p>').force_encoding('US-ASCII'))
    assert_equal '<p>a</p>', DH.prepare((+'<p>a</p>').force_encoding('ASCII-8BIT'))
  end

  def test_binary_non_ascii_raises_unsupported
    assert_raises(DH::Unsupported) { DH.prepare((+"<p>\xC3\xA1</p>").force_encoding('ASCII-8BIT')) }
  end

  def test_invalid_encoding_raises_unsupported
    assert_raises(DH::Unsupported) { DH.prepare((+"<p>\xff</p>").force_encoding('UTF-8')) }
  end
end
