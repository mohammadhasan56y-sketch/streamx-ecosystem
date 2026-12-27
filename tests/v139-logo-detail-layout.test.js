// v1.0.39 owner: (1) STREAMX wordmark always visible — the
// hover-only logo bug (v1.0.37 background:transparent erased the
// gradient behind gradient-clipped transparent text; only the
// higher-specificity :hover rule restored it) is fixed at the
// root; (2) mobile detail back = small arrow icon only, no
// "Back" text, 44px tap target; (3) Play + Trailer/Share
// circles beside the poster, title/meta below Play, story
// below that, one group one border, clean backdrop, mobile
// detail nav logo-only; (4) PC Play narrower than v1.0.35.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const css = () => read('apps/web/app/globals.css');
const v139 = () => css().slice(css().indexOf('v1.0.39 owner'));
const view = () => read('apps/web/features/title/TitleView.jsx');

test('logo root cause gone: no transparent background on .logo', () => {
  const c = css();
  // the exact v1.0.37 rule that erased the gradient is removed
  assert.doesNotMatch(c,
    /#topNav \.logo,#topNav \.logo-link\{background:transparent/);
  assert.doesNotMatch(c, /#topNav \.logo\{[^}]*background:transparent/);
  // gradient clip re-asserted for the plain non-hover state,
  // header + footer, always opaque/visible
  const v = v139();
  assert.match(v, /\.sx-logo \.logo,#topNav \.logo,\.footer-brand \.logo,/);
  assert.match(v, /background:var\(--brand-grad\);-webkit-background-clip:text;\s*\n?\s*background-clip:text;color:transparent;opacity:1;\s*\n?\s*visibility:visible/);
  // hover is not the only visible state: the non-hover selector
  // above carries the same declarations (no hover-only rule)
  assert.doesNotMatch(v, /\.logo\{[^}]*opacity:0/);
  assert.doesNotMatch(v, /\.logo\{[^}]*visibility:hidden/);
  // nav stays solid opaque, scroll blur does not return
  assert.doesNotMatch(v, /backdrop-filter:blur/);
  assert.match(c, /\.nav-links a,\.nav-right \.nav-icon,\.nav-req\{\s*\n?\s*background:#0a1128/);
  // wordmark only in header/footer — no S/favicon icon component
  const sh = read('apps/web/components/shell/Shell.jsx');
  assert.equal((sh.match(/<Logo[ />]/g) || []).length, 2);
  const logo = read('apps/web/components/ui/Logo.jsx');
  assert.match(logo, />STREAMX</);
  assert.doesNotMatch(logo, /<img|<svg/);
});

test('mobile back: small arrow icon only, no text, 44px target', () => {
  const v = view();
  assert.match(v, /className="detail-back" onClick=\{goBack\}\s*\n?\s*aria-label="Back to previous page">\s*\n?\s*<Icon name="back" \/><span className="detail-back-label">Back<\/span>/);
  const c = v139();
  const mobile = c.slice(c.indexOf('@media(max-width:820px)'));
  assert.match(mobile, /\.detail-back\{width:44px;height:44px;min-height:44px;/);
  assert.match(mobile, /\.detail-back \.detail-back-label\{display:none\}/);
  assert.match(mobile, /\.detail-back svg\{width:20px;height:20px\}/);
  // backdrop stays clean: back only, no title/actions on it
  const hero = v.slice(v.indexOf('className="detail-hero"'),
    v.indexOf('className="detail-body"'));
  assert.match(hero, /detail-back/);
  assert.doesNotMatch(hero, /<h1>|hero-actions/);
});

test('Play beside poster, title/meta below Play, story below', () => {
  const v = view();
  const group = v.slice(v.indexOf('className="detail-group"'));
  const poster = group.indexOf('detail-poster-col');
  const head = group.indexOf('className="detail-head"');
  const info = group.indexOf('className="detail-info"');
  assert.ok(poster > -1 && head > poster && info > head);
  const headBlock = group.slice(head, info);
  const actions = headBlock.indexOf('className="hero-actions"');
  const h1 = headBlock.indexOf('<h1>{t.title}</h1>');
  const meta = headBlock.indexOf('detail-hero-meta');
  assert.ok(actions > -1 && h1 > actions && meta > h1,
    'actions -> title -> meta inside head');
  assert.match(headBlock, /btn btn-play detail-play-btn/);
  assert.match(headBlock, /\{trailerBtn\}/);
  assert.match(headBlock, /\{shareBtn\}/);
  // story/overview in info, below the head, same one-border group
  assert.ok(group.indexOf('className={`syn') > info);
  for (const x of ['detail-details', 'cast-track', 'shot-track',
    'seasonSelect'])
    assert.ok(group.indexOf(x) > head, x);
  const c = v139();
  // mobile: head beside poster (col 2), not full-width row
  const mobile = c.slice(c.indexOf('@media(max-width:820px)'));
  assert.match(mobile, /\.detail-head\{grid-column:2;grid-row:1\}/);
  assert.match(mobile,
    /\.detail-group \.detail-poster-col\{grid-column:1;\s*\n?\s*grid-row:1\/span 2\}/);
  assert.match(mobile, /\.detail-group \.detail-info\{grid-column:2;grid-row:2;/);
  // mobile detail nav still logo-only (v1.0.36), PC nav intact
  assert.match(css(), /#topNav\.detail-nav \.nav-right\{display:none\}/);
  const sh = read('apps/web/components/shell/Shell.jsx');
  assert.match(sh, /<NavSearch \/>/);
  assert.match(sh, /className="nav-req"/);
  // skeleton mirrors actions -> title -> meta
  const l = read('apps/web/components/ui/Loading.jsx');
  const sk = l.slice(l.indexOf('function DetailSkeleton'));
  assert.ok(sk.indexOf('skl-actions') < sk.indexOf('skl-title'));
  assert.ok(sk.indexOf('skl-title') < sk.indexOf('skl-meta'));
});

test('PC Play narrower, mobile Play fits beside poster', () => {
  const c = v139();
  const pc = c.split('@media(max-width:820px)')[0];
  // v1.0.35 PC padding was 12px 30px; v1.0.39 narrows to 22px
  assert.match(pc,
    /\.detail-page \.hero-actions \.detail-play-btn\{padding:12px 22px;/);
  assert.match(pc, /\.skl-btn-play\{width:118px\}/);
  const mobile = c.slice(c.indexOf('@media(max-width:820px)'));
  assert.match(mobile,
    /\.detail-play-btn\{min-height:46px;\s*\n?\s*padding:10px 17px;font-size:15px/);
  assert.match(mobile, /@media\(max-width:380px\)\{[\s\S]*?\.detail-play-btn\{padding:10px 13px\}/);
  // trailer/share circles unchanged, no text labels
  assert.match(css(), /\.detail-circle-btn\{width:44px;height:44px/);
});

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
