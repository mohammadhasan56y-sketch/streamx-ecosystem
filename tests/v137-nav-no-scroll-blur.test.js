// v1.0.37 owner: navigation scroll blur system fully removed.
// Scrolling brought a blurred scrim band behind the nav; now
// there is no scroll state/listener/'solid' class, no ::before
// scrim, and every nav pill is opaque solid navy (no
// translucency, no backdrop-filter in the navigation).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const css = () => read('apps/web/app/globals.css');
const v137 = () => css().slice(css().indexOf('v1.0.37 owner'));

test('no scroll state, listener or solid class in Shell', () => {
  const sh = read('apps/web/components/shell/Shell.jsx');
  assert.doesNotMatch(sh, /setScrolled|scrollY|'solid'/);
  assert.doesNotMatch(sh, /addEventListener\('scroll'/);
  // detail-nav (v1.0.36 mobile logo-only) still works
  assert.match(sh, /className=\{isDetail \? 'detail-nav' : undefined\}/);
});

test('scrim deleted, nav pills opaque solid, no nav blur', () => {
  const c = css();
  assert.doesNotMatch(c, /#topNav\.solid/);
  assert.doesNotMatch(c, /soft scrim fades in on scroll/);
  const v = v137();
  assert.match(v, /#topNav::before,#topNav::after\{content:none/);
  assert.match(v, /\.nav-links a,\.nav-right \.nav-icon,\.nav-req\{\s*\n?\s*background:#0a1128/);
  assert.match(v, /#bottomNav a\{background:#0a1128/);
  assert.match(v, /\.nav-search-form\{background:#080d24/);
  // no translucent rgba background on nav pills in v137 block
  assert.doesNotMatch(v, /background:rgba\(/);
  assert.doesNotMatch(v, /backdrop-filter:blur/);
  // active states unchanged
  assert.match(v, /\.nav-links a\.active\{background:#fff/);
  assert.match(v, /#bottomNav a\.active\{background:linear-gradient\(120deg,#ff2d55,#ff9500\)/);
});

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
