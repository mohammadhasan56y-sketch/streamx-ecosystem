// v1.0.20 API performance regressions: zlib gzip middleware
// (no dependency), ETag/304 revalidation on the public catalog,
// cache headers (SWR only where no adult/session variance;
// ads-config private/no-store), admin titles list payload trim
// (no cast/screenshots blobs, story capped), v1.0.20 index
// migration idempotent on a fresh DB.
// Run: node apps/api/tests/v120-api.test.js
const fs = require('fs'), path = require('path');
const http = require('http'), zlib = require('zlib');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
delete process.env.ADMIN_EMAIL;

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  const migration = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // idempotent: twice must not throw
  ck('fresh DB + v1.0.26 migration twice', true);
  const idx = (await db.query(
    `SELECT indexname FROM pg_indexes WHERE indexname IN
     ('titles_status_lower_type_published_idx',
      'sources_episode_status_idx',
      'tracks_title_episode_idx','download_links_title_idx',
      'rows_page_enabled_sort_idx','hero_slides_page_sort_idx')`))
    .rows.map((r) => r.indexname);
  ck('performance indexes exist', idx.length === 6, idx.join(','));

  // Seed: 30 published movies with heavy cast/screenshots/story.
  const cast = JSON.stringify(Array.from({ length: 20 }, (_, i) => ({
    name: `Actor Number ${i} With A Long Name`,
    character: `Character ${i}`,
    photo_url: `https://image.tmdb.org/t/p/w185/actor${i}.jpg` })));
  const shots = JSON.stringify(Array.from({ length: 12 }, (_, i) =>
    `https://image.tmdb.org/t/p/w780/shot${i}.jpg`));
  for (let i = 0; i < 30; i++) {
    const { rows } = await db.query(
      `INSERT INTO titles (type,title,slug,story,release_date,
         country,languages,genres,poster_url,banner_url,
         cast_members,screenshots,status,adult,published_at)
       VALUES ('movie',$1,$2,$3,'2024-01-01','United States',
         '["English"]','["Action","Drama"]',
         'https://image.tmdb.org/t/p/w500/poster.jpg',
         'https://image.tmdb.org/t/p/w1280/banner.jpg',
         $4::jsonb,$5::jsonb,'published',false,now())
       RETURNING id`,
      [`Perf Movie ${i}`, `perf-movie-${i}`,
        'A long story sentence that repeats. '.repeat(60),
        cast, shots]);
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://example.com/embed','ready')`,
      [rows[0].id]);
  }
  // One adult title: must never appear in the guest home payload.
  await db.query(
    `INSERT INTO titles (type,title,slug,status,adult,published_at)
     VALUES ('movie','Adult Secret Title','adult-secret',
       'published',true,now())`);

  class FakePool {
    on() {}
    async query(text, params) {
      const r = await db.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
  }
  const pgPath = require.resolve('pg',
    { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const server = app.listen(0);
  const port = server.address().port;
  // Raw http: fetch would auto-send Accept-Encoding and silently
  // decompress, hiding the wire bytes this test measures.
  const raw = (url, headers = {}, method = 'GET', body = null) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: url,
        method, headers }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode,
          headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  const jsonOf = (r) => JSON.parse(
    (r.headers['content-encoding'] === 'gzip'
      ? zlib.gunzipSync(r.body) : r.body).toString());

  try {
    // ---- gzip + ETag on public home ----
    const plain = await raw('/v1/public/home');
    const gz = await raw('/v1/public/home',
      { 'accept-encoding': 'gzip' });
    ck('home plain 200, no content-encoding',
      plain.status === 200 && !plain.headers['content-encoding'],
      `${plain.status}`);
    ck('home gzip content-encoding + vary',
      gz.headers['content-encoding'] === 'gzip'
      && /accept-encoding/i.test(gz.headers.vary || ''),
      JSON.stringify(gz.headers));
    const ratio = gz.body.length / plain.body.length;
    ck(`home gzip shrinks payload (${plain.body.length} -> `
      + `${gz.body.length} bytes, ${Math.round(ratio * 100)}%)`,
      ratio < 0.35, `ratio=${ratio}`);
    ck('gzip body decodes to same JSON',
      JSON.stringify(jsonOf(gz)) === JSON.stringify(jsonOf(plain)));
    ck('adult title absent from anonymous home',
      !plain.body.toString().includes('Adult Secret Title'));
    ck('home cache = public must-revalidate (anonymous, adult-safe)',
      /public/.test(plain.headers['cache-control'] || '')
      && /must-revalidate/.test(plain.headers['cache-control'] || ''),
      plain.headers['cache-control']);
    const etag = gz.headers.etag;
    ck('home carries ETag', !!etag, JSON.stringify(gz.headers));
    const reval = await raw('/v1/public/home',
      { 'accept-encoding': 'gzip', 'if-none-match': etag });
    ck('If-None-Match -> 304 with empty body',
      reval.status === 304 && reval.body.length === 0,
      `${reval.status} ${reval.body.length}b`);
    const refused = await raw('/v1/public/home',
      { 'accept-encoding': 'gzip;q=0' });
    ck('gzip;q=0 honoured (plain body)',
      !refused.headers['content-encoding']
      && refused.body.length === plain.body.length);

    // ---- small + session-variant responses ----
    const health = await raw('/v1/health',
      { 'accept-encoding': 'gzip' });
    ck('health no-store, not gzipped (small)',
      /no-store/.test(health.headers['cache-control'] || '')
      && !health.headers['content-encoding']);
    const ads = await raw('/v1/public/ads-config');
    ck('ads-config removed = 404', ads.status === 404,
      String(ads.status));
    for (const url of ['/v1/public/legal/terms',
      '/v1/public/site-config',
      '/v1/public/sitemap.xml', '/v1/public/robots.txt']) {
      const r = await raw(url, { 'accept-encoding': 'gzip' });
      ck(`${url} public SWR cache`,
        /public/.test(r.headers['cache-control'] || '')
        && /stale-while-revalidate/.test(
          r.headers['cache-control'] || ''),
        r.headers['cache-control']);
    }
    const sm = await raw('/v1/public/sitemap.xml',
      { 'accept-encoding': 'gzip' });
    ck('sitemap.xml gzipped xml',
      sm.headers['content-encoding'] === 'gzip'
      && zlib.gunzipSync(sm.body).toString().includes('<urlset'));

    // ---- admin titles list trim ----
    const setup = await raw('/v1/auth/setup',
      { 'content-type': 'application/json' }, 'POST',
      JSON.stringify({ username: 'owner',
        password: 'owner-password-1' }));
    const cookie = (setup.headers['set-cookie'] || [''])[0]
      .split(';')[0];
    ck('admin setup for list check', setup.status === 201
      && cookie.startsWith('sx_admin='), `${setup.status}`);
    const list = await raw('/v1/admin/titles?tab=all&per_page=100',
      { cookie, 'accept-encoding': 'gzip' });
    const listJson = jsonOf(list);
    const item = (listJson.items || [])
      .find((t) => /^Perf Movie/.test(t.title || '')) || {};
    ck('admin list gzipped', list.headers['content-encoding']
      === 'gzip');
    ck('admin list items carry no cast/screenshots blobs',
      Array.isArray(item.cast_members)
      && item.cast_members.length === 0
      && Array.isArray(item.screenshots)
      && item.screenshots.length === 0
      && (item.cast || []).length === 0,
      JSON.stringify(item).slice(0, 200));
    ck('admin list story capped at 320 chars',
      typeof item.story === 'string' && item.story.length <= 320,
      `${(item.story || '').length}`);
    ck('admin list still has poster/status/plays fields',
      !!item.poster && !!item.status && item.plays !== undefined);
    ck('admin list stays private/no-store',
      /no-store/.test(list.headers['cache-control'] || ''));
    // Detail endpoint still serves the full cast/screenshots.
    const detail = await raw(
      `/v1/admin/titles/${item.id}`, { cookie });
    const detailJson = jsonOf(detail);
    const dItem = detailJson.item || detailJson;
    ck('admin detail still has full cast + screenshots',
      (dItem.cast_members || dItem.cast || []).length === 20
      && (dItem.screenshots || []).length === 12,
      JSON.stringify(Object.keys(dItem)));
  } finally {
    server.close();
  }
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
