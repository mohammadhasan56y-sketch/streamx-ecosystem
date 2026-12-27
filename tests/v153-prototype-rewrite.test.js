// v1.0.53 owner: admin prototype design rewrite, সব feature
// রেখে — Dashboard exception-first, Add Content sticky
// preview/checklist, Library compact strip, Discover poster
// grid, Rows drag-order + toggle, Requests queue table,
// Media/API compact table, Auto Post one Save, Security Fix,
// Backup table. ZIP নয়।
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('version 1.0.53 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
      'apps/admin/package.json', 'apps/api/package.json',
      'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('prototype design system imported last, theme-safe', () => {
  const layout = read('apps/admin/app/layout.jsx');
  assert.ok(layout.indexOf("import './prototype.css'")
    > layout.indexOf("import './theme.css'"));
  const css = read('apps/admin/app/prototype.css');
  for (const cls of ['sxproto-strip', 'sxproto-exc', 'sxproto-table',
      'sxproto-drag', 'sxproto-savebar', 'sxproto-check',
      'sxproto-empty'])
    assert.ok(css.includes(cls), cls);
});

test('dashboard exception-first, no duplicate alerts card', () => {
  const d = read('apps/admin/app/dashboard/page.jsx');
  assert.match(d, /sxproto-exc/);
  assert.match(d, /All clear/);
  assert.match(d, /sxproto-strip/);
  assert.doesNotMatch(d, /<h3>Alerts<\/h3>/);
  assert.match(d, /Recent activity/);
  assert.match(d, /Today Tasks/);
});

test('rows drag-order, toggle save, poster strip, API row-order', () => {
  const r = read('apps/admin/app/rows/page.jsx');
  assert.match(r, /sxproto-drag/);
  assert.match(r, /draggable/);
  assert.match(r, /Move \$\{name\} up/);
  assert.match(r, /action: 'row-order'/);
  assert.match(r, /action: 'row-toggle'/);
  assert.match(r, /sxproto-posters/);
  assert.match(r, /Save order/);
  const api = read('apps/api/src/routes/admin/rows.js');
  assert.match(api, /b\.action === 'row-order'/);
  assert.match(api, /isRemovedRowSlug/);
});

test('add content sticky preview, checklist, single artwork editor', () => {
  const page = read('apps/admin/app/add-content/page.jsx');
  assert.match(page, /sxproto-ac-/);
  assert.match(page, /readyGate/);
  const details = read(
    'apps/admin/features/content/add-content/DetailsCard.jsx');
  assert.doesNotMatch(details, /Trailer link/);
  const poster = read(
    'apps/admin/features/content/add-content/PosterCard.jsx');
  assert.match(poster, /Poster link/);
  assert.match(poster, /Banner link/);
});

test('library/discover/requests/media/api/security prototype layout', () => {
  const lib = read('apps/admin/app/library/page.jsx');
  assert.match(lib, /sxproto/);
  const tabs = read(
    'apps/admin/features/content/library/library-tabs.js');
  for (const id of ['all', 'movies', 'series', 'animation', 'draft',
      'processing', 'failed', 'broken', 'missing', 'upcoming', 'trash'])
    assert.ok(tabs.includes(`'${id}'`), id);
  const disc = read('apps/admin/app/discover/page.jsx');
  assert.match(disc, /Discover OMDb/);
  assert.match(disc, /Import to Draft/);
  const req = read('apps/admin/app/requests/page.jsx');
  assert.match(req, /sxproto/);
  const media = read('apps/admin/app/media-server/page.jsx');
  assert.match(media, /sxproto/);
  const keys = read('apps/admin/app/api-keys/page.jsx');
  assert.match(keys, /<Modal title="Add API"/);
  const sec = read(
    'apps/admin/features/system/security/SecurityPage.jsx');
  assert.match(sec, /Risk checklist/);
  assert.match(sec, /Fix/);
});

test('auto post one save bar; backup table, honest checksum', () => {
  const ap = read('apps/admin/app/auto-post/page.jsx');
  assert.match(ap, /sxproto/);
  assert.doesNotMatch(ap, /Save template/);
  assert.doesNotMatch(ap, /Save alerts/);
  const bk = read('apps/admin/app/system-backup/page.jsx');
  assert.match(bk, /sxproto/);
  assert.match(bk, /Checksum/);
  assert.match(bk, /Clear history/);
});
