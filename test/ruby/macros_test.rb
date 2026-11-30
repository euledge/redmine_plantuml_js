# frozen_string_literal: true

require 'cgi'
require 'minitest/autorun'
require 'redmine_plantuml_js/macros'

class MacrosTest < Minitest::Test
  class MockViewContext
    def content_tag(tag_name, content = nil, options = {})
      attrs = []
      options.each do |k, v|
        if k == :data && v.is_a?(Hash)
          v.each do |dk, dv|
            attrs << "data-#{dk}=\"#{CGI.escapeHTML(dv.to_s)}\""
          end
        else
          attrs << "#{k}=\"#{CGI.escapeHTML(v.to_s)}\""
        end
      end
      attr_str = attrs.empty? ? '' : " #{attrs.join(' ')}"
      escaped_content = content.is_a?(SafeHtml) ? content.to_s : CGI.escapeHTML(content.to_s)
      SafeHtml.new("<#{tag_name}#{attr_str}>#{escaped_content}</#{tag_name}>")
    end
  end

  class SafeHtml < String; end

  def test_render_macro_escapes_source_inside_pre_code
    view = MockViewContext.new
    html = RedminePlantumlJs::Macros.render_macro(view, [], "@startuml\nAlice -> Bob : <script>alert(1)</script>\n@enduml")

    assert_includes html, '<div class="plantuml-js-container" data-plantuml-mode="macro">'
    assert_includes html, '<pre class="plantuml-js-source"><code>'
    assert_includes html, '&lt;script&gt;alert(1)&lt;/script&gt;'
    refute_includes html, '<script>'
  end

  def test_render_macro_supports_dark_and_align_options
    view = MockViewContext.new
    html = RedminePlantumlJs::Macros.render_macro(view, %w[dark=true align=center], 'Alice -> Bob')

    assert_includes html, 'class="plantuml-js-container plantuml-js-align-center"'
    assert_includes html, 'data-plantuml-dark="true"'
  end

  def test_render_macro_ignores_invalid_align_option
    view = MockViewContext.new
    html = RedminePlantumlJs::Macros.render_macro(view, ['align=evil"onclick=alert(1)'], 'Alice -> Bob')

    assert_includes html, 'class="plantuml-js-container"'
    refute_includes html, 'evil'
  end

  def test_render_macro_returns_error_on_empty_body
    view = MockViewContext.new
    html = RedminePlantumlJs::Macros.render_macro(view, [], "   \n  ")

    assert_includes html, 'class="plantuml-js-error"'
  end
end
