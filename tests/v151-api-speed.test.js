// v1.0.53 owner: API faster A-to-Z. Query-count cuts on hot
// paths, behaviour unchanged (caches invalidate on write).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('ip ban: cached set, invalidated on ban/unban', () => {
  const mw = read('apps/api/src/middleware/ipBan.js');
  assert.match(mw, /banCache/);
  assert.match(mw, /15000/);
  assert.doesNotMatch(mw, /SELECT 1 FROM ip_bans WHERE ip=\$1/);
  const sec = read('apps/api/src/routes/admin/security.js');
  assert.ok((sec.match(/invalidateIpBanCache\(\)/g) || []).length >= 3);
});

test('settings + admin session cached, write-invalidated', () => {
  const st = read('apps/api/src/repositories/settings.js');
  assert.match(st, /settingCache/);
  assert.ok((st.match(/invalidateSetting\(key\)/g) || []).length >= 2);
  const sess = read('apps/api/src/services/auth/adminSession.js');
  assert.match(sess, /sessionCache/);
  assert.match(sess, /invalidateAdminSession/);
  // only positive hits cache: miss returns before set
  assert.match(sess, /if \(!rows\[0\]\) return null;/);
});

test('hero: one tier query, precedence picked>flagged>auto', () => {
  const hero = read('apps/api/src/services/catalog/hero.js');
  assert.match(hero, /WITH tiers AS/);
  assert.match(hero, /min\(tier\)/);
  assert.equal((hero.match(/await q\(/g) || []).length, 1);
});

test('row placements prefetched grouped, type filter kept', () => {
  const rows = read('apps/api/src/services/catalog/computedRows.js');
  assert.match(rows, /prefetchPlacements/);
  assert.match(rows, /tr\.row_id = ANY\(\$1::uuid\[\]\)/);
  assert.match(rows, /placedPrefetch/);
  // Animation isolation filter still applied in prefetch
  const pre = rows.slice(rows.indexOf('async function prefetchPlacements'));
  assert.match(pre, /typeConditionSql\(types\)/);
  assert.match(pre, /\$\{typeCond\}/);
});

test('catalog: window total + OTT pairs aggregated in SQL', () => {
  const cat = read('apps/api/src/routes/public/catalog.js');
  assert.match(cat, /count\(\*\) OVER\(\)::int AS catalog_total/);
  assert.match(cat, /SELECT DISTINCT t\.id AS title_id/);
  assert.doesNotMatch(cat, /SELECT t\.ott_platforms FROM titles/);
});

test('pool keepalive + version 1.0.53', () => {
  assert.match(read('apps/api/src/repositories/db.js'), /keepAlive: true/);
  for (const p of ['package.json', 'apps/api/package.json',
    'apps/web/package.json', 'apps/admin/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});
