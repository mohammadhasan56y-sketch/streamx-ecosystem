// Upload-flow fix: licence tick NOT mandatory (owner v1.0.23 —
// no checkbox; Start Upload / file pick is the confirmation,
// own_or_licensed rides true from admin but the API never
// gates on it), remote link Start upload ->
// Fetching/Processing in Library for BOTH destinations (any
// MKV/cloud link, Drive/Dropbox share links normalized), direct
// file select -> Processing -> real transport (Bunny TUS signed
// auth / R2 presigned PUT) -> server-verified Ready/Failed+reason.
// Bunny/R2 stubbed, no real keys.
// Run: node apps/api/tests/v123-upload-flow.test.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
const bunnyCalls = [];
let bunnyVideoStatus = 2, bunnySeq = 0, r2HeadOk = true;
const jsonRes = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: (n) => headers[String(n).toLowerCase()] || null },
});
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('video.bunnycdn.com')) {
    bunnyCalls.push({ url: u, method: opts.method || 'GET',
      accessKey: opts.headers?.AccessKey,
      body: opts.body ? JSON.parse(opts.body) : null });
    if (u.endsWith('/library/12345') && (opts.method || 'GET') === 'GET')
      return jsonRes(200, { Id: 12345, Name: 'StreamX' });
    if (u.endsWith('/library/12345/videos') && opts.method === 'POST')
      return jsonRes(200, { guid: `vid-${++bunnySeq}`, status: 0 });
    if (u.includes('/fetch')) return jsonRes(200, { success: true });
    if (/\/videos\/vid-\d+$/.test(u) && (opts.method || 'GET') === 'GET')
      return jsonRes(200, { guid: u.split('/').pop(),
        status: bunnyVideoStatus, encodeProgress: 40 });
    return jsonRes(404, { Message: 'not found' });
  }
  if (u.includes('r2.cloudflarestorage.com')) {
    // R2 credential check (HEAD bucket / list) + object HEAD verify.
    if ((opts.method || 'GET') === 'HEAD' && /\/videos\//.test(u))
      return r2HeadOk
        ? jsonRes(200, {}, { 'content-length': '123456' })
        : jsonRes(404, {});
    return jsonRes(200, {});
  }
  return jsonRes(404, {});
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  // ---- PGlite + pg mock FIRST (service requires load db.js)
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
    async connect() {
      return { query: (t, p) => this.query(t, p), release() {} };
    }
  }
  const pgPath = require.resolve('pg', { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };
  // ---- unit: cloud-link normalization + transports
  const { normalizeRemoteUrl } =
    require(path.join(ROOT, 'apps/api/src/services/media/bunnyUploads'));
  ck('Drive share link -> direct download',
    normalizeRemoteUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing')
      === 'https://drive.google.com/uc?export=download&id=ABC123');
  ck('Dropbox share link -> direct download host',
    normalizeRemoteUrl('https://www.dropbox.com/scl/fi/x/movie.mkv?rlkey=k&dl=0')
      .startsWith('https://dl.dropboxusercontent.com/scl/fi/x/movie.mkv'));
  ck('plain MKV link untouched',
    normalizeRemoteUrl('https://files.example/movie.mkv')
      === 'https://files.example/movie.mkv');
  const { presignR2PutUrl, r2PublicUrl } =
    require(path.join(ROOT, 'apps/api/src/services/media/r2Backup'));
  const r2Fields = { accountId: 'acct1', accessKey: 'ak', secret: 'sk',
    bucket: 'streamx', publicUrl: 'https://media.example' };
  const put = presignR2PutUrl(r2Fields, 'videos/t/movie.mkv');
  ck('R2 presigned PUT URL signed, key in path',
    put.startsWith('https://acct1.r2.cloudflarestorage.com/streamx/videos/t/movie.mkv?')
    && put.includes('X-Amz-Signature=') && !put.includes('sk'), put);
  ck('R2 public URL only from saved Public CDN URL',
    r2PublicUrl(r2Fields, 'videos/t/movie.mkv')
      === 'https://media.example/videos/t/movie.mkv'
    && r2PublicUrl({ ...r2Fields, publicUrl: '' }, 'k') === null);
  const { tusAuth } =
    require(path.join(ROOT, 'apps/api/src/services/media/bunnyStream'));
  const tus = tusAuth({ libraryId: '12345', apiKey: 'good-bunny-key' }, 'vid-9');
  const expectSig = crypto.createHash('sha256').update(
    `12345good-bunny-key${tus.headers.AuthorizationExpire}vid-9`).digest('hex');
  ck('Bunny TUS auth signature = sha256(library+key+expire+video), key hidden',
    tus.endpoint === 'https://video.bunnycdn.com/tusupload'
    && tus.headers.AuthorizationSignature === expectSig
    && !JSON.stringify(tus).includes('good-bunny-key'));

  // ---- admin static contract: checkbox + rights sent + Start upload
  const card = fs.readFileSync(path.join(ROOT,
    'apps/admin/features/content/add-content/WatchSourceCard.jsx'), 'utf8');
  const page = fs.readFileSync(path.join(ROOT,
    'apps/admin/app/add-content/page.jsx'), 'utf8');
  const signal = fs.readFileSync(path.join(ROOT,
    'apps/admin/features/content/upload-signal.js'), 'utf8');
  ck('admin: no licence checkbox (tick not mandatory)',
    !card.includes('id="licence-confirm"')
    && card.includes('no licence tick'));
  ck('admin: own_or_licensed rides true on upload payloads',
    page.includes('rightsConfirmed: true')
    && (signal.match(/own_or_licensed: rightsConfirmed === true/g) || []).length >= 3);
  ck('admin: Start Upload for remote (both dest) + direct file kept',
    card.includes('Start Upload') && page.includes('directFile')
    && signal.includes('uploadDirectFile') && signal.includes('tusUpload'));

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
  const submit = (extra) => call('POST', '/v1/admin/titles', {
    type: 'Movie', releaseDate: '2020-01-01', story: 'S.',
    poster: 'https://img.example/p.jpg',
    languages: ['English'], genres: ['Drama'], country: 'US',
    age: '13+', publish: true, ...extra }, cookie);

  // direct before any storage connected -> Failed + reason, not Draft-no-source
  r = await submit({ title: 'Direct No Storage', tmdbId: 3001,
    sourceType: 'direct', own_or_licensed: true,
    source: { link: 'movie.mkv', dest: 'bunny', fileName: 'movie.mkv',
      fileSize: 999, rightsConfirmed: true } });
  const noStorage = r.data?.item;
  ck('direct submit (file name only) -> Processing signal, not Draft-no-source',
    noStorage?.processing_status === 'processing'
    && !!r.data?.upload?.upload_id, JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', `/v1/admin/titles/${noStorage.id}/uploads/direct`,
    { destination: 'bunny', file_name: 'movie.mkv', file_size: 999,
      upload_id: r.data?.upload?.upload_id, own_or_licensed: true }, cookie);
  ck('direct Bunny not connected -> Failed + clear reason',
    r.status === 409 && /Bunny Stream is not connected/.test(r.data.error)
    && r.data.processing.processing_status === 'failed',
    JSON.stringify(r.data).slice(0, 300));

  // connect Bunny + R2
  r = await call('POST', '/v1/admin/api-keys', { provider: 'bunny',
    libraryId: '12345', apiKey: 'good-bunny-key',
    cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  ck('bunny instance ready', r.data?.item?.status === 'ready',
    JSON.stringify(r.data?.item));
  r = await call('POST', '/v1/admin/api-keys', { provider: 'r2',
    accountId: 'acct1', accessKey: 'ak', secret: 'sk',
    bucket: 'streamx', publicUrl: 'https://media.example' }, cookie);
  ck('r2 instance saved', !!r.data?.item, JSON.stringify(r.data).slice(0, 200));

  // remote WITHOUT licence tick -> still sent (tick not mandatory)
  bunnyCalls.length = 0;
  r = await submit({ title: 'Remote No Licence', tmdbId: 3002,
    sourceType: 'remote',
    source: { link: 'https://files.example/a.mkv', dest: 'bunny' } });
  ck('remote no licence tick -> Processing anyway (not gated)',
    r.data?.item?.processing_status === 'processing'
    && !/licence checkbox/.test(r.data?.warning || '')
    && bunnyCalls.some((c) => c.url.includes('/fetch')),
    JSON.stringify(r.data).slice(0, 350));

  // remote WITH licence, Drive MKV share link -> Fetching/Processing now
  bunnyCalls.length = 0; bunnyVideoStatus = 2;
  r = await submit({ title: 'Remote Drive MKV', tmdbId: 3003,
    sourceType: 'remote', own_or_licensed: true,
    source: { link: 'https://drive.google.com/file/d/FILEID9/view?usp=sharing',
      dest: 'bunny', rightsConfirmed: true } });
  const driveMovie = r.data?.item;
  ck('remote Drive MKV + licence -> Processing immediately',
    driveMovie?.processing_status === 'processing'
    && /Fetching/.test(driveMovie?.processing_note || ''),
    JSON.stringify(r.data).slice(0, 350));
  ck('Bunny fetch got the direct-download URL, not the share page',
    bunnyCalls.some((c) => c.url.includes('/fetch')
      && c.body.url === 'https://drive.google.com/uc?export=download&id=FILEID9'),
    JSON.stringify(bunnyCalls));
  r = await call('GET', '/v1/admin/titles?tab=processing', null, cookie);
  ck('Library Processing tab shows Fetching title',
    (r.data.items || []).some((t) => t.id === driveMovie.id
      && t.status === 'processing'
      && /Fetching/.test(t.processing_note || '')),
    JSON.stringify((r.data.items || []).map((t) => [t.title, t.status])));

  // titles action spelling the admin actually sends (remoteUrl)
  r = await call('POST', '/v1/admin/titles', { action: 'bunny-remote-upload',
    id: driveMovie.id, remoteUrl: 'https://files.example/b.mkv',
    own_or_licensed: true }, cookie);
  ck('bunny-remote-upload action accepts remoteUrl + rights -> 202',
    r.status === 202 && r.data.item.processing_status === 'processing',
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles', { action: 'bunny-remote-upload',
    id: driveMovie.id, remoteUrl: 'https://files.example/b.mkv' }, cookie);
  // title now carries own_or_licensed=true from the ticked submit
  ck('confirmed title keeps licence (no re-tick needed)',
    r.status === 202, JSON.stringify(r.data).slice(0, 200));

  // remote R2 + licence -> Fetching queued Processing
  r = await submit({ title: 'Remote R2 MKV', tmdbId: 3004,
    sourceType: 'remote', own_or_licensed: true,
    source: { link: 'https://files.example/c.mkv', dest: 'r2',
      rightsConfirmed: true } });
  // v1.0.30: queued for the Oracle worker claim — never a
  // fake "Fetching" before a worker actually takes the job.
  ck('remote R2 + licence -> Processing + queued note',
    r.data?.item?.processing_status === 'processing'
    && /Queued|worker/i.test(r.data?.item?.processing_note || ''),
    JSON.stringify(r.data).slice(0, 350));

  // direct R2: submit Processing -> presigned PUT -> complete Ready
  r = await submit({ title: 'Direct R2 Movie', tmdbId: 3005,
    sourceType: 'direct', own_or_licensed: true,
    source: { link: 'movie.mkv', dest: 'r2', fileName: 'movie.mkv',
      fileSize: 123456, rightsConfirmed: true } });
  const directR2 = r.data?.item, directR2Upload = r.data?.upload?.upload_id;
  ck('direct R2 submit -> Processing + upload id',
    directR2?.processing_status === 'processing' && !!directR2Upload,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', `/v1/admin/titles/${directR2.id}/uploads/direct`,
    { destination: 'r2', file_name: 'movie.mkv', file_size: 123456,
      upload_id: directR2Upload, own_or_licensed: true }, cookie);
  ck('direct R2 transport = presigned PUT (same upload row)',
    r.status === 202 && r.data.item.transport === 'r2-put'
    && r.data.item.upload_id === directR2Upload
    && r.data.item.put_url.includes('X-Amz-Signature=')
    && r.data.item.public_url.startsWith('https://media.example/videos/'),
    JSON.stringify(r.data).slice(0, 350));
  r2HeadOk = false;
  r = await call('POST', `/v1/admin/uploads/${directR2Upload}/complete`, {}, cookie);
  ck('complete before bytes land -> Failed + reason (no fake Ready)',
    r.status === 502 && /did not arrive in Cloudflare R2/.test(r.data.error)
    && r.data.processing.processing_status === 'failed');
  r2HeadOk = true;
  r = await call('POST', `/v1/admin/uploads/${directR2Upload}/complete`, {}, cookie);
  ck('complete after bytes land -> Ready + public source',
    r.status === 200 && r.data.item.processing_status === 'ready'
    && r.data.item.source_url.startsWith('https://media.example/videos/'),
    JSON.stringify(r.data).slice(0, 300));

  // direct Bunny: submit -> TUS auth -> complete follows Bunny status
  bunnyVideoStatus = 2;
  r = await submit({ title: 'Direct Bunny Movie', tmdbId: 3006,
    sourceType: 'direct', own_or_licensed: true,
    source: { link: 'movie.mkv', dest: 'bunny', fileName: 'movie.mkv',
      fileSize: 555, rightsConfirmed: true } });
  const directBunny = r.data?.item, directBunnyUpload = r.data?.upload?.upload_id;
  r = await call('POST', `/v1/admin/titles/${directBunny.id}/uploads/direct`,
    { destination: 'bunny', file_name: 'movie.mkv', file_size: 555,
      upload_id: directBunnyUpload, own_or_licensed: true }, cookie);
  ck('direct Bunny transport = TUS with signed headers',
    r.status === 202 && r.data.item.transport === 'bunny-tus'
    && r.data.item.tus.headers.VideoId === r.data.item.bunny_video_id
    && !!r.data.item.tus.headers.AuthorizationSignature,
    JSON.stringify(r.data).slice(0, 350));
  r = await call('POST', `/v1/admin/uploads/${directBunnyUpload}/complete`, {}, cookie);
  ck('Bunny complete while transcoding -> still Processing',
    r.data?.item?.processing_status === 'processing',
    JSON.stringify(r.data).slice(0, 250));
  bunnyVideoStatus = 4;
  r = await call('POST', `/v1/admin/uploads/${directBunnyUpload}/complete`, {}, cookie);
  ck('Bunny complete after Finished -> Ready',
    r.data?.item?.processing_status === 'ready'
    && r.data.processing.processing_status === 'ready',
    JSON.stringify(r.data).slice(0, 250));

  // direct without licence tick -> Processing anyway
  r = await submit({ title: 'Direct No Licence', tmdbId: 3007,
    sourceType: 'direct',
    source: { link: 'movie.mkv', dest: 'r2', fileName: 'movie.mkv' } });
  ck('direct no licence tick -> Processing anyway (not gated)',
    r.data?.item?.processing_status === 'processing'
    && !/licence checkbox/.test(r.data?.warning || ''),
    JSON.stringify(r.data).slice(0, 350));

  console.log(`\n${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
