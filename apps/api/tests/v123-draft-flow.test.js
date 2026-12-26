// v1.0.23 draft flow (owner rules):
//  1. Content Details auto-save = Draft (close/browser বন্ধ
//     হলেও থাকে); source ছাড়া save = Draft, future date =
//     Upcoming. Embed বসিয়ে publish না করে close = Draft.
//  2. Direct/remote শুরু হলেই Processing. Processing-এ publish
//     দিলে complete হলেই auto Published; publish না দিলে
//     complete হয়ে Draft থাকে.
//  3. Animation দুই type: animation-movie (single) vs
//     animation-series (episodes) — TMDB media type/genre
//     থেকে derivation + DB-তে সংরক্ষণ, migration idempotent.
//  4. Remote status pending->fetching->downloading %->
//     processing/encoding %->ready/failed+কারণ, poll API.
//     Licence tick বাধ্যতামূলক নয়.
//  5. Download multiple quality record, subtitle/trailer
//     auto-attach জায়গা (idempotent).
// Bunny stubbed, no real keys.
// Run: node apps/api/tests/v123-draft-flow.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
let bunnyVideoStatus = 2, bunnySeq = 0;
const jsonRes = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: (n) => headers[String(n).toLowerCase()] || null },
});
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('video.bunnycdn.com')) {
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
  if (u.includes('r2.cloudflarestorage.com'))
    return jsonRes(200, {}, { 'content-length': '123456' });
  return jsonRes(404, {});
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  // ---- PGlite + fresh DB + v1.0.23 migration TWICE (idempotent)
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
  // Legacy row: movie carrying the Animation genre.
  await db.query(
    `INSERT INTO titles (type,title,slug,genres,status)
     VALUES ('movie','Legacy Anim','legacy-anim','["Animation","Family"]','draft')`);
  const migration = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.23-api-db.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // second run must not error
  const legacy = (await db.query(
    "SELECT type,tmdb_media_type,is_animation FROM titles WHERE slug='legacy-anim'"))
    .rows[0];
  ck('migration idempotent + animation backfill',
    legacy.type === 'animation_movie'
    && legacy.tmdb_media_type === 'movie'
    && legacy.is_animation === true, JSON.stringify(legacy));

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

  // ---- unit: animation derivation matrix
  const { deriveTitleType } = require(path.join(ROOT,
    'apps/api/src/services/catalog/titleType'));
  ck('TMDB movie + genre 16 -> animation_movie',
    deriveTitleType({ media_type: 'movie', genre_ids: [16] })
      === 'animation_movie');
  ck('TMDB tv + Animation genre -> animation_series',
    deriveTitleType({ media_type: 'tv', genres: [{ name: 'Animation' }] })
      === 'animation_series');
  ck('animation-movie spelling kept',
    deriveTitleType({ type: 'animation-movie' }) === 'animation_movie');
  ck('Animation + episodes -> animation_series',
    deriveTitleType({ type: 'Animation',
      episodes: [{ season: 1, episode: 1 }] }) === 'animation_series');
  ck('plain series stays series',
    deriveTitleType({ type: 'series', genres: ['Drama'] }) === 'series');
  const { normalizeQuality } = require(path.join(ROOT,
    'apps/api/src/services/catalog/autoAttach'));
  ck('quality labels canonical',
    normalizeQuality('480') === '480p'
    && normalizeQuality('HD 720') === '720p'
    && normalizeQuality('4K') === '2160p');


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

  // ---- 1. Draft auto-save
  r = await call('POST', '/v1/admin/titles/autosave', {
    draft_key: 'draft-key-0001', title: 'Autosave One',
    type: 'Movie', releaseDate: '2020-01-01', story: 'Half typed…' },
    cookie);
  const auto1 = r.data?.item;
  ck('autosave details -> Draft immediately',
    r.status === 201 && auto1?.status === 'draft'
    && r.data.autosaved === true, JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles/autosave', {
    draft_key: 'draft-key-0001', title: 'Autosave One',
    story: 'More details typed', genres: ['Drama'] }, cookie);
  ck('autosave same draft_key updates, no duplicate',
    r.status === 200 && r.data.item.id === auto1.id
    && r.data.item.story === 'More details typed');
  r = await call('POST', '/v1/admin/titles/autosave', {
    draft_key: 'draft-key-0001', title: 'Autosave One',
    originalLanguage: 'bn', downloadMode: 'auto',
    downloadQualities: ['480p', '720p', '1080p'],
    manualRows: ['Bangla Movies'] }, cookie);
  ck('autosave persists originalLanguage/downloadMode/qualities',
    r.data?.item?.originalLanguage === 'Bangla'
    && r.data.item.downloadMode === 'auto'
    && JSON.stringify(r.data.item.downloadQualities)
      === JSON.stringify(['480p', '720p', '1080p']),
    JSON.stringify({o:r.data?.item?.originalLanguage,m:r.data?.item?.downloadMode,q:r.data?.item?.downloadQualities,raw:r.data?.item?.download_qualities,ol:r.data?.item?.original_language}));
  r = await call('GET', '/v1/admin/titles/autosave/draft-key-0001',
    null, cookie);
  ck('autosave resume by draft_key (browser reopen)',
    r.data?.item?.id === auto1.id && r.data.status === 'draft');
  r = await call('POST', '/v1/admin/titles', {
    action: 'draft-autosave', phase: 1, id: auto1.id,
    title: 'Autosave One', type: 'Movie', publish: false,
    status: 'draft',
    sourceType: 'embed',
    source: { link: 'https://embed.example/watch/1' } }, cookie);
  ck('draft-autosave action + embed saved, still Draft (close = Draft)',
    r.data?.item?.status === 'draft' && r.data.source_saved === true,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles/autosave', {
    draft_key: 'draft-key-future', title: 'Future Autosave',
    type: 'Movie', releaseDate: '2099-01-01' }, cookie);
  ck('autosave future date -> Upcoming',
    r.data?.item?.status === 'upcoming'
    && r.data.effective_status === 'upcoming',
    JSON.stringify(r.data).slice(0, 250));
  r = await call('POST', '/v1/admin/titles', {
    title: 'No Source Save', type: 'Movie',
    releaseDate: '2020-01-01', publish: false,
    sourceType: 'none' }, cookie);
  ck('save without source = Draft',
    r.data?.item?.status === 'draft');
  r = await call('POST', '/v1/admin/titles', {
    title: 'Future Save', type: 'Movie',
    releaseDate: '2099-06-01', publish: false,
    sourceType: 'none' }, cookie);
  ck('save future date = Upcoming',
    r.data?.item?.status === 'upcoming',
    JSON.stringify(r.data?.item?.status));

  // ---- 3. Animation types stored in DB
  r = await call('POST', '/v1/admin/titles', {
    title: 'Anim Film', type: 'movie', media_type: 'movie',
    genres: ['Animation', 'Family'], releaseDate: '2021-01-01',
    publish: false, sourceType: 'none' }, cookie);
  ck('movie + Animation genre -> animation_movie in DB',
    r.data?.item?.type === 'animation_movie'
    && r.data.item.animation_kind === 'animation-movie'
    && r.data.item.tmdb_media_type === 'movie'
    && r.data.item.is_animation === true,
    JSON.stringify(r.data?.item).slice(0, 300));
  r = await call('POST', '/v1/admin/titles', {
    title: 'Anim Show', type: 'series', media_type: 'tv',
    genre_ids: [16, 35], genres: ['Animation', 'Comedy'],
    releaseDate: '2021-01-01', publish: false, sourceType: 'none',
    episodes: [{ season: 1, episode: 1 }, { season: 1, episode: 2 }] },
    cookie);
  ck('tv + genre 16 -> animation_series in DB',
    r.data?.item?.type === 'animation_series'
    && r.data.item.animation_kind === 'animation-series'
    && r.data.item.tmdb_media_type === 'tv',
    JSON.stringify(r.data?.item).slice(0, 300));

  // connect Bunny (no licence tick anywhere below)
  r = await call('POST', '/v1/admin/api-keys', { provider: 'bunny',
    libraryId: '12345', apiKey: 'good-bunny-key',
    cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  ck('bunny instance ready', r.data?.item?.status === 'ready');

  // ---- 2+4. Remote, NO licence, NO publish -> Processing ->
  // Ready but Draft; poll stages along the way.
  bunnyVideoStatus = 3; // Transcoding, encodeProgress 40
  r = await call('POST', '/v1/admin/titles', {
    title: 'Remote No Publish', type: 'Movie',
    releaseDate: '2020-01-01', publish: false,
    sourceType: 'remote',
    source: { link: 'https://files.example/a.mkv', dest: 'bunny' } },
    cookie);
  const remoteDraft = r.data?.item;
  const remoteUploadId = r.data?.bunny_upload?.upload_id;
  ck('remote start (no licence tick) -> Processing at once',
    remoteDraft?.processing_status === 'processing'
    && !!remoteUploadId
    && !/licence checkbox/.test(r.data?.warning || ''),
    JSON.stringify(r.data).slice(0, 350));
  r = await call('GET', `/v1/admin/uploads/${remoteUploadId}/status`,
    null, cookie);
  ck('poll: stage encoding + % while Bunny transcodes',
    r.data?.stage === 'encoding' && r.data.progress === 40
    && r.data.encoding_progress_pct === 40,
    JSON.stringify(r.data).slice(0, 300));
  bunnyVideoStatus = 4; // Finished
  r = await call('GET', `/v1/admin/uploads/${remoteUploadId}/status`,
    null, cookie);
  ck('poll: ready, but title stays Draft (publish not pressed)',
    r.data?.stage === 'ready' && r.data.title_status === 'draft',
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles',
    { action: 'publish', id: remoteDraft.id }, cookie);
  ck('publish after Ready -> Published',
    r.data?.item?.status === 'published',
    JSON.stringify(r.data).slice(0, 250));

  // ---- 2. Remote WITH publish -> auto Published on complete
  bunnyVideoStatus = 4;
  r = await call('POST', '/v1/admin/titles', {
    title: 'Remote Publish', type: 'Movie',
    releaseDate: '2020-01-01', publish: true,
    sourceType: 'remote',
    source: { link: 'https://files.example/b.mkv', dest: 'bunny' } },
    cookie);
  const remotePubUpload = r.data?.bunny_upload?.upload_id;
  ck('remote + publish -> Processing with publish intent',
    r.data?.item?.processing_status === 'processing'
    && r.data.publish_on_ready === true,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/uploads/${remotePubUpload}/status`,
    null, cookie);
  ck('complete -> auto Published',
    r.data?.stage === 'ready' && r.data.title_status === 'published',
    JSON.stringify(r.data).slice(0, 300));

  // ---- 2+4+5. R2/Oracle remote: pending -> publish pressed
  // during Processing -> downloading % -> encoding % -> ready
  // auto-publish + downloads/subtitle/trailer auto-attach.
  r = await call('POST', '/v1/admin/titles', {
    title: 'Oracle Remote', type: 'Movie',
    releaseDate: '2020-01-01', publish: false, sourceType: 'none' },
    cookie);
  const oracleTitle = r.data.item;
  r = await call('POST',
    `/v1/admin/titles/${oracleTitle.id}/uploads/remote`,
    { url: 'https://files.example/c.mkv', destination: 'r2_oracle' },
    cookie);
  const oracleUpload = r.data?.item?.upload_id;
  ck('unified remote start -> Processing, stage pending/fetching',
    r.status === 202 && !!oracleUpload
    && ['pending', 'fetching'].includes(r.data.item.stage),
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles',
    { action: 'publish', id: oracleTitle.id }, cookie);
  ck('publish during Processing = intent only',
    r.data?.publish_on_ready === true
    && r.data.item.status === 'processing',
    JSON.stringify(r.data).slice(0, 250));
  r = await call('POST', `/v1/admin/uploads/${oracleUpload}/progress`,
    { stage: 'downloading', download_progress_pct: 55 }, cookie);
  ck('progress report downloading %',
    r.data?.item?.stage === 'downloading'
    && r.data.item.download_progress_pct === 55,
    JSON.stringify(r.data).slice(0, 250));
  r = await call('POST', `/v1/admin/uploads/${oracleUpload}/progress`,
    { stage: 'encoding', encoding_progress_pct: 70 }, cookie);
  r = await call('GET', `/v1/admin/uploads/${oracleUpload}/status`,
    null, cookie);
  ck('poll: encoding % stored',
    r.data?.stage === 'encoding' && r.data.encoding_progress_pct === 70
    && r.data.download_progress_pct === 100,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', `/v1/admin/uploads/${oracleUpload}/progress`, {
    stage: 'ready',
    source_url: 'https://media.example/videos/c.mp4',
    downloads: [
      { quality: '480', url: 'https://media.example/dl/c-480.mp4' },
      { quality: '720p', url: 'https://media.example/dl/c-720.mp4' },
      { quality: '1080p', url: 'https://media.example/dl/c-1080.mp4' }],
    subtitles: [{ language: 'Bangla',
      url: 'https://media.example/subs/c-bn.srt' }],
    trailer_url: 'https://www.youtube.com/watch?v=abc123' }, cookie);
  // v1.0.30: download backend OFF — subtitle/trailer still
  // auto-attach, download links are not saved.
  ck('ready + publish intent -> auto Published + auto-attach',
    r.data?.title_status === 'published'
    && r.data.auto_attach?.downloads?.length === 0
    && r.data.auto_attach?.download_disabled === true
    && r.data.auto_attach?.subtitles?.length === 1
    && r.data.auto_attach?.trailer_attached === true,
    JSON.stringify(r.data).slice(0, 400));
  r = await call('GET', `/v1/admin/titles/${oracleTitle.id}/downloads`,
    null, cookie);
  ck('download endpoint disabled (v1.0.30), no qualities',
    r.data?.disabled === true
    && JSON.stringify(r.data?.qualities) === JSON.stringify([]),
    JSON.stringify(r.data).slice(0, 250));
  r = await call('POST', `/v1/admin/titles/${oracleTitle.id}/auto-attach`,
    { subtitles: [{ language: 'Bangla',
        url: 'https://media.example/subs/c-bn.srt' }],
      downloads: [{ quality: '720p',
        url: 'https://media.example/dl/c-720-v2.mp4' },
        { quality: '4K', url: 'https://media.example/dl/c-2160.mp4' }] },
    cookie);
  ck('auto-attach idempotent: subtitle dedupe, downloads off',
    r.data?.subtitles_skipped === 1
    && r.data.downloads.length === 0
    && r.data.download_disabled === true,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/titles/${oracleTitle.id}/downloads`,
    null, cookie);
  ck('downloads stay disabled after auto-attach retry',
    r.data?.disabled === true && r.data.items.length === 0,
    JSON.stringify(r.data).slice(0, 300));

  // ---- failed stage + কারণ
  r = await call('POST', '/v1/admin/titles', {
    title: 'Will Fail', type: 'Movie', releaseDate: '2020-01-01',
    publish: true, sourceType: 'none' }, cookie);
  const failTitle = r.data.item;
  r = await call('POST', `/v1/admin/titles/${failTitle.id}/uploads/remote`,
    { url: 'https://files.example/d.mkv', destination: 'r2_oracle',
      publish: true }, cookie);
  const failUpload = r.data.item.upload_id;
  r = await call('POST', `/v1/admin/uploads/${failUpload}/progress`,
    { stage: 'failed', error: 'Remote link returned HTTP 404' }, cookie);
  r = await call('GET', `/v1/admin/uploads/${failUpload}/status`,
    null, cookie);
  ck('poll: failed + কারণ, title back to Draft',
    r.data?.stage === 'failed'
    && /404/.test(r.data.error || '')
    && r.data.title_status === 'draft',
    JSON.stringify(r.data).slice(0, 300));

  // ---- direct, no licence tick -> Processing (not blocked)
  r = await call('POST', '/v1/admin/titles', {
    title: 'Direct No Licence', type: 'Movie',
    releaseDate: '2020-01-01', publish: false,
    sourceType: 'direct',
    source: { link: 'movie.mkv', dest: 'r2', fileName: 'movie.mkv' } },
    cookie);
  ck('direct start (no licence tick) -> Processing',
    r.data?.item?.processing_status === 'processing'
    && !!r.data?.upload?.upload_id,
    JSON.stringify(r.data).slice(0, 300));

  console.log(`\n${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
