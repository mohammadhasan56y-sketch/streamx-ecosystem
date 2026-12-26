// v1.0.22 admin live-audit fixes — unit + wiring tests.
// Run: node --test tests/v122-admin/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8');

const fmt = await import(path.join(root, 'apps/admin/lib/utils/format.js'));

test('relTimeAgo never produces "now ago"', () => {
  const now = new Date().toISOString();
  assert.equal(fmt.relTimeAgo(now), 'just now');
  assert.equal(fmt.relTimeAgo(new Date(Date.now() - 5 * 60000).toISOString()), '5 min ago');
  assert.equal(fmt.relTimeAgo(new Date(Date.now() - 3 * 3600000).toISOString()), '3 hr ago');
  assert.equal(fmt.relTimeAgo(''), '');
  assert.equal(fmt.relTimeAgo('not-a-date'), '');
  for (const f of ['requests', 'system-backup']) {
    const src = read(`apps/admin/app/${f}/page.jsx`);
    assert.ok(!/\} ago/.test(src), `${f}: no "\${...} ago" pattern left`);
    assert.ok(src.includes('relTimeAgo'), `${f}: uses relTimeAgo`);
  }
  const sec = read('apps/admin/features/system/security/SecurityPage.jsx');
  assert.ok(!/\} ago/.test(sec) && sec.includes('relTimeAgo'),
    'security: uses relTimeAgo');
});

test('cleanAuditText strips raw UUIDs, keeps the readable detail', () => {
  const uuid = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
  assert.equal(fmt.cleanAuditText(uuid), '');
  assert.equal(fmt.cleanAuditText(`Parasite (SX1004) · ${uuid}`), 'Parasite (SX1004)');
  assert.equal(fmt.cleanAuditText('5 ok, 1 broken'), '5 ok, 1 broken');
  assert.equal(fmt.cleanAuditText(null), '');
});

test('dhakaDayKey is the Dhaka calendar day, not the UTC slice', () => {
  // 2026-12-24T19:30Z = 2026-12-25 01:30 in Dhaka.
  assert.equal(fmt.dhakaDayKey('2026-12-24T19:30:00Z'), '2026-12-25');
  assert.equal(fmt.dhakaDayKey('2026-12-24T10:00:00Z'), '2026-12-24');
});

test('Library: pager scrolls to list, one view option, menu clamped in layout viewport', () => {
  const src = read('apps/admin/app/library/page.jsx');
  assert.ok(src.includes('const goPage'), 'goPage exists');
  assert.ok(src.includes('listRef'), 'list ref for scroll target');
  assert.ok(!src.includes('window.visualViewport'), 'no visualViewport offset double-count');
  assert.ok(src.includes('menuActionsOf'), '3-dot menu actions');
  assert.equal((src.match(/>Public view</g) || []).length, 1, 'Public view once (row button only, not duplicated in menu)');
  assert.ok(src.includes('dhakaDateTime(metaLast)'), 'check card shows date + time');
  assert.ok(src.includes('Math.max(data?.total'), 'pager total never below loaded rows');
});

test('Dashboard presence poll merges the full count truth', () => {
  const src = read('apps/admin/app/dashboard/page.jsx');
  for (const k of ['draft_processing', 'no_source', 'alert_counts', 'catalog']) {
    assert.ok(src.includes(k), `dashboard merges ${k}`);
  }
  const shell = read('apps/admin/components/shell/AdminShell.jsx');
  assert.ok(shell.includes('sx-dashboard-updated'), 'shell bell refreshes on poll');
});

test('Site/SEO: GA status is labelled Google Analytics, not Cloudflare', () => {
  const src = read('apps/admin/app/site-seo/page.jsx');
  assert.ok(src.includes("['Google Analytics', seo.analytics]"));
  assert.ok(src.includes('ga_measurement_id'), 'reads snake_case GA id too');
});

test('Rows: Top 10 needs 10, dedupe, identical Bangla/Kolkata noted, no owner select', () => {
  const src = read('apps/admin/app/rows/page.jsx');
  assert.ok(src.includes("if (name === 'Top 10 Bangladesh') return 10"));
  assert.ok(src.includes('no row/home preview'), 'no preview');
  assert.ok(!src.includes("action: 'row-toggle'"), 'no owner row toggle save');
  assert.ok(!src.includes("action: 'row-min'"), 'no owner row-min save');
  // v1.0.23 owner rule: rows auto PLUS manual add (preview OK)
  const rowsCard = read('apps/admin/features/content/add-content/RowsCard.jsx');
  assert.ok(rowsCard.includes('Auto + Manual'), 'add-content rows auto + manual');
});

test('Requests: pending count is one truth, record dedupe by entity', () => {
  const req = read('apps/admin/app/requests/page.jsx');
  assert.ok(req.includes('sessionRecord.filter'), 'pending subtracts session dismissals');
  assert.ok(req.includes('entity_id || x.id'), 'record dedupe by entity');
  const rec = read('apps/admin/components/ui/RecordModal.jsx');
  assert.ok(rec.includes('dhakaDayKey(r.at)'), 'record date filter is Dhaka day');
});

test('Security: login result normalised, passkey label/date, audit UUID scrubbed', () => {
  const src = read('apps/admin/features/system/security/SecurityPage.jsx');
  assert.ok(src.includes("success: 'Successful'"), 'success -> Successful');
  assert.ok(src.includes('p.label'), 'passkey label read');
  assert.ok(src.includes('cleanAuditText(e.detail)'), 'audit detail scrubbed');
  assert.ok(src.includes('passkeys.length'), 'passkey count from list');
});

test('Backup: over-retention copies explained, never "keeps 4" beside 6 silently', () => {
  const src = read('apps/admin/app/system-backup/page.jsx');
  assert.ok(src.includes('copiesTotal > (keepCopies ?? 4)'), 'over-keep computed');
  assert.ok(src.includes('removed on the next backup'), 'explains prune timing');
  assert.ok(src.includes('retentionNote'), 'retention result surfaced');
});

test('Add Content: poster/banner separate upload, no blob saved, season guard', () => {
  const poster = read('apps/admin/features/content/add-content/PosterCard.jsx');
  assert.ok(poster.includes("pick('poster'") && poster.includes("pick('banner'"));
  assert.ok(poster.includes('readAsDataURL'), 'data URL, not blob');
  assert.ok(!poster.includes('createObjectURL'), 'no blob object URL stored');
  const page = read('apps/admin/app/add-content/page.jsx');
  assert.ok(page.includes("startsWith('blob:')"), 'blob artwork never submitted');
  assert.ok(page.includes('setYear(releaseDate.slice(0, 4))'), 'year box syncs');
  // v1.0.23: season modal replaced by EpisodesCard in Media phase
  const eps = read('apps/admin/features/content/add-content/EpisodesCard.jsx');
  assert.ok(eps.includes("e.status === 'ready'"), 'episode ready state shown');
});

test('Skeleton variants match layout; modal focus does not scroll page', () => {
  const loading = read('apps/admin/components/ui/Loading.jsx');
  assert.ok(loading.includes("variant === 'stats'"), 'stats skeleton');
  const modal = read('apps/admin/components/ui/Modal.jsx');
  assert.ok(modal.includes('preventScroll: true'), 'focus without scroll jump');
  const globals = read('apps/admin/app/globals.css');
  assert.ok(globals.includes('v1.0.22 admin audit fixes'), 'globals v122 section');
  assert.ok(!globals.includes('.sx-premium-grid'), 'premium spacing gone (v1.0.26)');
});

test('admin package version is a release semver', () => {
  const pkg = JSON.parse(read('apps/admin/package.json'));
  assert.match(pkg.version, /^1\.0\.\d+$/);
});
