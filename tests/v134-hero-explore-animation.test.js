// v1.0.34 owner: hero overview/story removed; mobile skeleton
// Trending Now never enters the hero on any page; navigation
// blur behind logo/icons removed; Explore All has NO hero and
// carries All/Trending/Action/Thriller genre filters (Top 10
// Bangladesh keeps ranked order); hero only on Home/Movies/
// Series/Animation; Animation fully isolated (never Home/
// Movies/Series/OTT, OTT never in Animation).
// Run: node tests/v134-hero-explore-animation.test.js
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('version 1.0.35 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json']) {
    assert.equal(JSON.parse(read(p)).version, '1.0.35', p);
  }
});

test('hero: genre/category + name + rating + year only', () => {
  const hero = read('apps/web/components/catalog/Hero.jsx');
  assert.ok(!hero.includes('hero-syn'));
  assert.ok(!hero.includes('t.synopsis'));
  assert.ok(!hero.includes('t.overview'));
  assert.ok(!hero.includes('truncateWords'));
  assert.ok(hero.includes('t.genres.slice(0, 2)'));
  assert.ok(hero.includes('hero-title'));
  assert.ok(hero.includes('t.rating.toFixed(1)'));
  assert.ok(hero.includes('{t.year}'));
  // no extra type/artist/meta line under the title
  assert.ok(!hero.includes('<span>{typeLabel(t)}</span>'));
});

test('skeleton + loaded rows stay below hero, every page', () => {
  const css = read('apps/web/app/globals.css');
  const v134 = css.slice(css.indexOf('v1.0.34 owner'));
  assert.ok(v134.includes('.hero-zone + .rows,.catalog-skeleton .rows{'));
  assert.ok(v134.includes('margin-top:14px'));
  assert.ok(v134.includes('margin-top:12px'));
  assert.ok(!/\.rows\{margin-top:-/.test(v134));
  const loading = read('apps/web/components/ui/Loading.jsx');
  assert.ok(loading.includes('className="catalog-skeleton"'));
  // section pages: hero skeleton then heading + serial grid
  for (const f of ['MoviesView', 'SeriesView', 'AnimationView']) {
    assert.ok(read(`apps/web/features/catalog/${f}.jsx`)
      .includes('<CatalogSkeleton grid heading='), f);
  }
  assert.ok(read('apps/web/features/catalog/HomeView.jsx')
    .includes('<CatalogSkeleton label='));
});

test('navigation blur removed behind logo and icons', () => {
  const css = read('apps/web/app/globals.css');
  const v134 = css.slice(css.indexOf('v1.0.34 owner'));
  assert.ok(v134.includes('#topNav,#topNav.solid,#topNav .logo'));
  assert.ok(v134.includes('.nav-links a,.nav-right .nav-icon,.nav-req'));
  assert.ok(v134.includes('#bottomNav,#bottomNav a{'));
  assert.ok(v134.includes('backdrop-filter:none'));
  assert.ok(v134.includes('#topNav::before{content:none;display:none'));
});

test('hero only Home/Movies/Series/Animation, never Explore/OTT', () => {
  for (const f of ['HomeView', 'MoviesView', 'SeriesView',
    'AnimationView']) {
    assert.ok(read(`apps/web/features/catalog/${f}.jsx`)
      .includes('<Hero items='), f);
  }
  const row = read('apps/web/features/catalog/RowView.jsx');
  assert.ok(!row.includes('<Hero'));
  assert.ok(!row.includes('hero-zone'));
  assert.ok(!read('apps/web/app/rows/[slug]/loading.jsx')
    .includes('Hero'));
  assert.ok(!read('apps/web/features/catalog/OttView.jsx')
    .includes('<Hero'));
  const heroApi = read('apps/api/src/services/catalog/hero.js');
  assert.ok(heroApi.includes("home: ['movie', 'series']"));
  assert.ok(heroApi.includes("animation: ['animation_movie', 'animation_series']"));
});

test('Explore All filters: All / Trending / Action / Thriller genres', () => {
  const row = read('apps/web/features/catalog/RowView.jsx');
  assert.ok(row.includes("{ value: 'all', label: 'All'"));
  assert.ok(row.includes("{ value: 'trending', label: 'Trending'"));
  assert.ok(row.includes("const priority = ['Action', 'Thriller'"));
  assert.ok(row.includes('row-filters'));
  assert.ok(row.includes('aria-pressed={filter === f.value}'));
  assert.ok(row.includes('skl-filter-chip'));
  // Trending sorts by real views; genre narrows inside collection
  assert.ok(row.includes('t.raw?.views ?? t.views'));
  assert.ok(row.includes("filter.startsWith('genre:')"));
  // Animation is not a filter chip; OTT platforms never filter here
  assert.ok(row.includes("label.toLowerCase() === 'animation'"));
  assert.ok(!row.slice(row.indexOf('const filters')).includes('ottPlatforms'));
  // row endpoint attaches real view counts for Trending
  const api = read('apps/api/src/routes/public/catalog.js');
  assert.ok(api.includes('FROM views WHERE title_id = ANY($1::uuid[])'));
  assert.ok(api.includes('Explore All has NO hero'));
  const css = read('apps/web/app/globals.css');
  assert.ok(css.includes('.row-filter{min-height:44px') ||
    css.includes('min-height:44px;padding:9px 15px'));
});

test('Animation isolated in API SQL truth', () => {
  const helper = read('apps/api/src/services/catalog/animationSql.js');
  assert.ok(helper.includes('animationMarkerSql'));
  assert.ok(helper.includes("lower(g.v) = 'animation'"));
  assert.ok(helper.includes('special_categories'));
  assert.ok(helper.includes('nonAnimationSql'));
  assert.ok(helper.includes('typeConditionSql'));
  const api = read('apps/api/src/routes/public/catalog.js');
  // home titles/coming-soon, catalog all/ott/upcoming, platform
  // counts all use the non-animation truth; no raw type-only leak
  assert.ok(!api.includes("lower(t.type) IN ('movie','series')"));
  assert.ok((api.match(/nonAnimationSql\('t'\)/g) || []).length >= 5);
  assert.ok(api.includes('typeConditionSql(typeMap[type])'));
  const heroApi = read('apps/api/src/services/catalog/hero.js');
  assert.ok(heroApi.includes('typeConditionSql(types)'));
  const rows = read('apps/api/src/services/catalog/computedRows.js');
  assert.ok(rows.includes('typeConditionSql(types)'));
  assert.ok(rows.includes('ott_not_in_animation'));
  // client defence in depth
  const data = read('apps/web/features/catalog/catalog-data.js');
  assert.ok(data.includes('OTT never enters Animation'));
  assert.ok(data.includes('animationOnly ? t.isAnim : !t.isAnim'));
  const ott = read('apps/web/features/catalog/OttView.jsx');
  assert.ok(ott.includes('!t.isAnim'));
  const hero = read('apps/web/components/catalog/Hero.jsx');
  assert.ok(hero.includes('animationOnly ? t.isAnim : !t.isAnim'));
});
