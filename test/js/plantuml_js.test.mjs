import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plantumlJs = require('../../assets/javascripts/plantuml_js.js');
const toolbarJs = require('../../assets/javascripts/plantuml_toolbar.js');

test('normalizeSource wraps bare UML content with @startuml/@enduml', () => {
  assert.equal(
    plantumlJs.normalizeSource('Alice -> Bob : Hello'),
    '@startuml\nAlice -> Bob : Hello\n@enduml'
  );
});

test('normalizeSource preserves existing @start* directives', () => {
  const mindmap = '@startmindmap\n* root\n** child\n@endmindmap';
  assert.equal(plantumlJs.normalizeSource(mindmap), mindmap);

  const uml = '@startuml\nA -> B\n@enduml';
  assert.equal(plantumlJs.normalizeSource(uml), uml);
});

test('normalizeSource returns empty string for blank input', () => {
  assert.equal(plantumlJs.normalizeSource('   \r\n  '), '');
});

test('detectCompanionNeeds identifies themes, openiconic, and emoji usage', () => {
  assert.deepEqual(plantumlJs.detectCompanionNeeds('@startuml\nA -> B\n@enduml'), {
    themes: false,
    openiconic: false,
    emoji: false
  });

  assert.deepEqual(
    plantumlJs.detectCompanionNeeds('@startuml\n!theme cerulean\nA -> B : <&key> <:smile:>\n@enduml'),
    {
      themes: true,
      openiconic: true,
      emoji: true
    }
  );
});

test('isPlantumlCodeElement detects CommonMark and Textile code blocks and ignores macro fallback', () => {
  const mkCode = (className, dataLang, preClass = '', preDataLang = '') => {
    const pre = {
      tagName: 'PRE',
      classList: { contains: (c) => preClass.split(/\s+/).includes(c) },
      getAttribute: (k) => (k === 'data-language' ? preDataLang : null)
    };
    return {
      tagName: 'CODE',
      className,
      parentElement: pre,
      getAttribute: (k) => (k === 'data-language' ? dataLang : null)
    };
  };

  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('plantuml syntaxhl', '')), true);
  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('language-puml', '')), true);
  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('', 'plantuml')), true);
  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('', '', '', 'puml')), true);
  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('ruby', 'ruby')), false);
  assert.equal(plantumlJs.isPlantumlCodeElement(mkCode('plantuml', '', 'plantuml-js-source')), false);
});

test('sanitizeSvgString strips scripts, SMIL elements, event handlers, style imports, external image/use refs, and javascript: links', () => {
  const dirty = [
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
    '<style>@import url(https://evil.example/x.css); .a { background: url(https://evil.example/b.png); }</style>',
    '<script>alert("xss")</script>',
    '<animate attributeName="href" to="javascript:alert(9)" />',
    '<set attributeName="onmouseover" to="alert(8)" />',
    '<image href="https://evil.example/track.png" width="10" height="10" />',
    '<use href="https://evil.example/evil.svg#x" />',
    '<use href="#local-icon" />',
    '<a href="javascript:alert(2)" xlink:href="javascript:alert(3)"><text onclick="evil()">Bad</text></a>',
    '<a href="https://plantuml.com"><text>Good</text></a>',
    '</svg>'
  ].join('');

  const clean = plantumlJs.sanitizeSvgString(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /<animate/i);
  assert.doesNotMatch(clean, /<set\b/i);
  assert.doesNotMatch(clean, /@import/i);
  assert.doesNotMatch(clean, /evil\.example/i);
  assert.doesNotMatch(clean, /onload=/i);
  assert.doesNotMatch(clean, /onclick=/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /#local-icon/);
  assert.match(clean, /https:\/\/plantuml\.com/);
});

test('isSafeScriptUrl allows https/http and single-slash relative paths but blocks protocol-relative and dangerous schemes', () => {
  assert.equal(plantumlJs.isSafeScriptUrl('/plugin_assets/redmine_plantuml_js/javascripts/plantuml.js'), true);
  assert.equal(plantumlJs.isSafeScriptUrl('https://cdn.jsdelivr.net/npm/@plantuml/core@1.2026.10/plantuml.js'), true);
  assert.equal(plantumlJs.isSafeScriptUrl('//evil.example/plantuml.js'), false);
  assert.equal(plantumlJs.isSafeScriptUrl('javascript:alert(1)'), false);
  assert.equal(plantumlJs.isSafeScriptUrl('data:text/javascript,alert(1)'), false);
  assert.equal(plantumlJs.isSafeScriptUrl('https://evil.example/a b.js'), false);
});

test('isSafeLinkUrl allows https, http, relative paths, and fragments while rejecting dangerous schemes', () => {
  assert.equal(plantumlJs.isSafeLinkUrl('https://example.com/issues/1'), true);
  assert.equal(plantumlJs.isSafeLinkUrl('/issues/1'), true);
  assert.equal(plantumlJs.isSafeLinkUrl('#section-1'), true);
  assert.equal(plantumlJs.isSafeLinkUrl('//evil.example/phish'), false);
  assert.equal(plantumlJs.isSafeLinkUrl('javascript:alert(1)'), false);
  assert.equal(plantumlJs.isSafeLinkUrl('  java\nscript:alert(1)'), false);
  assert.equal(plantumlJs.isSafeLinkUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('resolveDarkMode prioritizes container attribute over global config and auto preference', () => {
  assert.equal(plantumlJs.resolveDarkMode('off', 'true', false), true);
  assert.equal(plantumlJs.resolveDarkMode('on', 'false', true), false);
  assert.equal(plantumlJs.resolveDarkMode('on', null, false), true);
  assert.equal(plantumlJs.resolveDarkMode('auto', null, true), true);
  assert.equal(plantumlJs.resolveDarkMode('auto', null, false), false);
});

test('toolbar buildPlantumlSnippet selects syntax based on setting and Redmine text_formatting', () => {
  const md = toolbarJs.buildPlantumlSnippet('', 'auto', 'common_mark');
  assert.equal(md.prefix, '```plantuml\n');
  assert.match(md.body, /@startuml/);

  const textile = toolbarJs.buildPlantumlSnippet('', 'auto', 'textile');
  assert.equal(textile.prefix, '{{plantuml\n');
  assert.equal(textile.suffix, '\n}}\n');

  const forcedMacro = toolbarJs.buildPlantumlSnippet('A -> B', 'macro', 'common_mark');
  assert.equal(forcedMacro.prefix, '{{plantuml\n');
  assert.equal(forcedMacro.body, '@startuml\nA -> B\n@enduml');
});
