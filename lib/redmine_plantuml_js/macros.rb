# frozen_string_literal: true

module RedminePlantumlJs
  # Renders HTML containers for the {{plantuml}} Wiki macro.
  # The raw PlantUML source is placed inside <pre class="plantuml-js-source"><code>
  # so it survives Redmine 7.0 Loofah HTML scrubbers and provides a readable fallback
  # in emails, PDF exports, or environments without JavaScript.
  module Macros
    ALLOWED_ALIGNMENTS = %w[left center right].freeze

    module_function

    def parse_options(args)
      options = {}
      Array(args).each do |arg|
        token = arg.to_s.strip
        next if token.empty?

        if token.include?('=')
          key, val = token.split('=', 2)
          key = key.to_s.strip.downcase
          val = val.to_s.strip.downcase
          case key
          when 'dark'
            options[:dark] = %w[1 true yes on].include?(val) ? 'true' : 'false'
          when 'align'
            options[:align] = val if ALLOWED_ALIGNMENTS.include?(val)
          end
        elsif token.downcase == 'dark'
          options[:dark] = 'true'
        elsif ALLOWED_ALIGNMENTS.include?(token.downcase)
          options[:align] = token.downcase
        end
      end
      options
    end

    def render_macro(view_context, args, text)
      source = text.to_s.gsub(/\r\n?/, "\n").strip
      if source.empty?
        return view_context.content_tag(
          :div,
          'PlantUML macro requires a diagram body.',
          class: 'plantuml-js-error'
        )
      end

      options = parse_options(args)
      classes = ['plantuml-js-container']
      classes << "plantuml-js-align-#{options[:align]}" if options[:align]

      data_attrs = { 'plantuml-mode' => 'macro' }
      data_attrs['plantuml-dark'] = options[:dark] if options.key?(:dark)

      code_tag = view_context.content_tag(:code, source)
      pre_tag = view_context.content_tag(:pre, code_tag, class: 'plantuml-js-source')
      view_context.content_tag(:div, pre_tag, class: classes.join(' '), data: data_attrs)
    end
  end
end

if defined?(Redmine::WikiFormatting::Macros)
  Redmine::WikiFormatting::Macros.register do
    desc <<~DESC
      Renders a PlantUML diagram directly in the browser using @plantuml/core (TeaVM + Viz.js).
      Example:
        {{plantuml
        @startuml
        Alice -> Bob: Hello
        @enduml
        }}

      Optional arguments:
        dark=true|false   Override dark mode for this diagram
        align=left|center|right   Align the rendered diagram
    DESC
    macro :plantuml do |_obj, args, text|
      RedminePlantumlJs::Macros.render_macro(self, args, text)
    end
  end
end
