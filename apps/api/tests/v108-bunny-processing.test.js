// v1.0.8 Bunny remote upload + ONE processing model (stubbed Bunny,
// no real keys): create video -> fetch remote URL -> Processing
// signal (title Processing, public Coming Soon not playable) ->
// status poll with READ-ONLY key -> Finished = Ready (+ Published
// only when publish was pressed — owner v1.0.23);
// Error = Failed + reason; webhook HMAC signature + status re-read;
// generic R2/Oracle/direct/folder upload start/progress/ready/failed.
// Run: node apps/api/tests/v108-bunny-processing.test.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
const bunnyCalls = [];
let bunnyVideoStatus = 2; // Processing; test flips to 3/4/5
let bunnyEncode = 40;
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('video.bunnycdn.com')) {
    bunnyCalls.push({ url: u, method: opts.method || 'GET',
      accessKey: opts.headers?.AccessKey,
      body: opts.body ? JSON.parse(opts.body) : null });
    if (u.endsWith('/library/12345') && (opts.method || 'GET') === 'GET')
      return opts.headers?.AccessKey === 'good-bunny-key'
        ? jsonRes(200, { Id: 12345, Name: 'StreamX' })
        : jsonRes(401, { Message: 'Unauthorized' });
    if (u.endsWith('/library/12345/videos') && opts.method === 'POST')
      return jsonRes(200, { guid: 'vid-guid-1', title: 'x', status: 0 });
    if (u.includes('/videos/vid-guid-1/fetch'))
      return jsonRes(200, { success: true, message: 'OK', statusCode: 200 });
    if (u.includes('/videos/vid-guid-1') && (opts.method || 'GET') === 'GET')
      return jsonRes(200, { guid: 'vid-guid-1', status: bunnyVideoStatus,
        encodeProgress: bunnyEncode });
    if (u.endsWith('/library/99999/videos') && opts.method === 'POST')
      return jsonRes(401, { Message: 'Unauthorized' });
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
  let PGlite;
  try { ({ PGlite } = await import('@electric-sql/pglite')); }
  catch {
    const { createRequire } = require('module');
    const req = createRequire(process.env.PGLITE_PATH || '/tmp/pglite-test/package.json');
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
  }
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT, 'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  class FakePool {
    on() {}
    async query(text, params) {
      const r = await db.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
  }
  const pgPath = require.resolve('pg', { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };
  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json',
    origin: 'https://streamx-admin-testing.vercel.app',
    'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie, extraHeaders) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}), ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  // Bunny instance with ALL fields (library/api/read-only/cdn/webhook)
  r = await call('POST', '/v1/admin/api-keys', { provider: 'bunny',
    libraryId: '12345', apiKey: 'good-bunny-key',
    readOnlyApiKey: 'ro-key', cdnHostname: 'vz-test.b-cdn.net',
    webhookSecret: 'wh-secret' }, cookie);
  ck('bunny instance ready', r.data?.item?.status === 'ready',
    JSON.stringify(r.data?.item));

  const mkTitle = async (title, tmdbId) => (await call('POST',
    '/v1/admin/titles', { type: 'Movie', title, releaseDate: '2020-01-01',
      story: 'S.', poster: 'https://img.example/p.jpg', tmdbId,
      languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
      sourceType: 'none', publish: false }, cookie)).data?.item;
  const movie = await mkTitle('Bunny Movie', 2001);
  ck('title draft', !!movie?.id);

  // Licence tick NOT mandatory (owner v1.0.23): no gate.
  r = await call('POST', `/v1/admin/titles/${movie.id}/bunny/remote-upload`,
    { url: 'https://files.example/movie.mp4' }, cookie);
  ck('remote upload without licence tick starts (not gated)',
    r.status === 202
    && r.data.item.processing_status === 'processing'
    && /own or licensed/.test(r.data.rights_note || ''));

  // start: create + fetch, title Processing immediately
  bunnyCalls.length = 0;
  // Publish pressed: Finished auto-publishes (v1.0.23 intent).
  r = await call('POST', `/v1/admin/titles/${movie.id}/bunny/remote-upload`,
    { url: 'https://files.example/movie.mp4', own_or_licensed: true,
      publish: true }, cookie);
  const uploadId = r.data?.item?.upload_id;
  ck('remote upload 202 processing + bunny video id',
    r.status === 202 && r.data.item.processing_status === 'processing'
    && r.data.item.bunny_video_id === 'vid-guid-1'
    && r.data.processing.processing_status === 'processing',
    JSON.stringify(r.data).slice(0, 300));
  const create = bunnyCalls.find((c) => c.url.endsWith('/library/12345/videos'));
  const fetchCall = bunnyCalls.find((c) => c.url.includes('/fetch'));
  ck('Bunny create video called with library API key',
    create?.method === 'POST' && create.accessKey === 'good-bunny-key'
    && create.body.title === 'Bunny Movie', JSON.stringify(bunnyCalls));
  ck('Bunny fetch remote URL called with the link',
    fetchCall?.method === 'POST'
    && fetchCall.url.includes('/videos/vid-guid-1/fetch')
    && fetchCall.body.url === 'https://files.example/movie.mp4'
    && fetchCall.accessKey === 'good-bunny-key');
  r = await call('GET', '/v1/admin/titles?tab=draft_processing', null, cookie);
  const libRow = (r.data.items || []).find((t) => t.id === movie.id);
  ck('library Processing tab shows signal (status/progress/note)',
    libRow?.status === 'processing'
    && libRow.processing_status === 'processing'
    && /Bunny/.test(libRow.processing_note || ''),
    JSON.stringify(libRow).slice(0, 300));
  r = await call('GET', `/v1/public/title/${movie.sxId}`);
  ck('public: Processing = Coming Soon, not playable',
    r.status === 200 && r.data.coming_soon === true
    && r.data.playable === false
    && r.data.processing_status === 'processing',
    JSON.stringify(r.data).slice(0, 200));
  r = await call('POST', `/v1/public/play/${movie.sxId}`, {});
  ck('public play blocked while processing', r.status === 404);
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('catalog movie excludes processing title',
    !(r.data.titles || []).some((t) => t.title === 'Bunny Movie'));
  r = await call('GET', '/v1/public/home');
  ck('home coming_soon may show it, hero/rows do not',
    (r.data.coming_soon || []).some((t) => t.title === 'Bunny Movie'
      && t.playable === false)
    && !(r.data.hero || []).some((t) => t.title === 'Bunny Movie'));

  // status poll: read-only key, progress moves
  bunnyVideoStatus = 3; bunnyEncode = 65;
  bunnyCalls.length = 0;
  r = await call('GET', `/v1/admin/titles/${movie.id}/bunny/status`, null, cookie);
  ck('status poll transcoding 65% via READ-ONLY key',
    r.data?.item?.processing_status === 'processing'
    && r.data.item.progress === 65
    && bunnyCalls[0]?.accessKey === 'ro-key',
    JSON.stringify({ d: r.data, calls: bunnyCalls }).slice(0, 300));

  // webhook: bad signature 401, good signature applies re-read status
  const payload = { VideoLibraryId: 12345, VideoGuid: 'vid-guid-1', Status: 4 };
  r = await call('POST', '/v1/webhooks/bunny', payload, null,
    { 'x-bunny-signature': 'deadbeef' });
  ck('webhook bad signature = 401', r.status === 401);
  bunnyVideoStatus = 4; bunnyEncode = 100;
  const raw = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', 'wh-secret').update(raw).digest('hex');
  r = await call('POST', '/v1/webhooks/bunny', payload, null,
    { 'x-bunny-signature': sig });
  ck('webhook good signature -> Ready (status re-read from Bunny)',
    r.data?.ok === true && r.data.signature_verified === true
    && r.data.item.processing_status === 'ready'
    && r.data.processing.processing_status === 'ready',
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/public/title/${movie.sxId}`);
  ck('public Ready + playable after Bunny Finished',
    r.data?.playable === true && r.data.title.status === 'published');
  r = await call('POST', `/v1/public/play/${movie.sxId}`, {});
  ck('play returns Bunny HLS source',
    r.status === 200
    && (r.data.source?.url || '').includes('vz-test.b-cdn.net/vid-guid-1/playlist.m3u8'),
    JSON.stringify(r.data).slice(0, 250));
  r = await call('GET', `/v1/admin/titles/${movie.id}`, null, cookie);
  ck('admin detail processing ready + bunny_upload',
    r.data?.processing?.processing_status === 'ready'
    && r.data.bunny_upload?.bunny_video_id === 'vid-guid-1');

  // failure path (preview-2 Library): Bunny Error auto-retries
  // itself 3 times before Failed — first Error stays Processing
  // with the auto-retry note, never public Ready.
  const failMovie = await mkTitle('Bunny Fail Movie', 2002);
  bunnyVideoStatus = 2;
  r = await call('POST', `/v1/admin/titles/${failMovie.id}/bunny/remote-upload`,
    { url: 'https://files.example/bad.mp4', own_or_licensed: true }, cookie);
  const failUploadId = r.data?.item?.upload_id;
  ck('second upload starts processing', r.status === 202);
  bunnyVideoStatus = 5;
  r = await call('POST', `/v1/admin/bunny/uploads/${failUploadId}/refresh`,
    {}, cookie);
  ck('Bunny Error -> auto-retry, still Processing + reason kept',
    r.data?.item?.processing_status === 'processing'
    && /Bunny Stream: Error/.test(r.data.item.error || '')
    && r.data.processing.processing_status === 'processing'
    && /Auto-retry 1\/3/.test(r.data.processing.processing_note || ''),
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', '/v1/admin/titles?tab=processing', null, cookie);
  ck('library processing tab shows it (not Failed yet)',
    (r.data.items || []).some((t) => t.id === failMovie.id
      && t.status === 'processing'
      && /Auto-retry/.test(t.processing_note || '')));
  r = await call('GET', `/v1/public/title/${failMovie.sxId}`);
  ck('auto-retrying title not public Ready',
    r.status === 404
    || !(r.data?.item?.playable || r.data?.playable)
      && r.data?.item?.effective_status !== 'ready');
  // retry re-fetches same video, back to Processing
  bunnyVideoStatus = 2; bunnyCalls.length = 0;
  r = await call('POST', `/v1/admin/bunny/uploads/${failUploadId}/retry`,
    { own_or_licensed: true }, cookie);
  ck('retry -> Processing + fetch called again',
    r.status === 202 && r.data.item.processing_status === 'processing'
    && bunnyCalls.some((c) => c.url.includes('/fetch')));

  // Add Content submit with dest=bunny actually signals Bunny
  bunnyCalls.length = 0; bunnyVideoStatus = 2;
  r = await call('POST', '/v1/admin/titles', { type: 'Movie',
    title: 'Submit Bunny Movie', releaseDate: '2020-01-01', story: 'S.',
    poster: 'https://img.example/p.jpg', tmdbId: 2003,
    languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
    sourceType: 'remote', source: { link: 'https://files.example/s.mp4',
      dest: 'bunny' }, own_or_licensed: true, publish: true }, cookie);
  ck('submit dest=bunny starts Bunny upload + Processing (not Ready)',
    !!r.data?.bunny_upload?.bunny_video_id
    && r.data.item.processing_status === 'processing'
    && r.data.item.playable === false
    && bunnyCalls.some((c) => c.url.includes('/fetch')),
    JSON.stringify(r.data).slice(0, 350));

  // generic uploads: folder/R2 start -> progress -> ready publish;
  // and a failed one with reason
  const folderMovie = await mkTitle('Folder Movie', 2004);
  r = await call('POST', `/v1/admin/titles/${folderMovie.id}/uploads/start`,
    { destination: 'folder', own_or_licensed: true, publish: true,
      files: [{ name: 'movie.mp4', size: 123 }] }, cookie);
  const folderUpload = r.data?.item?.upload_id;
  ck('folder upload start -> Processing',
    r.status === 202 && r.data.item.processing_status === 'processing');
  r = await call('GET', `/v1/public/title/${folderMovie.sxId}`);
  ck('folder processing public Coming Soon not playable',
    r.data?.coming_soon === true && r.data.playable === false);
  r = await call('POST', `/v1/admin/uploads/${folderUpload}/progress`,
    { progress_pct: 55, note: 'Encoding…' }, cookie);
  ck('progress report moves signal',
    r.data?.item?.progress === 55
    && r.data.processing.processing_status === 'processing');
  r = await call('POST', `/v1/admin/uploads/${folderUpload}/progress`,
    { status: 'ready', source_url: 'https://media.example/folder/movie.m3u8' },
    cookie);
  ck('upload ready -> Ready + published',
    r.data?.item?.processing_status === 'ready'
    && r.data.processing.processing_progress === 100);
  r = await call('GET', `/v1/public/title/${folderMovie.sxId}`);
  ck('folder title public playable after ready', r.data?.playable === true);

  const r2Movie = await mkTitle('R2 Fail Movie', 2005);
  r = await call('POST', `/v1/admin/titles/${r2Movie.id}/uploads/start`,
    { destination: 'r2_oracle', own_or_licensed: true,
      file_name: 'movie.mkv' }, cookie);
  const r2Upload = r.data?.item?.upload_id;
  ck('r2/oracle upload start -> Processing + honest worker note',
    r.status === 202 && /Oracle/.test(r.data.item.note || ''));
  r = await call('POST', `/v1/admin/uploads/${r2Upload}/progress`,
    { status: 'failed', error: 'Oracle worker: ffmpeg exited (bad codec)' },
    cookie);
  ck('generic failed -> Failed + reason stored',
    r.data?.item?.processing_status === 'failed'
    && /ffmpeg/.test(r.data.item.error || ''));
  r = await call('GET', `/v1/admin/titles/${r2Movie.id}/processing`,
    null, cookie);
  ck('title processing endpoint shows failed + note + job',
    r.data?.processing_status === 'failed'
    && /ffmpeg/.test(r.data.processing_note || '') && !!r.data.job);
  r = await call('GET', '/v1/admin/processing', null, cookie);
  ck('processing queue rows carry status/progress/note',
    (r.data.items || []).every((j) => 'processing_status' in j
      && 'progress' in j && 'note' in j)
    && r.data.items.some((j) => j.step === 'failed'));

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
