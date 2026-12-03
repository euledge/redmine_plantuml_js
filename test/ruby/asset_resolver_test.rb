# frozen_string_literal: true

require 'minitest/autorun'
require 'redmine_plantuml_js/asset_resolver'

class AssetResolverTest < Minitest::Test
  MockLegacyView = Struct.new(:prefix) do
    def javascript_include_tag(path, plugin:)
      "<script src=\"#{prefix}/plugin_assets/#{plugin}/javascripts/#{path}.js?1700000000\"></script>"
    end
  end

  MockPropshaftView = Struct.new(:prefix) do
    def javascript_include_tag(path, plugin:)
      "<script src=\"#{prefix}/assets/plugin_assets/#{plugin}/#{path}-deadbeef.js\"></script>"
    end
  end

  def test_default_settings_resolve_local_urls_for_redmine_5
    view = MockLegacyView.new('')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(view, {})

    assert_equal '/plugin_assets/redmine_plantuml_js/javascripts/vendor/plantuml/plantuml.js?1700000000', urls[:plantuml]
    assert_equal '/plugin_assets/redmine_plantuml_js/javascripts/vendor/plantuml/viz-global.js?1700000000', urls[:viz]
    assert_equal '/plugin_assets/redmine_plantuml_js/javascripts/vendor/plantuml/themes.js?1700000000', urls[:themes]
  end

  def test_local_urls_support_propshaft_and_sub_uri_for_redmine_6_and_7
    view = MockPropshaftView.new('/redmine')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(view, { 'asset_source' => 'local' })

    assert_equal '/redmine/assets/plugin_assets/redmine_plantuml_js/vendor/plantuml/plantuml-deadbeef.js', urls[:plantuml]
    assert_equal '/redmine/assets/plugin_assets/redmine_plantuml_js/vendor/plantuml/viz-global-deadbeef.js', urls[:viz]
  end

  def test_cdn_jsdelivr_urls
    view = MockPropshaftView.new('')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(
      view,
      { 'asset_source' => 'cdn_jsdelivr', 'cdn_version' => '1.2026.10' }
    )

    assert_equal 'https://cdn.jsdelivr.net/npm/@plantuml/core@1.2026.10/plantuml.js', urls[:plantuml]
    assert_equal 'https://cdn.jsdelivr.net/npm/@plantuml/core@1.2026.10/viz-global.js', urls[:viz]
  end

  def test_cdn_unpkg_urls
    view = MockPropshaftView.new('')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(
      view,
      { 'asset_source' => 'cdn_unpkg', 'cdn_version' => '1.2026.9' }
    )

    assert_equal 'https://unpkg.com/@plantuml/core@1.2026.9/plantuml.js', urls[:plantuml]
    assert_equal 'https://unpkg.com/@plantuml/core@1.2026.9/themes.js', urls[:themes]
  end

  def test_custom_base_url_normalizes_trailing_slash
    view = MockPropshaftView.new('')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(
      view,
      { 'asset_source' => 'custom', 'custom_asset_base_url' => 'https://intranet.example.com/plantuml' }
    )

    assert_equal 'https://intranet.example.com/plantuml/plantuml.js', urls[:plantuml]
    assert_equal 'https://intranet.example.com/plantuml/viz-global.js', urls[:viz]
  end

  def test_custom_base_url_rejects_javascript_scheme_and_falls_back_to_local
    view = MockPropshaftView.new('')
    urls = RedminePlantumlJs::AssetResolver.resolve_urls(
      view,
      { 'asset_source' => 'custom', 'custom_asset_base_url' => 'javascript:alert(1)' }
    )

    assert_match %r{\A/assets/plugin_assets/redmine_plantuml_js/}, urls[:plantuml]
  end

  def test_normalize_base_url_rejects_protocol_relative_and_malformed_urls
    assert_equal '', RedminePlantumlJs::AssetResolver.normalize_base_url('//evil.example/plantuml')
    assert_equal '', RedminePlantumlJs::AssetResolver.normalize_base_url('https://evil.example/a b')
    assert_equal '', RedminePlantumlJs::AssetResolver.normalize_base_url("https://evil.example/\nfoo")
    assert_equal '', RedminePlantumlJs::AssetResolver.normalize_base_url('https://')
    assert_equal '/redmine/plantuml/', RedminePlantumlJs::AssetResolver.normalize_base_url('/redmine/plantuml')
    assert_equal 'https://intranet.example/puml/', RedminePlantumlJs::AssetResolver.normalize_base_url('https://intranet.example/puml')
  end

  def test_normalized_settings_sanitizes_invalid_values
    normalized = RedminePlantumlJs::AssetResolver.normalized_settings(
      {
        'asset_source' => 'unknown',
        'cdn_version' => '1.0;rm -rf /',
        'dark_mode' => 'invalid',
        'max_svg_size' => '-10',
        'toolbar_syntax' => 'bogus'
      }
    )

    assert_equal 'local', normalized['asset_source']
    assert_equal RedminePlantumlJs::AssetResolver::DEFAULT_CDN_VERSION, normalized['cdn_version']
    assert_equal 'off', normalized['dark_mode']
    assert_equal 8192, normalized['max_svg_size']
    assert_equal 'auto', normalized['toolbar_syntax']
  end

  def test_max_svg_size_zero_is_preserved
    normalized = RedminePlantumlJs::AssetResolver.normalized_settings({ 'max_svg_size' => '0' })
    assert_equal 0, normalized['max_svg_size']
  end

  def test_default_cdn_version_matches_bundled_version_file
    bundled_version = File.read(RedminePlantumlJs::AssetResolver::VERSION_FILE).strip
    assert_equal bundled_version, RedminePlantumlJs::AssetResolver::DEFAULT_CDN_VERSION
  end
end
