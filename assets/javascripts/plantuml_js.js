(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RedminePlantumlJs = api;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    api.boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var META_NAME = 'redmine-plantuml-js-config';
  var CODE_BLOCK_SELECTOR = [
    'pre > code.plantuml',
    'pre > code.language-plantuml',
    'pre > code.puml',
    'pre > code.language-puml',
    'pre > code[data-language="plantuml"]',
    'pre > code[data-language="puml"]',
    'pre[data-language="plantuml"] > code',
    'pre[data-language="puml"] > code'
  ].join(', ');

  var BLOCKED_SVG_TAGS = {
    script: true,
    iframe: true,
    object: true,
    embed: true,
    applet: true,
    foreignobject: true
  };

  var URL_ATTRIBUTES = {
    href: true,
    'xlink:href': true,
    src: true,
    action: true,
    formaction: true
  };

  var scriptPromises = Object.create(null);
  var enginePromise = null;
  var observer = null;
  var scanTimer = null;

  function readConfig() {
    if (typeof document === 'undefined') {
      return null;
    }
    var meta = document.querySelector('meta[name="' + META_NAME + '"]');
    if (!meta) {
      return null;
    }
    try {
      return JSON.parse(meta.getAttribute('content') || '{}');
    } catch (err) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[redmine_plantuml_js] Failed to parse config:', err);
      }
      return null;
    }
  }

  function normalizeSource(rawText) {
    var text = String(rawText == null ? '' : rawText).replace(/\r\n?/g, '\n').trim();
    if (!text) {
      return '';
    }
    if (/^\s*@start[a-z0-9_]+/im.test(text)) {
      return text;
    }
    return '@startuml\n' + text + '\n@enduml';
  }

  function detectCompanionNeeds(source) {
    var text = String(source || '');
    return {
      themes: /^\s*!theme\b/im.test(text),
      openiconic: /<&[a-z0-9_-]+>/i.test(text),
      emoji: /<:[a-z0-9_+-]+:>|\B:[a-z0-9_+-]{2,}:\B/i.test(text)
    };
  }

  function isPlantumlCodeElement(codeEl) {
    if (!codeEl || !codeEl.tagName || codeEl.tagName.toLowerCase() !== 'code') {
      return false;
    }
    var pre = codeEl.parentElement;
    if (!pre || !pre.tagName || pre.tagName.toLowerCase() !== 'pre') {
      return false;
    }
    if (pre.classList && pre.classList.contains('plantuml-js-source')) {
      return false;
    }
    if (typeof pre.closest === 'function' && pre.closest('.plantuml-js-container')) {
      return false;
    }

    var className = String(codeEl.className || '');
    if (/(?:^|\s)(?:language-)?(?:plantuml|puml)(?:\s|$)/i.test(className)) {
      return true;
    }

    var dataLang = (codeEl.getAttribute && codeEl.getAttribute('data-language')) ||
      (pre.getAttribute && pre.getAttribute('data-language')) || '';
    return /^(?:plantuml|puml)$/i.test(String(dataLang).trim());
  }

  function isDangerousUrl(value) {
    var cleaned = String(value || '').replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (!cleaned) {
      return false;
    }
    return /^(?:javascript|vbscript|data):/i.test(cleaned);
  }

  function isDangerousStyle(value) {
    var text = String(value || '').toLowerCase();
    return /expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:/i.test(text);
  }

  function sanitizeSvgElement(svgRoot) {
    if (!svgRoot || !svgRoot.querySelectorAll) {
      return svgRoot;
    }

    var all = [svgRoot].concat(Array.prototype.slice.call(svgRoot.querySelectorAll('*')));
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      var tag = String(el.localName || el.tagName || '').toLowerCase();
      if (BLOCKED_SVG_TAGS[tag]) {
        if (el.parentNode) {
          el.parentNode.removeChild(el);
        }
        continue;
      }

      if (!el.attributes) {
        continue;
      }

      var attrs = Array.prototype.slice.call(el.attributes);
      for (var j = 0; j < attrs.length; j++) {
        var attr = attrs[j];
        var attrName = String(attr.name || '').toLowerCase();
        var attrValue = String(attr.value || '');

        if (attrName.indexOf('on') === 0) {
          el.removeAttribute(attr.name);
        } else if (URL_ATTRIBUTES[attrName] && isDangerousUrl(attrValue)) {
          el.removeAttribute(attr.name);
        } else if (attrName === 'style' && isDangerousStyle(attrValue)) {
          el.removeAttribute(attr.name);
        }
      }
    }

    return svgRoot;
  }

  function sanitizeSvgString(svgString) {
    var raw = String(svgString || '');
    if (!raw.trim()) {
      return '';
    }

    if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
      var parser = new DOMParser();
      var doc = parser.parseFromString(raw, 'image/svg+xml');
      var parseError = doc.querySelector && doc.querySelector('parsererror');
      var rootEl = doc.documentElement;
      if (!parseError && rootEl && String(rootEl.localName || rootEl.tagName || '').toLowerCase() === 'svg') {
        sanitizeSvgElement(rootEl);
        return new XMLSerializer().serializeToString(rootEl);
      }
    }

    // Fallback string sanitizer (for non-DOM test environments or malformed XML)
    return raw
      .replace(/<\s*(script|iframe|object|embed|applet|foreignobject)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|applet|foreignobject)\b[^>]*\/?\s*>/gi, '')
      .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '');
  }

  function resolveDarkMode(configDarkMode, containerDarkAttr, prefersDark) {
    if (containerDarkAttr === 'true') {
      return true;
    }
    if (containerDarkAttr === 'false') {
      return false;
    }
    if (configDarkMode === 'on') {
      return true;
    }
    if (configDarkMode === 'auto') {
      if (typeof prefersDark === 'boolean') {
        return prefersDark;
      }
      if (typeof window !== 'undefined' && window.matchMedia) {
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
      }
    }
    return false;
  }

  function buildRenderOptions(config, containerDarkAttr, prefersDark) {
    var opts = {
      dark: resolveDarkMode(config && config.darkMode, containerDarkAttr, prefersDark)
    };
    if (config && typeof config.maxSvgSize === 'number' && config.maxSvgSize >= 0) {
      opts.maxSvgSize = config.maxSvgSize;
    }
    return opts;
  }

  function loadClassicScript(url) {
    if (!url) {
      return Promise.resolve();
    }
    if (scriptPromises[url]) {
      return scriptPromises[url];
    }
    scriptPromises[url] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.onload = function () {
        resolve();
      };
      script.onerror = function () {
        delete scriptPromises[url];
        reject(new Error('Failed to load script: ' + url));
      };
      document.head.appendChild(script);
    });
    return scriptPromises[url];
  }

  function loadEngine(config) {
    if (enginePromise) {
      return enginePromise;
    }

    var urls = (config && config.urls) || {};
    if (!urls.viz || !urls.plantuml) {
      return Promise.reject(new Error('PlantUML engine URLs are not configured.'));
    }

    if (config.stdlibBaseUrl) {
      window.PLANTUML_STDLIB_BASE = config.stdlibBaseUrl;
    }

    enginePromise = loadClassicScript(urls.viz)
      .then(function () {
        return import(urls.plantuml);
      })
      .then(function (mod) {
        if (!mod || typeof mod.renderToString !== 'function') {
          throw new Error('Loaded PlantUML module does not export renderToString().');
        }
        return mod;
      })
      .catch(function (err) {
        enginePromise = null;
        throw err;
      });

    return enginePromise;
  }

  function loadCompanionsIfNeeded(config, source) {
    var urls = (config && config.urls) || {};
    var needs = detectCompanionNeeds(source);
    var tasks = [];

    if (needs.themes && urls.themes && !globalThis.PLANTUML_THEMES) {
      tasks.push(loadClassicScript(urls.themes).catch(function () {}));
    }
    if (needs.openiconic && urls.openiconic && !window.PLANTUML_OPENICONIC) {
      tasks.push(loadClassicScript(urls.openiconic).catch(function () {}));
    }
    if (needs.emoji && urls.emoji && !window.PLANTUML_EMOJI) {
      tasks.push(loadClassicScript(urls.emoji).catch(function () {}));
    }

    return tasks.length ? Promise.all(tasks) : Promise.resolve();
  }

  function upgradeCodeBlocks(rootEl) {
    var codeElements = rootEl.querySelectorAll(CODE_BLOCK_SELECTOR);
    var containers = [];

    for (var i = 0; i < codeElements.length; i++) {
      var codeEl = codeElements[i];
      if (!isPlantumlCodeElement(codeEl)) {
        continue;
      }
      var preEl = codeEl.parentElement;
      if (!preEl || !preEl.parentNode) {
        continue;
      }

      var container = document.createElement('div');
      container.className = 'plantuml-js-container';
      container.setAttribute('data-plantuml-mode', 'codeblock');

      preEl.parentNode.insertBefore(container, preEl);
      preEl.classList.add('plantuml-js-source');
      container.appendChild(preEl);
      containers.push(container);
    }

    return containers;
  }

  function extractSourceFromContainer(container) {
    var codeEl = container.querySelector('pre.plantuml-js-source > code') ||
      container.querySelector('pre > code') ||
      container.querySelector('pre');
    if (!codeEl) {
      return '';
    }
    return codeEl.textContent || '';
  }

  function renderErrorIntoContainer(container, message, rawSource, config) {
    var i18n = (config && config.i18n) || {};
    var errorBox = document.createElement('div');
    errorBox.className = 'plantuml-js-error';

    var title = document.createElement('div');
    title.className = 'plantuml-js-error-title';
    title.textContent = (i18n.renderError || 'PlantUML rendering error') + ': ' + String(message || 'Unknown error');
    errorBox.appendChild(title);

    if (rawSource) {
      var details = document.createElement('details');
      details.className = 'plantuml-js-source-details';
      var summary = document.createElement('summary');
      summary.textContent = i18n.showSource || 'Show source';
      var pre = document.createElement('pre');
      var code = document.createElement('code');
      code.textContent = rawSource;
      pre.appendChild(code);
      details.appendChild(summary);
      details.appendChild(pre);
      errorBox.appendChild(details);
    }

    var existingOutput = container.querySelector('.plantuml-js-output');
    if (existingOutput) {
      existingOutput.remove();
    }
    var existingLoading = container.querySelector('.plantuml-js-loading');
    if (existingLoading) {
      existingLoading.remove();
    }

    container.setAttribute('data-plantuml-status', 'error');
    container.appendChild(errorBox);
  }

  function renderSvgIntoContainer(container, svgString) {
    var safeSvg = sanitizeSvgString(svgString);
    var output = document.createElement('div');
    output.className = 'plantuml-js-output';

    if (typeof DOMParser !== 'undefined') {
      var doc = new DOMParser().parseFromString(safeSvg, 'image/svg+xml');
      var svgNode = doc.documentElement;
      if (svgNode && String(svgNode.localName || svgNode.tagName || '').toLowerCase() === 'svg') {
        output.appendChild(document.importNode(svgNode, true));
      }
    }

    var existingLoading = container.querySelector('.plantuml-js-loading');
    if (existingLoading) {
      existingLoading.remove();
    }
    var existingError = container.querySelector('.plantuml-js-error');
    if (existingError) {
      existingError.remove();
    }

    container.setAttribute('data-plantuml-status', 'rendered');
    container.appendChild(output);
  }

  function renderContainer(container, config) {
    var rawSource = extractSourceFromContainer(container);
    var normalized = normalizeSource(rawSource);
    if (!normalized) {
      container.setAttribute('data-plantuml-status', 'empty');
      return Promise.resolve();
    }

    var i18n = (config && config.i18n) || {};
    container.setAttribute('data-plantuml-status', 'rendering');

    var loading = document.createElement('div');
    loading.className = 'plantuml-js-loading';
    loading.textContent = i18n.loading || 'Rendering PlantUML diagram...';
    container.appendChild(loading);

    var options = buildRenderOptions(config, container.getAttribute('data-plantuml-dark'));

    return Promise.all([
      loadEngine(config),
      loadCompanionsIfNeeded(config, normalized)
    ]).then(function (results) {
      var engine = results[0];
      return new Promise(function (resolve) {
        try {
          engine.renderToString(
            normalized.split('\n'),
            function (svg) {
              renderSvgIntoContainer(container, svg);
              resolve();
            },
            function (errMsg) {
              renderErrorIntoContainer(container, errMsg, rawSource, config);
              resolve();
            },
            options
          );
        } catch (err) {
          renderErrorIntoContainer(container, err && err.message ? err.message : String(err), rawSource, config);
          resolve();
        }
      });
    }).catch(function (err) {
      renderErrorIntoContainer(container, err && err.message ? err.message : String(err), rawSource, config);
    });
  }

  function scanAndRender(rootEl) {
    var config = readConfig();
    if (!config) {
      return;
    }

    var scope = rootEl && rootEl.querySelectorAll ? rootEl : document;
    if (config.enableCodeBlock !== false) {
      upgradeCodeBlocks(scope);
    }

    var pending = scope.querySelectorAll('.plantuml-js-container:not([data-plantuml-status])');
    if (!pending.length) {
      return;
    }

    for (var i = 0; i < pending.length; i++) {
      renderContainer(pending[i], config);
    }
  }

  function scheduleScan() {
    if (scanTimer) {
      clearTimeout(scanTimer);
    }
    scanTimer = setTimeout(function () {
      scanTimer = null;
      scanAndRender(document);
    }, 80);
  }

  function startObserver() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) {
      return;
    }
    observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        if (mutations[i].addedNodes && mutations[i].addedNodes.length > 0) {
          scheduleScan();
          return;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function boot() {
    var onReady = function () {
      scanAndRender(document);
      startObserver();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', onReady);
    } else {
      onReady();
    }

    document.addEventListener('turbo:load', function () {
      scanAndRender(document);
      startObserver();
    });

    if (typeof window.jQuery === 'function') {
      window.jQuery(document).on('ajaxComplete', function () {
        scheduleScan();
      });
    }
  }

  return {
    boot: boot,
    scanAndRender: scanAndRender,
    normalizeSource: normalizeSource,
    detectCompanionNeeds: detectCompanionNeeds,
    isPlantumlCodeElement: isPlantumlCodeElement,
    isDangerousUrl: isDangerousUrl,
    isDangerousStyle: isDangerousStyle,
    sanitizeSvgString: sanitizeSvgString,
    sanitizeSvgElement: sanitizeSvgElement,
    resolveDarkMode: resolveDarkMode,
    buildRenderOptions: buildRenderOptions
  };
});
