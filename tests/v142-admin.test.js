// v1.0.42 owner admin round: Discover already-exists fills
// missing data, Which-rows small text gone, Import-to-Draft
// queue, home one-card-one-row (Explore All full set),
// Preview phase removed (Processing 3rd/last), Draft Edit
// not Logs, play count centred, 3-dot clean,
// Processing/Failed/Broken/Missing truth fixes.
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

test('home rows: one card one row, small catalog too', () => {
  const { dedupePageRows } = require(
    '../apps/api/src/services/catalog/computedRows');
  const t = (id, genres) => ({ id, title: `T${id}`, type: 'movie',
    genres, languages: ['Hindi'], country: 'India',
    release_date: '2024-01-01' });
  const shared = t(1, ['Action', 'Crime', 'Thriller']);
  const mk = (slug, group, titles) => ({ row: { slug,
      row_group: group, enabled: true, min_titles: 1 },
    titles, eligible_total: titles.length, placed_ids: [] });
  const entries = dedupePageRows([
    mk('bollywood', 'country', [shared, t(2, ['Drama'])]),
    mk('action', 'genre', [shared, t(3, ['Action'])]),
    mk('crime', 'genre', [shared, t(4, ['Crime'])]),
    mk('thriller', 'genre', [shared, t(5, ['Thriller'])]),
  ]);
  const seen = entries.flatMap(e => e.titles.map(x => x.id));
  assert.equal(seen.filter(id => id === 1).length, 1,
    'shared title in exactly one home row');
  assert.equal(new Set(seen).size, seen.length, 'no repeats');
  assert.equal(entries[0].small_catalog, false);
  // Explore All path stays the full eligible set.
  const catalog = read('apps/api/src/routes/public/catalog.js');
  assert.match(catalog, /rowVisibleTitles\(def, \{\s*limit: 200/);
});

test('already exists fills missing, never 409/modal block', () => {
  const api = read('apps/api/src/routes/admin/titles.js');
  assert.match(api, /function mergeMissing\(body, existing\)/);
  assert.match(api, /mergeMissing\(body, dup\.rows\[0\]\)/);
  assert.match(api, /mergeMissing\(normalizeTitleBody\(mergedInput\), existing\)/);
  assert.ok(!api.includes('already in the library'));
  const page = read('apps/admin/app/add-content/page.jsx');
  assert.ok(!page.includes('DuplicateModal'));
  assert.match(page, /if \(r\.libraryId\) setEditId/);
  const discover = read('apps/admin/app/discover/page.jsx');
  assert.match(discover, /Fill missing/);
  assert.match(discover, /Missing data filled/);
});

test('discover import queue: many clicks, sequential', () => {
  const d = read('apps/admin/app/discover/page.jsx');
  assert.match(d, /importChain\.current = importChain\.current/);
  assert.ok(!d.includes('if (importing) return'));
  assert.match(d, /Queued…/);
});

test('which rows small text removed', () => {
  const r = read('apps/admin/features/content/add-content/RowsCard.jsx');
  assert.ok(!r.includes('Auto from type, genre'));
  assert.match(r, /Which rows/);
});

test('preview removed, processing is 3rd/last phase', () => {
  const stepper = read(
    'apps/admin/features/content/add-content/PhaseStepper.jsx');
  assert.match(stepper, /\[3, 'Processing'\]/);
  assert.ok(!stepper.includes('Preview'));
  const page = read('apps/admin/app/add-content/page.jsx');
  assert.ok(!page.includes('PreviewPhase'));
  assert.ok(!page.includes('phase === 4'));
  assert.ok(!fs.existsSync(path.join(ROOT,
    'apps/admin/features/content/add-content/PreviewPhase.jsx')));
  assert.match(page, /return n >= 4 \? 3/);
});

test('draft Edit not Logs, 3-dot clean, plays centred', () => {
  const tabs = read('apps/admin/features/content/library/library-tabs.js');
  assert.match(tabs, /return \['edit'\]/);
  assert.ok(!tabs.includes("out.push('history')"));
  assert.ok(!tabs.includes("out.push(archived ? 'unarchive' : 'archive')"));
  const lib = read('apps/admin/app/library/page.jsx');
  for (const gone of ['Send to Bunny', 'Recheck source',
      'Post again', "a === 'history'", "a === 'archive'"])
    assert.ok(!lib.includes(gone), gone);
  assert.match(lib, /Replace source/);
  const css = read('apps/admin/app/globals.css');
  assert.match(css, /\.lib-plays\{text-align:center;justify-self:center\}/);
});

test('processing/failed/broken/missing truth', () => {
  const api = read('apps/api/src/routes/admin/titles.js');
  assert.match(api, /reconcileStaleProcessing/);
  assert.match(api, /effectiveStatus\(t\) === 'ready' \? 'ready'/);
  const counts = read('apps/api/src/services/catalog/catalogCounts.js');
  assert.match(counts, /status NOT IN \('trash','hidden'\)/);
  assert.match(counts, /EFF\} <> 'ready'/);
  const status = read('apps/api/src/services/catalog/titleStatus.js');
  assert.match(status, /e\.status NOT IN \('upcoming','processing'\)/);
  assert.match(status, /s\.kind='embed'/);
});
