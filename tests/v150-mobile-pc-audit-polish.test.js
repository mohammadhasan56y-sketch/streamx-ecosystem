// v1.0.50 owner: mobile + PC A-to-Z audit polish. Code audit
// geometry 320/360/390/430/768/821/1024/1440; locked design
// unchanged, back stays top-left (bottom would hit bottom nav).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const css = read('apps/web/app/globals.css');
const v150 = css.slice(css.indexOf('v1.0.50 owner'));

test('grid column counts steady (no 2-huge-columns at 360px)', () => {
  assert.match(v150, /max-width:480px\)\{\s*\.grid\{grid-template-columns:repeat\(3/);
  assert.match(v150, /min-width:481px\) and \(max-width:700px\)\{\s*\.grid\{grid-template-columns:repeat\(4/);
  assert.match(v150, /min-width:701px\) and \(max-width:820px\)\{\s*\.grid\{grid-template-columns:repeat\(5/);
  assert.match(v150, /min-width:821px\) and \(max-width:1024px\)\{\s*\.grid\{grid-template-columns:repeat\(6/);
  assert.match(v150, /\.grid\{padding-top:10px;margin-top:-10px\}/);
});

test('detail actions one line beside poster, long states wrap', () => {
  assert.match(v150, /\.detail-head \.hero-actions\{flex-wrap:nowrap\}/);
  assert.match(v150, /\.detail-page \.hero-actions \.detail-play-btn\{flex:1 1 auto/);
  assert.match(v150, /\.detail-head \.hero-actions \.chip\{max-width:100%;\s*white-space:normal/);
  // circles stay 44px, back stays top-left arrow on mobile
  assert.match(css, /\.detail-circle-btn\{width:44px;height:44px/);
  assert.match(css, /\.detail-back\{width:44px;height:44px/);
  assert.match(v150, /\.detail-back\{min-height:44px\}/);
  assert.match(v150, /\.row-back\{min-height:44px/);
});

test('card meta one line, row head one line', () => {
  assert.match(v150, /\.card-meta\{flex-wrap:nowrap/);
  assert.match(v150, /\.card-meta>span:not\(\.t\)\{flex:none;white-space:nowrap\}/);
  assert.match(v150, /\.row-head\{align-items:center;flex-wrap:nowrap\}/);
  assert.match(v150, /\.row-head \.see\{flex:none;margin-left:auto;min-height:40px/);
});

test('navigation locks unchanged: solid, no blur, logo gradient', () => {
  assert.match(css, /#topNav::before,#topNav::after\{content:none/);
  assert.match(css, /\.nav-links a,\.nav-right \.nav-icon,\.nav-req\{\s*background:#0a1128/);
  assert.match(css, /#bottomNav a\.active\{background:linear-gradient\(120deg,#ff2d55,#ff9500\)/);
  assert.match(css, /\.sx-logo \.logo,#topNav \.logo,\.footer-brand \.logo,/);
  assert.doesNotMatch(v150, /backdrop-filter/);
});

test('admin topbar touch targets 44px on mobile', () => {
  const admin = read('apps/admin/app/globals.css');
  assert.match(admin, /v1\.0\.50 mobile\/PC audit polish/);
  assert.match(admin, /\.topbar \.iconbtn\{width:44px;height:44px;flex:none\}/);
});

test('version 1.0.50 everywhere', () => {
  for (const f of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.match(read(f), /"version": "1\.0\.53"/, f);
});
