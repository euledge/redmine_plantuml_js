# frozen_string_literal: true

require 'json'

module RedminePlantumlJs
  # Injects stylesheet, deferred scripts, and resolved runtime configuration
  # into the HTML <head> across Redmine 5.x, 6.x, and 7.x.
  class Hooks < Redmine::Hook::ViewListener
    def view_layouts_base_html_head(context = {})
      view = context[:hook_caller] || context[:controller]&.view_context
      return '' unless view

      raw_settings = Setting.respond_to?(:plugin_redmine_plantuml_js) ? Setting.plugin_redmine_plantuml_js : {}
      settings = RedminePlantumlJs::AssetResolver.normalized_settings(raw_settings)
      urls = RedminePlantumlJs::AssetResolver.resolve_urls(view, settings)

      text_formatting = Setting.respond_to?(:text_formatting) ? Setting.text_formatting.to_s : ''

      client_config = {
        urls: urls,
        stdlibBaseUrl: RedminePlantumlJs::AssetResolver.normalize_base_url(settings['stdlib_base_url']),
        darkMode: settings['dark_mode'],
        maxSvgSize: settings['max_svg_size'],
        enableCodeBlock: RedminePlantumlJs::AssetResolver.boolean_setting?(settings['enable_code_block']),
        toolbarSyntax: settings['toolbar_syntax'],
        textFormatting: text_formatting,
        i18n: {
          toolbarTitle: I18n.t('redmine_plantuml_js.toolbar.title', default: 'PlantUML diagram'),
          loading: I18n.t('redmine_plantuml_js.ui.loading', default: 'Rendering PlantUML diagram...'),
          renderError: I18n.t('redmine_plantuml_js.ui.render_error', default: 'PlantUML rendering error'),
          showSource: I18n.t('redmine_plantuml_js.ui.show_source', default: 'Show source')
        }
      }

      tags = [
        view.tag.meta(name: 'redmine-plantuml-js-config', content: JSON.generate(client_config)),
        view.stylesheet_link_tag('plantuml_js', plugin: RedminePlantumlJs::AssetResolver::PLUGIN_ID),
        view.javascript_include_tag('plantuml_js', plugin: RedminePlantumlJs::AssetResolver::PLUGIN_ID, defer: true),
        view.javascript_include_tag('plantuml_toolbar', plugin: RedminePlantumlJs::AssetResolver::PLUGIN_ID, defer: true)
      ]

      tags.join("\n").html_safe
    end
  end
end
