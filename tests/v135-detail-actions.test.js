// v1.0.35 owner: detail Play big, Trailer/Share small circle
// icon buttons with no text; trailer popup + share link kept;
// mobile one-line fit, PC centre alignment. Public locked.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const view = () => read('apps/web/features/title/TitleView.jsx');
const css = () => read('apps/web/app/globals.css');

test('Play is the one big button', () => {
  const v = view();
  assert.match(v, /btn btn-play detail-play-btn/);
  assert.match(v, /<Icon name="play" filled size=\{24\} \/> \{playBusy \? 'Loading…' : 'Play'\}/);
  const c = css();
  assert.match(c, /v1\.0\.35 owner: detail Play big/);
  assert.match(c, /\.detail-play-btn\{min-height:50px;\s*\n?\s*padding:12px 30px;font-size:16\.5px/);
});

test('Trailer and Share are circle icons, no text label', () => {
  const v = view();
  assert.match(v, /detail-circle-btn detail-share/);
  assert.match(v, /detail-circle-btn detail-trailer/);
  assert.match(v, /aria-label="Watch trailer" title="Trailer"/);
  assert.match(v, /aria-label=\{copied \? 'Share link copied' : 'Share'\}/);
  // no text-bearing Trailer/Share hero buttons remain
  assert.doesNotMatch(v, /btn-glass" onClick=\{\(\) => setPopup\('trailer'\)\}/);
  assert.doesNotMatch(v, /\{copied \? 'Copied' : 'Share'\}/);
  // order in every state: trailer circle then share circle
  assert.equal((v.match(/\{trailerBtn\}/g) || []).length, 3);
  assert.equal((v.match(/\{shareBtn\}/g) || []).length, 3);
  const c = css();
  assert.match(c, /\.detail-circle-btn\{width:44px;height:44px;min-height:44px;padding:0;\s*\n?\s*border-radius:50%/);
  assert.match(c, /\.detail-circle-btn\.copied\{background:linear-gradient\(120deg,#ff2d55,#ff9500\)/);
});

test('trailer popup and share link behaviour kept', () => {
  const v = view();
  assert.match(v, /popup === 'trailer' && t\.trailer/);
  assert.match(v, /youtube-nocookie\.com\/embed\//);
  assert.match(v, /navigator\.share\(/);
  assert.match(v, /navigator\.clipboard\.writeText\(shareUrl\)/);
  assert.match(v, /canonicalPath/);
});

test('mobile fit + PC alignment + skeleton mirrors row', () => {
  const c = css();
  assert.match(c, /\.detail-page \.hero-actions\{align-items:center;gap:10px\}/);
  const v135 = c.slice(c.indexOf('v1.0.35 owner'));
  assert.match(v135, /@media\(max-width:820px\)\{[\s\S]*?\.detail-play-btn\{min-height:48px/);
  assert.match(c, /\.skl-btn-circle\{width:44px;height:44px;border-radius:50%/);
  const l = read('apps/web/components/ui/Loading.jsx');
  assert.match(l, /skl-btn-play/);
  assert.equal((l.match(/skl-btn-circle/g) || []).length, 2);
});

test('version 1.0.35 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.35', p);
});
