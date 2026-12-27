// v1.0.43 owner rows round: browser personal rows (For You
// after a few days, Continue Watching, Because You Watched),
// Trending 15-day window claims first then falls back to the
// priority row, Bangla/Bollywood primary priority, one card
// one row while scrolling (Explore All full set), Animation
// isolated, Movies/Series/Animation rows default ON, admin
// Hero button merged into the page tabs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
      'apps/admin/package.json', 'apps/api/package.json',
      'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('trending 15d claims first, then priority row', () => {
  const api = read('apps/api/src/services/catalog/computedRows.js');
  assert.match(api, /interval '15 days'/);
  assert.match(api, /views_15d/);
  assert.ok(!api.includes("interval '7 days'"));
  const { dedupePageRows } = require(
    '../apps/api/src/services/catalog/computedRows');
  const t = (id, extra = {}) => ({ id, title: `T${id}`,
    type: 'movie', genres: ['Action'], languages: ['Hindi'],
    country: 'India', release_date: '2024-01-01', ...extra });
  const shared = t(1, { genres: ['Action', 'Crime', 'Thriller'] });
  const mk = (slug, group, titles) => ({ row: { slug,
      row_group: group, enabled: true, min_titles: 1 },
    titles, eligible_total: titles.length, placed_ids: [] });
  // While trending: shared shows in Trending only.
  let entries = dedupePageRows([
    { ...mk('trending-now', 'top', [shared]), basis: 'views_15d' },
    mk('bollywood', 'country', [shared, t(2)]),
    mk('action', 'genre', [shared, t(3)]),
  ]);
  const inRow = (slug) => entries.find(e => e.row.slug === slug)
    .titles.map(x => x.id);
  assert.deepEqual(inRow('trending-now'), [1]);
  assert.ok(!inRow('bollywood').includes(1));
  assert.ok(!inRow('action').includes(1));
  // Dropped out of Trending: falls back to Bollywood (primary
  // priority over genre), still exactly one row.
  entries = dedupePageRows([
    { ...mk('trending-now', 'top', [t(9)]), basis: 'views_15d' },
    mk('bollywood', 'country', [shared, t(2)]),
    mk('action', 'genre', [shared, t(3)]),
    mk('crime', 'genre', [shared, t(4)]),
  ]);
  const seen = entries.flatMap(e => e.titles.map(x => x.id));
  assert.equal(seen.filter(id => id === 1).length, 1);
  assert.ok(entries.find(e => e.row.slug === 'bollywood')
    .titles.some(x => x.id === 1), 'Bollywood priority');
});

test('bangla priority over genre', () => {
  const { dedupePageRows, primaryRowSlug } = require(
    '../apps/api/src/services/catalog/computedRows');
  const bangla = { id: 1, title: 'B1', type: 'movie',
    genres: ['Action', 'Thriller'], languages: ['Bangla'],
    country: 'Bangladesh', release_date: '2024-01-01' };
  assert.equal(primaryRowSlug(bangla), 'bangla-cinema');
  const mk = (slug, group, titles) => ({ row: { slug,
      row_group: group, enabled: true, min_titles: 1 },
    titles, eligible_total: titles.length, placed_ids: [] });
  const other = { ...bangla, id: 2, title: 'B2' };
  const entries = dedupePageRows([
    mk('action', 'genre', [bangla, other]),
    mk('bangla-cinema', 'country', [bangla, other]),
  ]);
  assert.ok(entries.find(e => e.row.slug === 'bangla-cinema')
    .titles.some(x => x.id === 1));
  assert.ok(!entries.find(e => e.row.slug === 'action')
    .titles.some(x => x.id === 1));
});

test('personal rows: browser taste, gates, isolation', () => {
  const personal = read('apps/web/lib/personal.js');
  assert.match(personal, /sx_personal_v1/);
  assert.match(personal, /FOR_YOU_MIN_DAYS = 3/);
  assert.match(personal, /FOR_YOU_MIN_WATCHES = 5/);
  assert.match(personal, /filter\(\(w\) => !w\.isAnim\)/);
  const home = read('apps/web/features/catalog/HomeView.jsx');
  assert.match(home, /buildPersonalRows\(pool, personal\)/);
  assert.match(home, /\[p\.forYou, p\.continueWatching\]/);
  const title = read('apps/web/features/title/TitleView.jsx');
  assert.match(title, /recordWatch\(t\)/);
  // Explore All stays the full eligible set.
  const catalog = read('apps/api/src/routes/public/catalog.js');
  assert.match(catalog, /rowVisibleTitles\(def, \{\s*limit: 200/);
});

test('section rows default on, hero merged into tabs', () => {
  const hook = read('apps/web/features/catalog/use-catalog-section.js');
  assert.match(hook, /useState\(true\)/);
  const rows = read('apps/admin/app/rows/page.jsx');
  assert.ok(!rows.includes('<h3>Hero</h3>'), 'top hero card gone');
  assert.match(rows, /Hero \$\{pageTab\}/);
  assert.match(rows, /Browser personal/);
});
