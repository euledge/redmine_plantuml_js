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
  var MAX_SOURCE_LENGTH = 65536;
  var MAX_DIAGRAMS_PER_PAGE = 30;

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
    foreignobject: true,
    animate: true,
    set: true,
    animatemotion: true,
    animatetransform: true,
    base: true,
    meta: true,
    link: true
  };

  var RESOURCE_REF_TAGS = {
    use: true,
    image: true,
    feimage: true
  };

  var URL_ATTRIBUTES = {
    href: true,
    'xlink:href': true,
    src: true,
    action: true,
    formaction: true
  };

  var URL_FUNCTION_ATTRIBUTES = {
    fill: true,
    stroke: true,
    filter: true,
    'clip-path': true,
    mask: true,
    'marker-start': true,
    'marker-mid': true,
    'marker-end': true
  };

  var scriptPromises = Object.create(null);
  var enginePromise = null;
  var observer = null;
  var observedBody = null;
  var scanTimer = null;
  var renderedCount = 0;

  function readConfig() {
    if (typeof document === 'undefined' || !document.head) {
      return null;
    }
    var meta = document.head.querySelector('meta[name="' + META_NAME + '"]');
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

  function isSafeScriptUrl(url) {
    var value = String(url || '').trim();
    if (!value || /[\s\u0000-\u001f\u007f"'<>\\]/.test(value)) {
      return false;
    }
    if (value.charAt(0) === '/') {
      return value.charAt(1) !== '/';
    }
    return /^https?:\/\/[^/]+/i.test(value);
  }

  function isFragmentOnlyUrl(value) {
    var cleaned = String(value || '').replace(/[\u0000-\u0020]+/g, '');
    return /^#[A-Za-z0-9_.:-]+$/.test(cleaned);
  }

  function isSafeLinkUrl(value) {
    var cleaned = String(value || '').replace(/[\u0000-\u0020]+/g, '');
    if (!cleaned) {
      return false;
    }
    if (cleaned.charAt(0) === '#') {
      return true;
    }
    if (cleaned.charAt(0) === '/') {
      return cleaned.charAt(1) !== '/';
    }
    return /^https?:\/\//i.test(cleaned);
  }

  function isDangerousUrl(value) {
    return !isSafeLinkUrl(value);
  }

  function isDangerousStyle(value) {
    var text = String(value || '').toLowerCase();
    return /@import\b|expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|url\s*\(\s*['"]?\s*(?!#)/i.test(text);
  }

  function sanitizeStyleText(cssText) {
    return String(cssText || '')
      .replace(/@import\b[^;]*;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/behavior\s*:[^;"]*;?/gi, '')
      .replace(/url\s*\(\s*['"]?\s*(?!#)[^)]*\)/gi, 'none');
  }

  function hasExternalUrlFunction(value) {
    var text = String(value || '');
    if (!/url\s*\(/i.test(text)) {
      return false;
    }
    return /url\s*\(\s*['"]?\s*(?!#)/i.test(text);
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

      if (tag === 'style' && typeof el.textContent === 'string') {
        el.textContent = sanitizeStyleText(el.textContent);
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
        } else if (URL_ATTRIBUTES[attrName]) {
          if (RESOURCE_REF_TAGS[tag]) {
            if (!isFragmentOnlyUrl(attrValue)) {
              el.removeAttribute(attr.name);
            }
          } else if (tag === 'a') {
            if (!isSafeLinkUrl(attrValue)) {
              el.removeAttribute(attr.name);
            }
          } else if (!isFragmentOnlyUrl(attrValue)) {
            el.removeAttribute(attr.name);
          }
        } else if (attrName === 'style' && isDangerousStyle(attrValue)) {
          el.removeAttribute(attr.name);
        } else if (URL_FUNCTION_ATTRIBUTES[attrName] && hasExternalUrlFunction(attrValue)) {
          el.removeAttribute(attr.name);
        }
      }

      if (tag === 'a' && el.getAttribute && String(el.getAttribute('target') || '').toLowerCase() === '_blank') {
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }

    return svgRoot;
  }

  function parseAndSanitizeSvg(svgString) {
    var raw = String(svgString || '');
    if (!raw.trim() || typeof DOMParser === 'undefined') {
      return null;
    }

    var parser = new DOMParser();
    var doc = parser.parseFromString(raw, 'image/svg+xml');
    var parseError = doc.querySelector && doc.querySelector('parsererror');
    var rootEl = doc.documentElement;
    if (parseError || !rootEl || String(rootEl.localName || rootEl.tagName || '').toLowerCase() !== 'svg') {
      return null;
    }

    return sanitizeSvgElement(rootEl);
  }

  function sanitizeSvgString(svgString) {
    var raw = String(svgString || '');
    if (!raw.trim()) {
      return '';
    }

    if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
      var sanitizedRoot = parseAndSanitizeSvg(raw);
      return sanitizedRoot ? new XMLSerializer().serializeToString(sanitizedRoot) : '';
    }

    // Fallback string sanitizer (only for non-DOM test environments)
    return raw
      .replace(/<\s*(script|iframe|object|embed|applet|foreignobject|animate|set|animatemotion|animatetransform|base|meta|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|applet|foreignobject|animate|set|animatemotion|animatetransform|base|meta|link)\b[^>]*\/?\s*>/gi, '')
      .replace(/<\s*style\b[^>]*>([\s\S]*?)<\s*\/\s*style\s*>/gi, function (_m, body) {
        return '<style>' + sanitizeStyleText(body) + '</style>';
      })
      .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '')
      .replace(/(<\s*(?:use|image|feimage)\b[^>]*?)\s+(?:xlink:)?href\s*=\s*(?:"(?!#)[^"]*"|'(?!#)[^']*')/gi, '$1');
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
    if (!isSafeScriptUrl(url)) {
      return Promise.reject(new Error('Blocked unsafe script URL: ' + url));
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
    if (!isSafeScriptUrl(urls.viz) || !isSafeScriptUrl(urls.plantuml)) {
      return Promise.reject(new Error('PlantUML engine URLs failed security validation.'));
    }

    if (config.stdlibBaseUrl && isSafeScriptUrl(config.stdlibBaseUrl)) {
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

      var targetEl = (preEl.parentElement && preEl.parentElement.classList && preEl.parentElement.classList.contains('pre-wrapper'))
        ? preEl.parentElement
        : preEl;
      if (!targetEl.parentNode) {
        continue;
      }

      var container = document.createElement('div');
      container.className = 'plantuml-js-container';
      container.setAttribute('data-plantuml-mode', 'codeblock');

      targetEl.parentNode.insertBefore(container, targetEl);
      preEl.classList.add('plantuml-js-source');
      container.appendChild(targetEl);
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

  function renderSvgIntoContainer(container, svgString, rawSource, config) {
    var svgNode = parseAndSanitizeSvg(svgString);
    if (!svgNode) {
      renderErrorIntoContainer(container, 'Invalid or unsafe SVG output', rawSource, config);
      return;
    }

    var output = document.createElement('div');
    output.className = 'plantuml-js-output';
    output.appendChild(document.importNode(svgNode, true));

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

    if (normalized.length > MAX_SOURCE_LENGTH) {
      renderErrorIntoContainer(
        container,
        'Diagram source exceeds maximum allowed length (' + MAX_SOURCE_LENGTH + ' chars)',
        rawSource,
        config
      );
      return Promise.resolve();
    }

    if (renderedCount >= MAX_DIAGRAMS_PER_PAGE) {
      renderErrorIntoContainer(
        container,
        'Exceeded maximum diagrams per page (' + MAX_DIAGRAMS_PER_PAGE + ')',
        rawSource,
        config
      );
      return Promise.resolve();
    }
    renderedCount += 1;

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
              renderSvgIntoContainer(container, svg, rawSource, config);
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

  function isOwnMutation(mutation) {
    var target = mutation && mutation.target;
    if (!target) {
      return false;
    }
    if (target.nodeType === 1 && typeof target.closest === 'function') {
      return Boolean(target.closest('.plantuml-js-container'));
    }
    return false;
  }

  function startObserver() {
    if (typeof MutationObserver === 'undefined' || !document.body) {
      return;
    }
    if (observer && observedBody === document.body) {
      return;
    }
    if (observer) {
      observer.disconnect();
    }
    observedBody = document.body;
    observer = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        if (isOwnMutation(mutations[i])) {
          continue;
        }
        if (mutations[i].addedNodes && mutations[i].addedNodes.length > 0) {
          scheduleScan();
          return;
        }
      }
    });
    observer.observe(observedBody, { childList: true, subtree: true });
  }

  function boot() {
    var onReady = function () {
      renderedCount = 0;
      scanAndRender(document);
      startObserver();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', onReady);
    } else {
      onReady();
    }

    document.addEventListener('turbo:load', function () {
      renderedCount = 0;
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
    isSafeScriptUrl: isSafeScriptUrl,
    isSafeLinkUrl: isSafeLinkUrl,
    isFragmentOnlyUrl: isFragmentOnlyUrl,
    isDangerousUrl: isDangerousUrl,
    isDangerousStyle: isDangerousStyle,
    sanitizeStyleText: sanitizeStyleText,
    sanitizeSvgString: sanitizeSvgString,
    sanitizeSvgElement: sanitizeSvgElement,
    parseAndSanitizeSvg: parseAndSanitizeSvg,
    resolveDarkMode: resolveDarkMode,
    buildRenderOptions: buildRenderOptions,
    MAX_SOURCE_LENGTH: MAX_SOURCE_LENGTH,
    MAX_DIAGRAMS_PER_PAGE: MAX_DIAGRAMS_PER_PAGE
  };
});
