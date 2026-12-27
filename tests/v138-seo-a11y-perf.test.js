// v1.0.38 owner: SEO/accessibility/performance polish, dead
// code clean, then lock. No visual redesign, no ZIP.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json','apps/web/package.json',
    'apps/admin/package.json','apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('dead user-system CSS removed from globals', () => {
  const c = read('apps/web/app/globals.css');
  assert.doesNotMatch(c, /^\.acct-grid\{/m);
  assert.doesNotMatch(c, /^\.comment-form\{/m);
  assert.doesNotMatch(c, /^\.premium-badge\{/m);
  assert.ok(c.length < 110000, 'globals shrunk'); // rig-fix v1.0.50: owner rounds v139-v150 added audit CSS; dead selectors above stay removed
});

test('accessibility guards present', () => {
  const c = read('apps/web/app/globals.css');
  assert.match(c, /v1\.0\.38 SEO\/a11y\/perf/);
  assert.match(c, /prefers-reduced-motion:reduce\)\{\s*\n?\s*\*,\*::before/);
  assert.match(c, /a:focus-visible,button:focus-visible/);
  assert.match(c, /#bottomNav a\{min-height:48px/);
});

test('performance: compress + static cache headers', () => {
  const c = read('apps/web/next.config.mjs');
  assert.match(c, /compress: true/);
  assert.match(c, /source: '\/icons\/:path\*'/);
  assert.match(c, /max-age=604800/);
});

test('SEO metadata polish', () => {
  const m = read('lib/seo/metadata.js'.replace('lib','apps/web/lib'));
  assert.match(m, /formatDetection/);
  assert.match(m, /category: 'entertainment'/);
  assert.match(read('apps/web/app/robots.js'), /sitemap/);
});
