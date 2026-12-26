// v1.0.29 Add Content (owner): 4 phases, title = auto Draft,
// Next -> watch source, embed Ready directly / broken = Broken,
// direct auto-start, remote Pending->Fetching->Downloading %,
// processing Publish = auto Published on complete (no restart),
// series episode source fixed beside scrolling episode list.
// Covers the API truth behind those flows + static UI wiring.
// Run: node apps/api/tests/v129-add-content.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:5432/x';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
let bunnyVideoStatus = 3, bunnyCreates = 0, bunnySeq = 0;
const jsonRes = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: (n) => headers[String(n).toLowerCase()] || null },
});
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('embed.example/ok')) return jsonRes(200, {});
  if (u.includes('embed.example/broken')) return jsonRes(404, {});
  if (u.includes('embed.example/blocked')) return jsonRes(403, {});
  if (u.includes('video.bunnycdn.com')) {
    if (u.endsWith('/library/12345') && (opts.method || 'GET') === 'GET')
      return jsonRes(200, { Id: 12345, Name: 'StreamX' });
    if (u.endsWith('/library/12345/videos') && opts.method === 'POST') {
      bunnyCreates += 1;
      return jsonRes(200, { guid: `vid-${++bunnySeq}`, status: 0 });
    }
    if (u.includes('/fetch')) return jsonRes(200, { success: true });
    if (/\/videos\/vid-\d+$/.test(u) && (opts.method || 'GET') === 'GET')
      return jsonRes(200, { guid: u.split('/').pop(),
        status: bunnyVideoStatus, encodeProgress: 40 });
    return jsonRes(404, { Message: 'not found' });
  }
  return jsonRes(404, {});
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

  // ---- static UI wiring ------------------------------------
  const page = read('apps/admin/app/add-content/page.jsx');
  const css = read('apps/admin/app/add-content/add-content.css');
  const watch = read(
    'apps/admin/features/content/add-content/WatchSourceCard.jsx');
  const stepper = read(
    'apps/admin/features/content/add-content/PhaseStepper.jsx');
  ck('UI: 4 phases + phase in URL (refresh same phase)',
    stepper.includes("'Media & Watch Source'")
    && page.includes("searchParams.set('phase'")
    && page.includes('replaceState'));
  ck('UI: pagehide/visibility keepalive draft flush + draft_key',
    page.includes('pagehide') && page.includes('keepalive: true')
    && page.includes('draft_key: draftKeyRef.current'));
  ck('UI: Publish/Add embed asks server Ready/Broken check',
    page.includes('check_source: publish')
    && page.includes("action: 'recheck'")
    && watch.includes('Broken link'));
  ck('UI: direct file drop really drops (auto-start)',
    watch.includes('onDrop') && watch.includes('dataTransfer'));
  ck('UI: poll reads upload status stage/% (Bunny re-read)',
    page.includes('/admin/uploads/')
    && page.includes('signal?.uploadId'));
  ck('UI mobile/iOS: 16px inputs (no Safari zoom), wrap',
    css.includes('font-size:16px')
    && css.includes('overflow-wrap:anywhere'));

  // ---- DB + API ---------------------------------------------
  let PGlite;
  try { ({ PGlite } = await import('@electric-sql/pglite')); }
  catch {
    const { createRequire } = require('module');
    const req = createRequire(process.env.PGLITE_PATH
      || '/tmp/pglite-test/package.json');
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
  }
  const db = new PGlite();
  await db.exec(read('db/fresh-database.sql')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  class FakePool {
    on() {}
    async query(text, params) {
      const r = await db.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
    async connect() {
      return { query: (t, p) => this.query(t, p), release() {} };
    }
  }
  const pgPath = require.resolve('pg',
    { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json',
    origin: 'https://streamx-admin-testing.vercel.app',
    'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };
  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  const movie = (title, link, extra = {}) => call(
    'POST', '/v1/admin/titles', { title, type: 'Movie',
      releaseDate: '2020-01-01', publish: true, check_source: true,
      sourceType: 'embed', source: { link }, ...extra }, cookie);

  // Embed working -> Ready directly, published.
  r = await movie('Embed Ok', 'https://embed.example/ok/1');
  ck('embed working + Publish = Ready/published at once',
    r.data?.item?.status === 'published'
    && r.data?.source_check?.status === 'ready',
    JSON.stringify(r.data).slice(0, 300));

  // Embed broken -> Broken, NOT published, in Broken tab not All.
  r = await movie('Embed Broken', 'https://embed.example/broken/1');
  const brokenId = r.data?.item?.id;
  ck('embed broken + Publish = not live, source_check broken',
    r.data?.item?.status !== 'published'
    && r.data?.source_check?.status === 'broken',
    JSON.stringify(r.data).slice(0, 300));
  const srcRow = (await db.query(
    'SELECT status FROM sources WHERE title_id=$1', [brokenId])).rows[0];
  ck('broken source row status=broken', srcRow?.status === 'broken');
  r = await call('GET', '/v1/admin/titles?tab=broken&per_page=100',
    null, cookie);
  const brokenItems = r.data?.items || r.data?.titles || [];
  ck('broken title in Library Broken tab',
    brokenItems.some((t) => t.id === brokenId),
    JSON.stringify(brokenItems.map((t) => t.title)));
  r = await call('GET', '/v1/admin/titles?tab=all&per_page=100',
    null, cookie);
  const allItems = r.data?.items || r.data?.titles || [];
  ck('broken title NOT in All (Ready only)',
    !allItems.some((t) => t.id === brokenId));

  // Provider blocks the check (403) = cannot tell, never
  // false-Broken: publish still works (unchecked playable).
  r = await movie('Embed Blocked', 'https://embed.example/blocked/1');
  ck('embed check blocked (403) = unknown, still publishes',
    r.data?.item?.status === 'published'
    && r.data?.source_check?.status === 'unknown',
    JSON.stringify(r.data).slice(0, 300));

  // Episode sources: season auto, one broken one ready.
  r = await call('POST', '/v1/admin/titles', {
    title: 'Series Check', type: 'Series',
    releaseDate: '2020-01-01', publish: false,
    episodes: [{ season: 1, episode: 1 },
      { season: 1, episode: 2 }] }, cookie);
  const seriesId = r.data?.item?.id;
  r = await call('POST', '/v1/admin/titles', {
    action: 'save-episode-sources', id: seriesId,
    check_source: true, sourceType: 'embed',
    episodes: [
      { season: 1, episode: 1, link: 'https://embed.example/ok/e1' },
      { season: 1, episode: 2,
        link: 'https://embed.example/broken/e2' }] }, cookie);
  ck('episode check: 1 ready, 1 broken, broken flagged',
    r.data?.ready === 1 && r.data?.broken === 1
    && r.data.episodes.some((e) => e.episode === 2 && e.broken),
    JSON.stringify(r.data).slice(0, 400));

  // Series remote upload targets the episode, not title-level.
  r = await call('POST',
    `/v1/admin/titles/${seriesId}/uploads/start`,
    { destination: 'r2_oracle',
      remote_url: 'https://files.example/s1e1.mkv',
      season: 1, episode: 1 }, cookie);
  const epUpload = (await db.query(
    `SELECT episode_id FROM uploads WHERE title_id=$1
     ORDER BY created_at DESC LIMIT 1`, [seriesId])).rows[0];
  ck('series remote Start lands on S1E1 episode row',
    r.status === 202 && !!epUpload?.episode_id,
    JSON.stringify(r.data).slice(0, 250));

  // Processing Publish queues, never restarts the same upload.
  r = await call('POST', '/v1/admin/api-keys', { provider: 'bunny',
    libraryId: '12345', apiKey: 'good-bunny-key',
    cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  ck('bunny instance ready', r.data?.item?.status === 'ready');
  bunnyVideoStatus = 3; // transcoding
  r = await call('POST', '/v1/admin/titles', {
    title: 'Remote Queue', type: 'Movie',
    releaseDate: '2020-01-01', publish: false,
    sourceType: 'remote',
    source: { link: 'https://files.example/q.mkv', dest: 'bunny' } },
    cookie);
  const remoteId = r.data?.item?.id;
  const remoteUploadId = r.data?.bunny_upload?.upload_id;
  const createsAfterStart = bunnyCreates;
  ck('remote Start = Processing at once',
    r.data?.item?.processing_status === 'processing'
    && !!remoteUploadId, JSON.stringify(r.data).slice(0, 300));

  // Autosave during processing must not fake a playable source.
  r = await call('POST', '/v1/admin/titles', {
    action: 'draft-autosave', phase: 3, id: remoteId,
    title: 'Remote Queue', type: 'Movie', publish: false,
    sourceType: 'remote',
    source: { link: 'https://files.example/q.mkv', dest: 'bunny' } },
    cookie);
  const procSrc = (await db.query(
    `SELECT status FROM sources WHERE title_id=$1
     ORDER BY created_at DESC LIMIT 1`, [remoteId])).rows[0];
  ck('autosave during Processing keeps source processing',
    procSrc?.status === 'processing', JSON.stringify(procSrc));

  // Publish pressed during Processing: same payload again.
  r = await call('POST', '/v1/admin/titles', {
    id: remoteId, title: 'Remote Queue', type: 'Movie',
    releaseDate: '2020-01-01', publish: true,
    sourceType: 'remote',
    source: { link: 'https://files.example/q.mkv', dest: 'bunny' } },
    cookie);
  ck('Publish during Processing queues, upload NOT restarted',
    bunnyCreates === createsAfterStart
    && (r.data?.publish_on_ready === true
      || r.data?.item?.publish_on_ready === true),
    `creates ${createsAfterStart}->${bunnyCreates} `
    + JSON.stringify(r.data).slice(0, 300));

  bunnyVideoStatus = 4; // finished
  r = await call('GET', `/v1/admin/uploads/${remoteUploadId}/status`,
    null, cookie);
  ck('complete = auto Published (publish was queued)',
    r.data?.stage === 'ready' && r.data?.title_status === 'published',
    JSON.stringify(r.data).slice(0, 300));

  console.log(`\n${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
