# frozen_string_literal: true

require 'cgi'
require 'json'
require 'minitest/autorun'

unless defined?(Redmine::Hook::ViewListener)
  module Redmine
    module Hook
      class ViewListener; end
    end
  end
end

unless defined?(Setting)
  module Setting
    def self.plugin_redmine_plantuml_js
      {}
    end

    def self.text_formatting
      'common_mark'
    end
  end
end

unless defined?(I18n)
  module I18n
    def self.t(_key, default: '')
      default
    end
  end
end

unless String.method_defined?(:html_safe)
  class String
    def html_safe
      self
    end
  end
end

require 'redmine_plantuml_js/asset_resolver'
require 'redmine_plantuml_js/hooks'

class HooksTest < Minitest::Test
  class MockTagBuilder
    def meta(name:, content:)
      "<meta name=\"#{CGI.escapeHTML(name)}\" content=\"#{CGI.escapeHTML(content)}\">"
    end
  end

  class MockView
    def tag
      MockTagBuilder.new
    end

    def stylesheet_link_tag(name, plugin:)
      "<link rel=\"stylesheet\" href=\"/assets/plugin_assets/#{plugin}/#{name}.css\">"
    end

    def javascript_include_tag(name, plugin:, defer: false)
      defer_attr = defer ? ' defer="defer"' : ''
      "<script src=\"/assets/plugin_assets/#{plugin}/#{name}.js\"#{defer_attr}></script>"
    end
  end

  MockController = Struct.new(:view_context)

  def test_view_layouts_base_html_head_uses_hook_caller
    hook = RedminePlantumlJs::Hooks.new
    html = hook.view_layouts_base_html_head({ hook_caller: MockView.new })

    assert_includes html, 'name="redmine-plantuml-js-config"'
    assert_includes html, 'plantuml_js.css'
    assert_includes html, 'plantuml_js.js'
    assert_includes html, 'plantuml_toolbar.js'

    match = html.match(/content="([^"]+)"/)
    refute_nil match
    config = JSON.parse(CGI.unescapeHTML(match[1]))
    assert_equal '/assets/plugin_assets/redmine_plantuml_js/vendor/plantuml/plantuml.js', config['urls']['plantuml']
    assert_equal 'common_mark', config['textFormatting']
  end

  def test_view_layouts_base_html_head_falls_back_to_controller_view_context
    hook = RedminePlantumlJs::Hooks.new
    html = hook.view_layouts_base_html_head({ controller: MockController.new(MockView.new) })

    assert_includes html, 'name="redmine-plantuml-js-config"'
  end

  def test_view_layouts_base_html_head_returns_empty_without_view
    hook = RedminePlantumlJs::Hooks.new
    assert_equal '', hook.view_layouts_base_html_head({})
  end
end
