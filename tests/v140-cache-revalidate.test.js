// v1.0.40 owner: cache poisoning fix. (1) A deleted title must
// disappear quickly — a cached paint never skips the network;
// every catalog view background-revalidates (throttled per key)
// and the revalidate bypasses the API client's fresh-TTL hit.
// (2) One failed/empty API answer must never be cached as
// "no catalogue" and never overwrite a previous good paint;
// it retries once in the background instead.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const data = () => read('apps/web/features/catalog/catalog-data.js');
const client = () => read('apps/web/lib/api/client.js');

test('empty/fail view is never cached', () => {
  const d = data();
  assert.match(d, /export function viewHasContent\(value\)/);
  assert.match(d,
    /if \(value\?\.loaded && !viewHasContent\(value\)\) return false;/);
  // error views are not content either
  assert.match(d, /if \(!value \|\| value\.error\) return false;/);
});

test('persisted paint is never fresh; reload revalidates', () => {
  const d = data();
  const peek = d.slice(d.indexOf('export function peekView'),
    d.indexOf('export function claimRevalidate'));
  assert.match(peek, /return \{ value: persisted\.value, fresh: false \};/);
  // persisted copy is paint-only, not promoted to module cache
  assert.doesNotMatch(peek, /viewCache\.set\(key, persisted\)/);
  assert.match(d, /export function claimRevalidate\(key, minMs = 8000\)/);
});

test('no view skips fetch on a fresh cache anymore', () => {
  for (const p of [
    'apps/web/features/catalog/HomeView.jsx',
    'apps/web/features/catalog/use-catalog-section.js',
    'apps/web/features/catalog/OttView.jsx',
    'apps/web/features/catalog/RowView.jsx',
    'apps/web/features/title/TitleView.jsx',
  ]) {
    const src = read(p);
    assert.doesNotMatch(src, /cached\.fresh\) return/, p);
    assert.doesNotMatch(src, /if \(cached\.fresh\)/, p);
  }
  for (const p of [
    'apps/web/features/catalog/HomeView.jsx',
    'apps/web/features/catalog/use-catalog-section.js',
    'apps/web/features/catalog/OttView.jsx',
    'apps/web/features/catalog/RowView.jsx',
  ]) assert.match(read(p), /claimRevalidate\(/, p);
});

test('revalidate bypasses the API fresh-TTL hit', () => {
  const c = client();
  assert.match(c, /export async function apiGet\(path, opts = \{\}\)/);
  assert.match(c, /export async function apiGetStatus\(path, opts = \{\}\)/);
  assert.equal((c.match(/if \(!opts\.force\) \{/g) || []).length, 2);
  // failures still never cached
  assert.match(c, /if \(ok\) cacheSet\(path, data\);/);
  const d = data();
  assert.match(d, /\{ force: !!opts\.force \}/);
  for (const p of [
    'apps/web/features/catalog/HomeView.jsx',
    'apps/web/features/catalog/use-catalog-section.js',
    'apps/web/features/catalog/OttView.jsx',
    'apps/web/features/catalog/RowView.jsx',
    'apps/web/features/title/TitleView.jsx',
    'apps/web/features/search/SearchView.jsx',
  ]) assert.match(read(p), /force: true/, p);
});

test('fail keeps the good paint and retries once', () => {
  for (const p of [
    'apps/web/features/catalog/HomeView.jsx',
    'apps/web/features/catalog/use-catalog-section.js',
    'apps/web/features/catalog/OttView.jsx',
  ]) {
    const src = read(p);
    assert.match(src, /const hadContent = viewHasContent\(cached\?\.value\);/, p);
    assert.match(src, /attempt === 0/, p);
    assert.match(src, /setTimeout\(\(\) => \{ if \(live\) load\(1\); \}, 3000\)/, p);
    assert.match(src, /if \(!hadContent\)/, p);
  }
  // section fetch distinguishes all-sources-failed from truly empty
  assert.match(data(), /ok: !!\(primary \|\| all \|\| upcoming\)/);
  assert.match(read('apps/web/features/catalog/use-catalog-section.js'),
    /const \{ titles, ok \} =/);
});

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
    'apps/admin/package.json', 'apps/api/package.json',
    'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
