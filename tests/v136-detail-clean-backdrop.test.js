// v1.0.36 owner: backdrop clean (image+shade+Back only), title/
// meta/Play/Trailer/Share inside the one border group beside the
// poster; mobile detail top nav = STREAMX logo only (search/
// request removed), PC navigation unchanged. Nothing else moves.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const view = () => read('apps/web/features/title/TitleView.jsx');
const css = () => read('apps/web/app/globals.css');
const v136 = () => css().slice(css().indexOf('v1.0.36 owner'));

test('backdrop clean: no title/buttons on it, Back stays', () => {
  const v = view();
  const hero = v.slice(v.indexOf('className="detail-hero"'),
    v.indexOf('className="detail-body"'));
  assert.match(hero, /className="shade"/);
  assert.match(hero, /className="detail-back"/);
  assert.doesNotMatch(hero, /<h1>/);
  assert.doesNotMatch(hero, /hero-actions/);
  assert.doesNotMatch(hero, /detail-hero-content/);
  assert.doesNotMatch(v, /detail-hero-content/);
});

test('title/meta/actions inside border group beside poster', () => {
  const v = view();
  const group = v.slice(v.indexOf('className="detail-group"'));
  const poster = group.indexOf('detail-poster-col');
  const head = group.indexOf('className="detail-head"');
  const info = group.indexOf('className="detail-info"');
  assert.ok(poster > -1 && head > poster && info > head,
    'poster -> head -> info inside group');
  const headBlock = group.slice(head, info);
  assert.match(headBlock, /<h1>\{t\.title\}<\/h1>/);
  assert.match(headBlock, /detail-hero-meta/);
  assert.match(headBlock, /btn btn-play detail-play-btn/);
  assert.match(headBlock, /\{trailerBtn\}/);
  assert.match(headBlock, /\{shareBtn\}/);
  // overview/details/cast/screenshots still in the same group
  for (const x of ['detail-details', 'cast-track', 'shot-track'])
    assert.ok(group.indexOf(x) > head, x);
  const c = v136();
  assert.match(c, /\.detail-head\{grid-column:2;grid-row:1/);
  assert.match(c, /\.detail-group \.detail-poster-col\{grid-column:1;grid-row:1\/span 2\}/);
  // v1.0.39 supersedes the mobile full-width head: Play sits
  // beside the poster, title/story below it (v139 test locks it)
  const c39 = css().slice(css().indexOf('v1.0.39 owner'));
  assert.match(c39, /@media\(max-width:820px\)\{[\s\S]*?\.detail-head\{grid-column:2;grid-row:1\}/);
});

test('mobile detail nav logo only, PC unchanged', () => {
  const sh = read('apps/web/components/shell/Shell.jsx');
  assert.match(sh, /isDetail = \/\^\\\/\(movie\|title\|s\)\\\//);
  assert.match(sh, /detail-nav/);
  // search + request still rendered (PC keeps them)
  assert.match(sh, /<NavSearch \/>/);
  assert.match(sh, /className="nav-req"/);
  const c = v136();
  // hiding is mobile-scoped only
  assert.match(c, /@media\(max-width:820px\)\{[\s\S]*?#topNav\.detail-nav \.nav-right\{display:none\}/);
  assert.doesNotMatch(c.split('@media(max-width:820px)')[0],
    /detail-nav \.nav-right\{display:none\}/);
});

test('skeleton mirrors clean backdrop + head in group', () => {
  const l = read('apps/web/components/ui/Loading.jsx');
  const sk = l.slice(l.indexOf('function DetailSkeleton'));
  assert.match(sk, /detail-hero skl-hero" aria-hidden="true" \/>/);
  assert.doesNotMatch(sk, /detail-hero-content/);
  assert.ok(sk.indexOf('detail-group') < sk.indexOf('detail-head'));
  assert.match(sk, /skl-btn-play/);
  assert.equal((sk.match(/skl-btn-circle/g) || []).length, 2);
});

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
