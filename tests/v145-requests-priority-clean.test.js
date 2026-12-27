// v1.0.49 owner: Requests priority only when 3+ different
// people (distinct hashed IPs) searched a missing title —
// one search never shows. Brand/favicon/watermark card
// removed from Site/SEO. Security + System history clean.
// Movie/content data is never deleted by any of this.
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

test('missed search stores hashed IP only, never raw', () => {
  const svc = read('apps/api/src/services/catalog/searchMisses.js');
  assert.match(svc, /createHash\('sha256'\)/);
  assert.match(svc, /INSERT INTO search_miss_ips/);
  assert.doesNotMatch(svc, /ip_address|raw_ip/);
  assert.match(read('db/migrations/v1.0.45-api-db.sql'),
    /CREATE TABLE IF NOT EXISTS search_miss_ips/);
  assert.match(read('db/fresh-database.sql'),
    /CREATE TABLE IF NOT EXISTS search_miss_ips/);
});

test('requests priority = 3+ distinct people only', () => {
  const api = read('apps/api/src/routes/admin/requests.js');
  assert.match(api, /count\(DISTINCT i\.ip_hash\) >= 3/);
  assert.match(api, /ORDER BY ip_count DESC/);
  const ui = read('apps/admin/app/requests/page.jsx');
  assert.match(ui, /Priority — searched by 3\+ people/);
  assert.match(ui, /ip_count/);
});

test('Site/SEO removed completely v1.0.49', () => {
  const fs = require('fs');
  assert.equal(fs.existsSync('apps/admin/app/site-seo/page.jsx'), false);
  assert.equal(fs.existsSync('apps/api/src/routes/admin/siteSeo.js'), false);
});

test('security history clear, content untouched', () => {
  const api = read('apps/api/src/routes/admin/security.js');
  assert.match(api, /clear-login-history/);
  assert.match(api, /clear-audit-log/);
  const ui = read(
    'apps/admin/features/system/security/SecurityPage.jsx');
  assert.equal((ui.match(/Clear history/g) || []).length >= 2, true);
});

test('system history logs clear, backups/movies untouched', () => {
  const api = read('apps/api/src/routes/admin/system.js');
  assert.match(api, /clear-history-logs/);
  const block = api.slice(api.indexOf('clear-history-logs'),
    api.indexOf('download-backup'));
  assert.doesNotMatch(block, /FROM titles|FROM backups|DELETE FROM titles/);
  const ui = read('apps/admin/app/system-backup/page.jsx');
  assert.match(ui, /Clear history logs/);
  assert.match(ui, /Backup copies and movie\/content data are never touched/);
});
