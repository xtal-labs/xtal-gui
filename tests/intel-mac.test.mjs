// Check the actual release assets, including code pulled in from dependencies.
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { parse } from 'acorn';
import postcss from 'postcss';

const assets = readdirSync('dist/assets');
const read = (name) => readFileSync('dist/assets/' + name, 'utf8');

test('all chunks stay within the ES2021 syntax baseline (no class static blocks)', () => {
  for (const name of assets.filter((file) => file.endsWith('.js'))) {
    parse(read(name), { sourceType: 'module', ecmaVersion: 2021, sourceFile: name });
  }
});

test('the polyfill bundle loads first and restores missing WebKit APIs', () => {
  const html = readFileSync('dist/index.html', 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="\/assets\/([^"]+)"/g)];
  assert.match(scripts[0]?.[1], /^polyfills-.*\.js$/);
  assert.match(scripts[1]?.[1], /^index-.*\.js$/);
  const context = {
    DOMException, URL, URLSearchParams,
    crypto: { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) },
  };
  const result = runInNewContext([
    'delete Object.hasOwn; delete Array.prototype.at; delete globalThis.structuredClone;',
    read(scripts[0][1]),
    ';({ own: Object.hasOwn({x:0}, "x"), inherited: Object.hasOwn({}, "toString"),',
    'last: [1,2].at(-1), cloned: structuredClone({x:3}).x, id: crypto.randomUUID() })',
  ].join('\n'), context);
  assert.equal(result.own, true);
  assert.equal(result.inherited, false);
  assert.equal(result.last, 2);
  assert.equal(result.cloned, 3);
  assert.match(result.id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
});

test('layout and theme rules survive without cascade layers or modern color support', () => {
  const css = postcss.parse(assets.filter((name) => name.endsWith('.css')).map(read).join('\n'));
  css.walkAtRules('layer', () => assert.fail('Uncompiled CSS cascade layer'));
  // Ignore progressive enhancements while checking the fallback rules.
  css.walkAtRules('supports', (rule) => rule.remove());
  css.walkDecls((decl) => {
    assert.doesNotMatch(decl.value, /color-mix\(|\d+dvh\b/, decl.toString());
  });
  const properties = (selector) => {
    const names = new Set();
    css.walkRules((rule) => {
      if (rule.selector.split(':')[0] === selector) {
        rule.walkDecls((decl) => { names.add(decl.prop); });
      }
    });
    return names;
  };
  // The logo, chart buttons, sidebar and mempool all lost their padding on Big Sur.
  for (const selector of ['.px-4', '.px-2']) {
    const props = properties(selector);
    assert(props.has('padding-left') && props.has('padding-right'), selector);
  }
  for (const selector of ['.py-2\\.5', '.py-3']) {
    const props = properties(selector);
    assert(props.has('padding-top') && props.has('padding-bottom'), selector);
  }
  assert(properties('.h-dvh').has('height'));
  assert(properties('.bg-primary\\/20').has('background-color'));
});
