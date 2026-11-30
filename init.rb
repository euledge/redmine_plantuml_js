# frozen_string_literal: true

require_relative 'lib/redmine_plantuml_js/asset_resolver'
require_relative 'lib/redmine_plantuml_js/macros'
require_relative 'lib/redmine_plantuml_js/hooks'

Redmine::Plugin.register :redmine_plantuml_js do
  name 'Redmine PlantUML JS'
  author 'Hitoshi Kuroyanagi'
  description 'Renders PlantUML diagrams directly in the browser using the official TeaVM + Viz.js build (@plantuml/core) without Java, Graphviz, or an external server.'
  version '0.1.1'
  url 'https://github.com/euledge/redmine_plantuml_js'
  author_url 'https://github.com/euledge'

  requires_redmine version_or_higher: '5.0.0'

  settings default: RedminePlantumlJs::AssetResolver::DEFAULT_SETTINGS,
           partial: 'settings/plantuml_js'
end
