(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RedminePlantumlJsToolbar = api;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    api.register();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var META_NAME = 'redmine-plantuml-js-config';
  var DEFAULT_SAMPLE = '@startuml\nAlice -> Bob : Hello\n@enduml';

  function readConfig() {
    if (typeof document === 'undefined' || !document.head) {
      return {};
    }
    var meta = document.head.querySelector('meta[name="' + META_NAME + '"]');
    if (!meta) {
      return {};
    }
    try {
      return JSON.parse(meta.getAttribute('content') || '{}');
    } catch (_err) {
      return {};
    }
  }

  function resolveSyntax(toolbarSyntax, textFormatting) {
    if (toolbarSyntax === 'code_block' || toolbarSyntax === 'macro') {
      return toolbarSyntax;
    }
    var fmt = String(textFormatting || '').toLowerCase();
    if (fmt.indexOf('markdown') !== -1 || fmt.indexOf('common_mark') !== -1) {
      return 'code_block';
    }
    return 'macro';
  }

  function buildPlantumlSnippet(selectedText, toolbarSyntax, textFormatting) {
    var syntax = resolveSyntax(toolbarSyntax, textFormatting);
    var inner = String(selectedText || '').replace(/\r\n?/g, '\n').trim();
    if (!inner) {
      inner = DEFAULT_SAMPLE;
    } else if (!/^\s*@start[a-z0-9_]+/im.test(inner)) {
      inner = '@startuml\n' + inner + '\n@enduml';
    }

    if (syntax === 'code_block') {
      return {
        prefix: '```plantuml\n',
        body: inner,
        suffix: '\n```\n'
      };
    }

    return {
      prefix: '{{plantuml\n',
      body: inner,
      suffix: '\n}}\n'
    };
  }

  function insertIntoTextarea(textarea, config) {
    if (!textarea) {
      return;
    }
    var start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
    var end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
    var selected = textarea.value.substring(start, end);
    var snippet = buildPlantumlSnippet(selected, config.toolbarSyntax, config.textFormatting);

    var insertion = snippet.prefix + snippet.body + snippet.suffix;
    textarea.value = textarea.value.substring(0, start) + insertion + textarea.value.substring(end);
    textarea.focus();
    var cursorPos = start + insertion.length;
    if (typeof textarea.setSelectionRange === 'function') {
      textarea.setSelectionRange(cursorPos, cursorPos);
    }
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function injectIntoExistingToolbars() {
    if (typeof document === 'undefined') {
      return;
    }
    var config = readConfig();
    var title = (config.i18n && config.i18n.toolbarTitle) || 'Insert PlantUML diagram';
    var bars = document.querySelectorAll('.jstElements');

    for (var i = 0; i < bars.length; i++) {
      var bar = bars[i];
      if (bar.querySelector('.jstb_plantuml')) {
        continue;
      }

      var wrapper = bar.parentElement;
      var textarea = wrapper && wrapper.querySelector('textarea');
      if (!textarea) {
        continue;
      }

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jstb_plantuml';
      btn.title = title;
      btn.tabIndex = 200;
      btn.setAttribute('aria-label', title);

      var span = document.createElement('span');
      span.textContent = title;
      btn.appendChild(span);

      (function (targetTextarea) {
        btn.addEventListener('click', function () {
          insertIntoTextarea(targetTextarea, config);
        });
      })(textarea);

      bar.appendChild(btn);
    }
  }

  function registerButton() {
    if (typeof window !== 'undefined' && typeof window.jsToolBar !== 'undefined') {
      var elements = window.jsToolBar.prototype && window.jsToolBar.prototype.elements;
      if (elements && !elements.plantuml) {
        var config = readConfig();
        var title = (config.i18n && config.i18n.toolbarTitle) || 'Insert PlantUML diagram';

        elements.plantuml = {
          type: 'button',
          title: title,
          fn: {
            wiki: function () {
              var textarea = this.textarea;
              var selected = '';
              if (textarea && typeof textarea.selectionStart === 'number' && typeof textarea.selectionEnd === 'number') {
                selected = textarea.value.substring(textarea.selectionStart, textarea.selectionEnd);
              }

              var snippet = buildPlantumlSnippet(selected, config.toolbarSyntax, config.textFormatting);
              if (selected) {
                if (/^\s*@start[a-z0-9_]+/im.test(selected.trim())) {
                  this.encloseLineSelection(snippet.prefix, snippet.suffix);
                } else {
                  this.encloseLineSelection(snippet.prefix + '@startuml\n', '\n@enduml' + snippet.suffix);
                }
              } else {
                this.encloseLineSelection(snippet.prefix + snippet.body + snippet.suffix, '');
              }
            }
          }
        };
      }
    }

    injectIntoExistingToolbars();
  }

  function register() {
    registerButton();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', registerButton);
    }
    document.addEventListener('turbo:load', registerButton);
  }

  return {
    register: register,
    resolveSyntax: resolveSyntax,
    buildPlantumlSnippet: buildPlantumlSnippet
  };
});
