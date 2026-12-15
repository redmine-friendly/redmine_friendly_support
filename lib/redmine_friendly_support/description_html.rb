# frozen_string_literal: true

require 'nokogiri'

module RedmineFriendlySupport
  # Lossless canonical form of a CKEditor (HTML) issue description for the
  # drawer's light editor. Only alias / whitespace / empty-block transforms
  # are applied; anything else (unknown element or attribute, comment, unsafe
  # href) raises Unsupported, so nothing is ever dropped silently. The same
  # rules live in friendly_inline_edit_drawer.js (shared test vectors).
  module DescriptionHtml
    class Unsupported < StandardError; end

    MAX_LENGTH = 100_000
    ELEMENTS = %w[p br strong em u s ul ol li a blockquote].freeze
    ALIASES = { 'b' => 'strong', 'i' => 'em', 'div' => 'p' }.freeze
    UNWRAP = %w[span font].freeze
    BLOCKS = %w[p li blockquote ul ol].freeze
    CONTAINERS = %w[#root ul ol blockquote].freeze
    BLOCK_NAMES = %w[p div ul ol blockquote li].freeze
    BLOCK_PARENTS = %w[#root blockquote li].freeze
    SPACE = /\A[ \t\n\r\f]*\z/
    EMPTY_CHARS = /[ \t\n\r\f\u00A0\u200B\u200C\u200D\uFEFF]/
    SCHEMES = %w[http https mailto].freeze

    module_function

    def mode(text_formatting, description)
      case text_formatting.to_s
      when 'CKEditor'
        begin
          prepare(description.to_s)
          'rich'
        rescue Unsupported
          'full_form'
        end
      when 'textile', 'common_mark' then 'text'
      else 'full_form'
      end
    end

    def prepare(html)
      out = canonicalize(html.to_s)
      stable = false
      2.times do
        nxt = canonicalize(out)
        if nxt == out
          stable = true
          break
        end
        out = nxt
      end
      raise Unsupported, 'unstable' unless stable

      blank?(out) ? '' : out
    end

    def canonicalize(html)
      html = html.to_s
      raise Unsupported, 'length' if html.length > MAX_LENGTH
      raise Unsupported, 'encoding' unless html.valid_encoding? && (html.encoding == Encoding::UTF_8 || html.ascii_only?)

      html = html.dup.force_encoding(Encoding::UTF_8) if html.ascii_only?
      html = html.sub(/\A\uFEFF+/, '')
      fragment = Nokogiri::HTML5.fragment(html)
      serialize(fragment.children, '#root')
    rescue ArgumentError, Encoding::CompatibilityError, Nokogiri::SyntaxError
      raise Unsupported, 'parse'
    end

    def blank?(html)
      return false if html.include?('<a href')

      html.gsub(/<[^>]*>/, '').gsub(EMPTY_CHARS, '').empty?
    end

    def valid_href?(value)
      v = value.to_s
      return false if v.match?(/[\x00-\x1F\x7F\\]/)

      v = v.strip
      return false if v.start_with?('//')

      scheme = v[/\A([a-zA-Z][a-zA-Z0-9+.\-]*):/, 1]
      scheme.nil? || SCHEMES.include?(scheme.downcase)
    end

    def block_edge?(sibling)
      sibling.nil? || (sibling.element? && BLOCK_NAMES.include?(sibling.name.downcase))
    end

    def serialize(nodes, parent)
      nodes.map { |n| node_html(n, parent) }.join
    end

    def node_html(node, parent)
      if node.text?
        return '' if CONTAINERS.include?(parent) && node.text.match?(SPACE) &&
                     block_edge?(node.previous_sibling) && block_edge?(node.next_sibling)

        return esc(node.text)
      end
      raise Unsupported, 'node' unless node.element?

      tag = node.name.downcase
      if tag == 'div'
        raise Unsupported, 'attr' if node.attribute_nodes.any?
        raise Unsupported, 'div' unless BLOCK_PARENTS.include?(parent)

        kids = node.children.reject { |c| c.text? && c.text.match?(SPACE) }
        blocks = kids.count { |c| c.element? && BLOCK_NAMES.include?(c.name.downcase) }
        raise Unsupported, 'div' if blocks.positive? && blocks != kids.length
        return serialize(kids, parent) if blocks.positive?
      elsif UNWRAP.include?(tag)
        raise Unsupported, 'attr' if node.attribute_nodes.any?
        raise Unsupported, 'block' if node.xpath('.//*').any? { |d| BLOCK_NAMES.include?(d.name.downcase) }

        return serialize(node.children, 'span')
      end
      name = ALIASES.fetch(tag, tag)
      raise Unsupported, "element #{tag}" unless ELEMENTS.include?(name)

      attrs = attributes_html(node, name)
      return '<br>' if name == 'br'

      inner = serialize(node.children, name)
      if BLOCKS.include?(name)
        inner = inner.sub(/(?:<br>)+\z/, '')
        return '' if blank?(inner)
      end
      "<#{name}#{attrs}>#{inner}</#{name}>"
    end

    def attributes_html(node, name)
      names = node.attribute_nodes.map(&:name)
      if name == 'a'
        raise Unsupported, 'attr' unless (names - %w[href title]).empty?

        out = +''
        if node.key?('href')
          raise Unsupported, 'href' unless valid_href?(node['href'])

          out << %( href="#{esc(node['href'])}")
        end
        out << %( title="#{esc(node['title'])}") if node.key?('title')
        out
      else
        raise Unsupported, 'attr' unless names.empty?

        ''
      end
    end

    def esc(text)
      text.to_s.gsub('&', '&amp;').gsub('<', '&lt;').gsub('>', '&gt;').gsub('"', '&quot;').gsub("'", '&#39;')
    end
  end
end
