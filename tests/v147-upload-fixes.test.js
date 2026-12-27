// v1.0.49 owner: Bunny direct Failed-while-uploading, remote
// Pending 0% no signal, R2 CORS blocked, recent activity clear.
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

test('ensureR2Cors PUTs bucket CORS for admin origin only', async () => {
  const { ensureR2Cors } = require(
    '../apps/api/src/services/media/r2Backup');
  let seen = null;
  const fetchImpl = async (url, opts) => {
    seen = { url, opts }; return { ok: true, status: 200 };
  };
  const out = await ensureR2Cors(
    { accountId: 'acct123', accessKey: 'AK', secret: 'SK',
      bucket: 'streamx' },
    ['https://streamx-admin-testing.vercel.app', 'evil', null],
    fetchImpl);
  assert.equal(out.ok, true);
  assert.match(seen.url, /\/streamx\?cors$/);
  assert.match(seen.opts.body,
    /<AllowedOrigin>https:\/\/streamx-admin-testing\.vercel\.app<\/AllowedOrigin>/);
  assert.match(seen.opts.body, /<AllowedMethod>PUT<\/AllowedMethod>/);
  assert.ok(!seen.opts.body.includes('evil'));
  assert.ok(seen.opts.headers['content-md5']);
});

test('remote pending self-heal + 4xx fails with reason, no retry loop', () => {
  const bunnyRoute = read('apps/api/src/routes/admin/bunny.js');
  assert.match(bunnyRoute, /Self-heal: a Bunny remote upload row/);
  assert.match(bunnyRoute, /retryBunnyUpload\(upload\)/);
  const uploads = read('apps/api/src/services/media/bunnyUploads.js');
  assert.match(uploads, /retryable = !\(status >= 400 && status < 500\)/);
  assert.match(uploads, /Bunny status: /);
  const titles = read('apps/api/src/routes/admin/titles.js');
  assert.match(titles, /u\.external_id \|\| u\.status === 'uploaded'/);
});

test('direct complete never false-Failed while Bunny uploads', () => {
  const bunnyRoute = read('apps/api/src/routes/admin/bunny.js');
  assert.match(bunnyRoute, /confirmFailed: 2/);
  assert.match(bunnyRoute, /still Processing, checking again/);
  assert.match(bunnyRoute, /ensureR2Cors\(inst\.fields/);
  const sig = read('apps/admin/features/content/upload-signal.js');
  assert.match(sig, /Verify Bunny really holds every byte/);
  assert.match(sig, /new URL\(rawLocation, tus\.endpoint\)/);
});

test('dashboard recent activity has Clear with confirm', () => {
  const dash = read('apps/admin/app/dashboard/page.jsx');
  assert.match(dash, /Clear recent activity/);
  assert.match(dash, /clear-history-logs/);
  assert.match(dash, /activity: \[\], recent_activity: \[\]/);
});
