const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('detail backdrop smaller but kept, mobile guarded', () => {
  const c = read('apps/web/app/globals.css');
  assert.match(c, /v1\.0\.33/);
  assert.match(c, /detail-hero\{height:clamp\(240px,36svh,360px\)/);
  assert.match(c, /detail-hero\{height:clamp\(210px,32svh,280px\)/);
});
test('overview/cast/screenshot in one group, one border, no inner borders', () => {
  const v = read('apps/web/features/title/TitleView.jsx');
  const g = v.indexOf('detail-group');
  assert.ok(g > -1 && g < v.indexOf('detail-main'));
  assert.ok(v.indexOf('>Cast<') > g && v.indexOf('>Screenshots<') > g);
  assert.ok(v.indexOf('More Like This') > v.indexOf('>Screenshots<'));
  const c = read('apps/web/app/globals.css');
  assert.match(c, /\.detail-group\{[^}]*border:1px solid/);
  assert.match(c, /\.detail-group \.info-cell\{border-top:0/);
  assert.match(c, /\.detail-group \.detail-streaming\{background:none;border:0/);
  assert.match(c, /\.detail-group \.ep\{border-top:0/);
  // skeleton same group shape
  assert.match(read('apps/web/components/ui/Loading.jsx'), /detail-group/);
});
test('smaller text, shorter PC detail', () => {
  const c = read('apps/web/app/globals.css');
  assert.match(c, /\.detail-info \.syn\{font-size:14px/);
  assert.match(c, /\.info-cell>span\{font-size:13px/);
  assert.match(c, /\.detail-sec h2\{font-size:15\.5px/);
});
test('version 1.0.35 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.35', p);
});
