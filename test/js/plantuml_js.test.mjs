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

test('sanitizeSvgString strips scripts, event handlers, and javascript: links while keeping safe links', () => {
  const dirty = [
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">',
    '<script>alert("xss")</script>',
    '<a href="javascript:alert(2)" xlink:href="javascript:alert(3)"><text onclick="evil()">Bad</text></a>',
    '<a href="https://plantuml.com"><text>Good</text></a>',
    '</svg>'
  ].join('');

  const clean = plantumlJs.sanitizeSvgString(dirty);
  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /onload=/i);
  assert.doesNotMatch(clean, /onclick=/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /https:\/\/plantuml\.com/);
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
