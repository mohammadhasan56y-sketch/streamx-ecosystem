const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('search hover expands, click locks, 5s idle closes unlocked', () => {
  const s = read('apps/web/components/shell/NavSearch.jsx');
  assert.match(s, /onMouseEnter=\{hoverOpen\}/);
  assert.match(s, /onMouseLeave=\{hoverLeave\}/);
  assert.match(s, /setLocked\(true\)/);
  assert.match(s, /5000/);
  assert.match(s, /if \(locked\) return/);
});
test('request popup + footer old features, Join Telegram', () => {
  const s = read('apps/web/components/shell/Shell.jsx');
  for (const x of ['Request Title','Help','Terms','Privacy','DMCA','Join Telegram','RequestPopup'])
    assert.ok(s.includes(x), x);
});
test('detail backdrop/screenshot/cast smaller, black+navy, dense rows', () => {
  const c = read('apps/web/app/globals.css');
  assert.match(c, /v1\.0\.32/);
  assert.match(c, /detail-hero\{height:clamp\(240px,36svh,360px\)/);
  assert.match(c, /shot-track \.shot\{flex:0 0 min\(280px,68%\)\}/);
  assert.match(c, /cast-track \.cast\{width:64px\}/);
  assert.match(c, /--bg:#05070f/);
});
test('version 1.0.35', () => {
  assert.equal(JSON.parse(read('package.json')).version, '1.0.35');
});
