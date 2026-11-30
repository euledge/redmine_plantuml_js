# Redmine PlantUML JS

[![CI](https://github.com/euledge/redmine_plantuml_js/actions/workflows/ci.yml/badge.svg)](https://github.com/euledge/redmine_plantuml_js/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Redmine](https://img.shields.io/badge/Redmine-5.x%20%7C%206.x%20%7C%207.x-b32024.svg)](https://www.redmine.org/)
[![@plantuml/core](https://img.shields.io/badge/%40plantuml%2Fcore-1.2026.10-informational.svg)](https://www.npmjs.com/package/@plantuml/core)
[![Browser Only](https://img.shields.io/badge/Runtime-TeaVM%20%2B%20Viz.js%20%28No%20Java%29-brightgreen.svg)](https://plantuml.com/)

A Redmine plugin that renders [PlantUML](https://plantuml.com/) diagrams **directly in the browser** using the official TeaVM + Viz.js JavaScript build ([`@plantuml/core`](https://www.npmjs.com/package/@plantuml/core)).

- **No Java, no Graphviz binary, and no external PlantUML server required.**
- **Offline / intranet ready** out of the box (bundles `@plantuml/core` locally by default, with optional CDN / custom URL switching).
- **Redmine 5.x, 6.x, and 7.x compatible** (Ruby 2.7–4.0, Rails 6.1–8.1, legacy `plugin_assets` and Propshaft asset pipeline).
- **On-demand loading**: `plantuml.js` and `viz-global.js` are only loaded on pages that actually contain PlantUML diagrams.
- **SVG sanitization**: Strips `<script>`, SMIL elements, inline event handlers (`on*`), external `<image>`/`<use>`/`<style>` references, and dangerous URL schemes before inserting SVG into the DOM.

## Screenshots

### Issue Rendering (Wiki Macro & Markdown Code Block + Viz.js)
![Issue Rendering](docs/images/issue_rendering.png)

### Editor Toolbar Button
![Editor Toolbar](docs/images/editor_toolbar.png)

### Plugin Configuration
![Plugin Settings](docs/images/plugin_settings.png)

## Requirements

| Redmine Version | Ruby | Rails |
| --- | --- | --- |
| Redmine 7.0+ | 3.2, 3.3, 3.4, 4.0 (4.0.4+ recommended) | 8.1 |
| Redmine 6.0 / 6.1 | 3.1 – 3.4 | 7.2 |
| Redmine 5.0 / 5.1 | 2.7 – 3.2 | 6.1 |

## Installation

1. Clone or copy this repository into Redmine's `plugins/` directory as `redmine_plantuml_js`:

   ```bash
   cd /path/to/redmine/plugins
   git clone https://github.com/euledge/redmine_plantuml_js.git redmine_plantuml_js
   ```

2. **(Redmine 6.x / 7.x production environments)** Precompile assets if automatic asset update detection is disabled or timestamps are preserved:

   ```bash
   cd /path/to/redmine
   RAILS_ENV=production bundle exec rake assets:precompile
   ```

3. Restart Redmine. (No database migrations are required.)

## Usage

### 1. Wiki Macro (`{{plantuml}}`)

Works in both CommonMark Markdown and Textile:

```text
{{plantuml
@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi!
@enduml
}}
```

`@startuml` / `@enduml` may be omitted for standard UML diagrams. Optional arguments are supported:

- `dark=true` or `dark=false`: Override dark mode for this diagram
- `align=left|center|right`: Align the rendered diagram

Example:

```text
{{plantuml(dark=true, align=center)
@startuml
class User {
  +id: Integer
  +name: String
}
@enduml
}}
```

### 2. Markdown / Textile Code Blocks

Enabled by default (can be toggled in plugin settings). Supports `plantuml` and `puml` language tags:

````markdown
```plantuml
@startuml
Alice -> Bob : Authentication Request
Bob --> Alice : Authentication Response
@enduml
```
````

### 3. Editor Toolbar Button & Live Preview

- Click the PlantUML diagram button in the Redmine editor toolbar to insert a template (or wrap selected text).
- Switch to the **Preview** tab on Issues, Comments, or Wiki pages to preview rendered diagrams immediately.

## Configuration

Go to **Administration → Plugins → Redmine PlantUML JS → Configure**:

| Setting | Description | Default |
| --- | --- | --- |
| Asset source | `local` (bundled), `cdn_jsdelivr`, `cdn_unpkg`, or `custom` | `local` |
| `@plantuml/core` version (CDN) | Package version used when CDN source is selected | `1.2026.10` |
| Custom asset base URL | Base URL hosting `plantuml.js` and `viz-global.js` | *(empty)* |
| Standard library base URL | Sets `window.PLANTUML_STDLIB_BASE` for `!include <C4/...>`, etc. | *(empty)* |
| Render `plantuml` / `puml` code blocks | Automatically render fenced/HTML code blocks | Enabled |
| Dark mode | `off`, `on`, or `auto` (`prefers-color-scheme`) | `off` |
| Maximum SVG size (px) | Passed to `renderToString` (`0` disables limit) | `8192` |
| Editor toolbar insertion syntax | `auto`, `code_block`, or `macro` | `auto` |

## Updating Bundled `@plantuml/core`

To update the locally bundled `@plantuml/core` files:

```bash
./scripts/update_plantuml_core.sh 1.2026.10
```

## Running Tests

```bash
# Ruby syntax check & unit tests
ruby -c init.rb lib/redmine_plantuml_js/*.rb
ruby -Ilib -Itest/ruby test/ruby/asset_resolver_test.rb
ruby -Ilib -Itest/ruby test/ruby/macros_test.rb

# JavaScript unit tests (Node.js 22+)
node --test test/js/plantuml_js.test.mjs

# Browser E2E smoke test (requires Python Playwright + Chromium)
python3 test/js/e2e_smoke.py
```

## License

- Plugin code: MIT License (see [LICENSE](LICENSE))
- Bundled `@plantuml/core` assets: MIT License (see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md))
