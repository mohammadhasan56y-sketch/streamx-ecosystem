// v1.0.49 owner: API বাড়তি remove, DB বাড়তি SQL,
// notification relation (42P01) error fix. No ZIP.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const apiSrc = () => {
  let out = '';
  const walk = d => fs.readdirSync(path.join(ROOT, d),
    { withFileTypes: true }).forEach(e => {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) out += read(p);
    });
  walk('apps/api/src');
  return out;
};

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
      'apps/admin/package.json', 'apps/api/package.json',
      'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('dead duplicate/unused API routes removed', () => {
  const src = apiSrc();
  for (const dead of ['/v1/admin/opensubtitles/search',
      '/v1/admin/opensubtitles/add', '/v1/admin/auto-post/settings',
      '/v1/admin/alerts', '/v1/admin/search',
      '/v1/admin/bunny/webhook-info', '/v1/public/site-config',
      '/v1/admin/broken-check', '/v1/admin/security/settings',
      '/v1/admin/system/backup-settings', '/v1/admin/site-seo/site'])
    assert.ok(!src.includes(`'${dead}'`), dead);
  assert.ok(!/router\.get\('\/v1\/public\/rows',/.test(src));
  assert.ok(!fs.existsSync(path.join(ROOT,
    'apps/api/src/routes/admin/settingsSection.js')));
});

test('used routes stay', () => {
  const src = apiSrc();
  for (const live of ['/v1/admin/subtitles/search',
      '/v1/admin/subtitles/add', '/v1/admin/auto-post',
      '/v1/admin/dashboard', '/v1/public/rows/:slug',
      '/v1/public/home', '/v1/webhooks/bunny',
      '/v1/admin/worker/jobs/claim'])
    assert.ok(src.includes(`'${live}'`), live);
});

test('legacy SQL guarded: no 42P01 after v1.0.26 drop', () => {
  for (const f of ['v1.0.19', 'v1.0.20', 'v1.0.21', 'v1.0.22']) {
    const sql = read(`db/migrations/${f}-api-db.sql`);
    assert.doesNotMatch(sql,
      /^(ALTER TABLE|CREATE INDEX|CREATE UNIQUE INDEX|DELETE FROM|INSERT INTO|UPDATE) (notifications|comments|profiles|user_sessions|coin_transactions|watch_history|announcements|users)\b/m, f);
    assert.match(sql, /to_regclass\('public\./, f);
  }
});

test('v1.0.49 SQL drops extra tables only, no title data', () => {
  const sql = read('db/migrations/v1.0.46-api-db.sql');
  assert.match(sql, /DROP TABLE IF EXISTS notifications CASCADE/);
  assert.match(sql, /DROP TABLE IF EXISTS users CASCADE/);
  assert.doesNotMatch(sql, /DROP TABLE IF EXISTS (titles|episodes|sources|admins)\b/);
  assert.doesNotMatch(sql, /DELETE FROM (titles|episodes|sources)\b/);
});
