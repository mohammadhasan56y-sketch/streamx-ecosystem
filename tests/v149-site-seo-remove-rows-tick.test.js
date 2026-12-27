// v1.0.49 owner: Site/SEO removed completely, Security
// simple, Rows professional/accurate (primary priority row,
// Trending 15 days then fallback), history clear options,
// Add Content small tick boxes + Which rows tick/cloud.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('site-seo admin page, nav and API route removed', () => {
  assert.equal(fs.existsSync('apps/admin/app/site-seo/page.jsx'), false);
  assert.equal(fs.existsSync('apps/api/src/routes/admin/siteSeo.js'), false);
  assert.doesNotMatch(read('apps/admin/components/shell/nav.jsx'),
    /site-seo|Site \/ SEO/);
  assert.doesNotMatch(read('apps/api/src/app.js'), /siteSeo/);
  // Public legal pages + one sitemap stay automatic.
  assert.match(read('apps/api/src/routes/public/catalog.js'),
    /\/v1\/public\/legal\/:page/);
  assert.match(read('apps/api/src/routes/public/catalog.js'),
    /\/v1\/public\/sitemap/);
});

test('security simple one plain list, clear history stays', () => {
  const ui = read('apps/admin/features/system/security/SecurityPage.jsx');
  assert.match(ui, /sx-sec-simple/);
  assert.doesNotMatch(ui, /Key security/);
  assert.ok((ui.match(/Clear history/g) || []).length >= 2);
  assert.match(read('apps/admin/app/dashboard/page.jsx'),
    /Clear recent activity/);
  assert.match(read('apps/admin/app/system-backup/page.jsx'),
    /Clear history logs/);
  assert.match(read('apps/api/src/routes/admin/system.js'),
    /clear-history-logs/);
});

test('auto row priority: industry before genre, OTT last', () => {
  const src = read('apps/admin/features/content/add-content/constants.js');
  const body = src.slice(src.indexOf('Priority order (owner v1.0.49)'));
  const order = ['add(industry', 'add(dubRows)', 'add(genreRows)',
    'add(specialRows)', "add(['OTT Platform'])"];
  const idx = order.map((k) => body.indexOf(k));
  assert.ok(idx.every((v) => v >= 0), JSON.stringify(idx));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
});

test('trending 15 days claims first, then primary fallback', () => {
  const src = read('apps/api/src/services/catalog/computedRows.js');
  assert.match(src, /interval '15 days'/);
  assert.match(src, /Trending claims FIRST/);
  assert.match(src, /falls back to its priority row/);
});

test('add content tick boxes + which rows tick/cloud', () => {
  const details = read(
    'apps/admin/features/content/add-content/DetailsCard.jsx');
  for (const label of ['Show in hero', 'Adult (hide everywhere)',
    'Trailer', 'Subtitle Auto'])
    assert.match(details, new RegExp(label.replace(/[()]/g, '\\$&')));
  assert.match(details, /sxac-tickbox/);
  const rows = read('apps/admin/features/content/add-content/RowsCard.jsx');
  assert.match(rows, /primary · auto/);
  assert.match(rows, /Trending 15 days/);
  assert.match(rows, /Explore All: every ticked row/);
});

test('version 1.0.50 everywhere', () => {
  for (const f of ['package.json', 'apps/admin/package.json',
    'apps/api/package.json', 'apps/web/package.json',
    'apps/worker/package.json'])
    assert.match(read(f), /"version": "1\.0\.53"/, f);
});
