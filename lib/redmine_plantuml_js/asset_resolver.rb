# frozen_string_literal: true

require 'cgi'
require 'uri'

module RedminePlantumlJs
  # Resolves plugin settings and asset URLs across Redmine 5.x, 6.x, and 7.x
  # (both legacy plugin_assets and Rails Propshaft asset pipeline).
  module AssetResolver
    PLUGIN_ID = 'redmine_plantuml_js'
    FALLBACK_CDN_VERSION = '1.2026.10'
    VERSION_FILE = File.expand_path('../../assets/javascripts/vendor/plantuml/VERSION', __dir__).freeze
    DEFAULT_CDN_VERSION = begin
      ver = File.exist?(VERSION_FILE) ? File.read(VERSION_FILE).strip : ''
      ver.match?(/\A[0-9A-Za-z._-]+\z/) ? ver : FALLBACK_CDN_VERSION
    end.freeze
    VALID_ASSET_SOURCES = %w[local cdn_jsdelivr cdn_unpkg custom].freeze
    VALID_DARK_MODES = %w[off on auto].freeze
    VALID_TOOLBAR_SYNTAXES = %w[auto code_block macro].freeze

    DEFAULT_SETTINGS = {
      'asset_source' => 'local',
      'cdn_version' => DEFAULT_CDN_VERSION,
      'custom_asset_base_url' => '',
      'stdlib_base_url' => '',
      'dark_mode' => 'off',
      'max_svg_size' => '8192',
      'enable_code_block' => '1',
      'toolbar_syntax' => 'auto'
    }.freeze

    VENDOR_FILES = {
      plantuml: 'vendor/plantuml/plantuml',
      viz: 'vendor/plantuml/viz-global',
      themes: 'vendor/plantuml/themes',
      openiconic: 'vendor/plantuml/openiconic',
      emoji: 'vendor/plantuml/emoji'
    }.freeze

    REMOTE_FILES = {
      plantuml: 'plantuml.js',
      viz: 'viz-global.js',
      themes: 'themes.js',
      openiconic: 'openiconic.js',
      emoji: 'emoji.js'
    }.freeze

    module_function

    def normalized_settings(raw_settings = nil)
      source = raw_settings.is_a?(Hash) ? raw_settings : {}
      merged = DEFAULT_SETTINGS.dup
      source.each do |key, value|
        k = key.to_s
        merged[k] = value.to_s if DEFAULT_SETTINGS.key?(k) && !value.nil?
      end

      unless VALID_ASSET_SOURCES.include?(merged['asset_source'])
        merged['asset_source'] = DEFAULT_SETTINGS['asset_source']
      end

      unless VALID_DARK_MODES.include?(merged['dark_mode'])
        merged['dark_mode'] = DEFAULT_SETTINGS['dark_mode']
      end

      unless VALID_TOOLBAR_SYNTAXES.include?(merged['toolbar_syntax'])
        merged['toolbar_syntax'] = DEFAULT_SETTINGS['toolbar_syntax']
      end

      merged['cdn_version'] = sanitize_version(merged['cdn_version'])
      merged['max_svg_size'] = sanitize_max_svg_size(merged['max_svg_size'])
      merged
    end

    def resolve_urls(view_context, raw_settings = nil)
      settings = normalized_settings(raw_settings)
      asset_source = settings['asset_source']

      if asset_source == 'local'
        resolve_local_urls(view_context)
      else
        base_url = remote_base_url(asset_source, settings)
        if base_url.empty?
          resolve_local_urls(view_context)
        else
          REMOTE_FILES.transform_values { |filename| "#{base_url}#{filename}" }
        end
      end
    end

    def resolve_local_urls(view_context)
      VENDOR_FILES.transform_values do |logical_path|
        extract_javascript_src(view_context, logical_path)
      end
    end

    def extract_javascript_src(view_context, logical_path)
      if view_context.respond_to?(:javascript_include_tag)
        tag = view_context.javascript_include_tag(logical_path, plugin: PLUGIN_ID).to_s
        match = tag.match(/\bsrc=["']([^"']+)["']/)
        return CGI.unescapeHTML(match[1]) if match
      end

      "/plugin_assets/#{PLUGIN_ID}/javascripts/#{logical_path}.js"
    end

    def remote_base_url(asset_source, settings)
      case asset_source
      when 'cdn_jsdelivr'
        "https://cdn.jsdelivr.net/npm/@plantuml/core@#{settings['cdn_version']}/"
      when 'cdn_unpkg'
        "https://unpkg.com/@plantuml/core@#{settings['cdn_version']}/"
      when 'custom'
        normalize_base_url(settings['custom_asset_base_url'])
      else
        ''
      end
    end

    def normalize_base_url(url)
      trimmed = url.to_s.strip
      return '' if trimmed.empty?
      return '' if trimmed.match?(/[\s\u0000-\u001f\u007f"'<>\\]/)

      if trimmed.start_with?('/')
        return '' if trimmed.start_with?('//')

        return trimmed.end_with?('/') ? trimmed : "#{trimmed}/"
      end

      uri = URI.parse(trimmed)
      return '' unless %w[http https].include?(uri.scheme) && uri.host && !uri.host.empty?

      trimmed.end_with?('/') ? trimmed : "#{trimmed}/"
    rescue URI::InvalidURIError
      ''
    end

    def sanitize_version(version)
      trimmed = version.to_s.strip
      return DEFAULT_CDN_VERSION unless trimmed.match?(/\A[0-9A-Za-z._-]+\z/)

      trimmed
    end

    def sanitize_max_svg_size(value)
      parsed = Integer(value.to_s.strip, 10)
      parsed >= 0 ? parsed : 8192
    rescue ArgumentError
      8192
    end

    def boolean_setting?(value)
      %w[1 true yes on].include?(value.to_s.strip.downcase)
    end
  end
end
