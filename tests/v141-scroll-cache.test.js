// v1.0.41 owner: scroll down loads gradually, scroll back up
// loads again — cache not retained (Android + iOS). Root
// causes: posters decoded oversized (w780 in card srcSet,
// fetchPriority=low re-decode queue), rows mounted only
// 800px ahead, every poster carried will-change/filter
// layers mobile browsers evict, and an identical background
// revalidate replaced state with new objects, re-rendering
// every card. Fixes lock those, design unchanged.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('card poster decode is phone-sized, not low priority', () => {
  const c = read('apps/web/components/catalog/Card.jsx');
  assert.match(c, /tmdbSrcSet\(artSrc, \[342, 500\]\)/);
  assert.doesNotMatch(c, /fetchPriority="low"/);
  assert.match(c, /loading="lazy" decoding="async"/);
});

test('rows mount well before they scroll into view', () => {
  assert.match(read('apps/web/components/catalog/Row.jsx'),
    /rootMargin: '1400px 0px'/);
});

test('no per-card compositor layer or filter at rest', () => {
  const css = read('apps/web/app/globals.css');
  const v141 = css.slice(css.indexOf('v1.0.41 scroll-cache'));
  assert.match(v141, /\.card \.poster\{will-change:auto\}/);
  assert.match(v141,
    /\.card:hover \.poster,\.card:focus-within \.poster\{will-change:transform\}/);
  assert.match(v141, /\.poster \.p-sx \.sx-mark\{filter:none\}/);
});

test('identical revalidate keeps the paint, delete still shows', () => {
  const d = read('apps/web/features/catalog/catalog-data.js');
  assert.match(d, /export function viewSignature\(value\)/);
  assert.match(d, /export function sameView\(a, b\)/);
  for (const p of [
    'apps/web/features/catalog/HomeView.jsx',
    'apps/web/features/catalog/use-catalog-section.js',
    'apps/web/features/catalog/OttView.jsx',
  ]) assert.match(read(p),
    /setState\(\(s\) => \(sameView\(s, next\) \? s : next\)\)/, p);
  // signature covers identity + artwork + status, so a
  // delete/publish/poster change is never swallowed
  assert.match(d, /t\?\.poster, t\?\.backdrop, t\?\.status/);
});

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
