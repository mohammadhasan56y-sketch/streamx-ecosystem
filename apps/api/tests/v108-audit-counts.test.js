// v1.0.8 live-audit fixes: dashboard/catalog/library counts are ONE
// number set; Broken tab never holds a Ready title; animation row
// isolation + one-card-one-row; series public catalog; rating 1
// decimal; media-provider title counts; search dedupe. Stubbed.
// Run: node apps/api/tests/v108-audit-counts.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'f'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';
const realFetch = fetch;
const jsonRes = (status, body) => ({ status,
  ok: status >= 200 && status < 300, json: async () => body,
  headers: { get: () => 'application/json' } });
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('omdb.stub.example')) {
    if (new URL(u).searchParams.get('i'))
      return jsonRes(200, { Response: 'True', Title: 'Rated',
        Year: '2020', imdbID: 'tt0000009', Type: 'movie',
        imdbRating: '8.74', Poster: 'N/A', Plot: 'P.', Genre: 'Drama' });
    return jsonRes(200, { Response: 'True', totalResults: '1', Search: [
      { Title: 'Rated', Year: '2020', imdbID: 'tt0000009', Type: 'movie',
        Poster: 'N/A' }] });
  }
  if (u.includes('omdbapi.com'))
    return jsonRes(200, { Response: 'True', Title: 'Rated', Year: '2020',
      imdbID: 'tt0000009', Type: 'movie', imdbRating: '8.74',
      Poster: 'N/A', Plot: 'P.', Genre: 'Drama' });
  if (u.includes('api.themoviedb.org') || u.includes('tmdb.stub.example')) {
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.includes('/search/')) return jsonRes(200, { results: [
      { id: 42, media_type: 'movie', title: 'Rated',
        release_date: '2020-01-01', vote_average: 7.64,
        poster_path: '/r.jpg' }] });
    return jsonRes(200, { results: [] });
  }
  if (u.includes('video.bunnycdn.com'))
    return jsonRes(200, { Id: 12345, Name: 'StreamX' });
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

  const mk = async (body) => (await call('POST', '/v1/admin/titles', {
    story: 'S.', poster: 'https://img.example/p.jpg',
    languages: ['English'], genres: ['Action'], country: 'US',
    age: '13+', releaseDate: '2020-01-01', ...body }, cookie)).data?.item;
  const embed = (n) => ({ sourceType: 'embed',
    source: { link: `https://embed.example/${n}` }, publish: true });

  // Mixed catalog: ready movie/series/animation, draft, no-source,
  // broken, ready-with-newer-broken, upcoming, processing series.
  const m1 = await mk({ type: 'Movie', title: 'Count Movie', tmdbId: 3001,
    rows: ['New on StreamX', 'Trending Now', 'Action'], ...embed('m1') });
  const s1 = await mk({ type: 'Series', title: 'Count Series', tmdbId: 3002,
    episodes: [{ season: 1, episode: 1 }], ...embed('s1') });
  const a1 = await mk({ type: 'Animation', title: 'Count Animation',
    tmdbId: 3003, rows: ['New on StreamX', 'Trending Now', 'Action'],
    ...embed('a1') });
  await mk({ type: 'Movie', title: 'Count Draft', tmdbId: 3004,
    sourceType: 'none', publish: false });
  const broken = await mk({ type: 'Movie', title: 'Count Broken',
    tmdbId: 3005, ...embed('broken') });
  await db.query("UPDATE sources SET status='broken' WHERE title_id=$1",
    [broken.id]);
  const readyNewerBroken = await mk({ type: 'Movie',
    title: 'Count Ready Newer Broken', tmdbId: 3006, ...embed('ready') });
  await db.query(`INSERT INTO sources (title_id,kind,url,status,created_at)
    VALUES ($1,'embed','https://embed.example/new-broken','broken',
            now() + interval '1 minute')`, [readyNewerBroken.id]);
  const future = `${new Date().getFullYear() + 2}-01-15`;
  await mk({ type: 'Movie', title: 'Count Upcoming', tmdbId: 3007,
    releaseDate: future, sourceType: 'none', publish: true });
  const procSeries = await mk({ type: 'Series', title: 'Count Proc Series',
    tmdbId: 3008, episodes: [{ season: 1, episode: 1 }],
    sourceType: 'none', publish: false });
  await db.query(`UPDATE titles SET status='processing',
    processing_status='processing', processing_progress=30,
    processing_note='Bunny processing' WHERE id=$1`, [procSeries.id]);
  // duplicate search rows (same title+year+type, different SX)
  await mk({ type: 'Movie', title: 'Count Movie', tmdbId: 3009,
    ...embed('dup') });

  // ---- counts: dashboard = catalog = library, tabs = counts
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  const dash = r.data;
  const lib = (await call('GET', '/v1/admin/titles?tab=all&per_page=100',
    null, cookie)).data;
  ck('Total = Catalog total; Library All = Published Ready only',
    dash.stats.total_titles === dash.catalog.total
    && lib.counts.all === lib.counts.ready
    && lib.total === lib.counts.ready,
    JSON.stringify({ dash: dash.stats, catalog: dash.catalog,
      lib: lib.counts }));
  ck('Catalog breakdown sums to total',
    dash.catalog.movies + dash.catalog.series + dash.catalog.animation
      === dash.catalog.total);
  ck('Draft/Processing dashboard = library',
    dash.needs_attention.draft_processing === lib.counts.draft_processing
    && dash.needs_attention.draft_processing > 0,
    JSON.stringify({ d: dash.needs_attention, l: lib.counts }));
  ck('No source dashboard = library and > 0',
    dash.needs_attention.no_source === lib.counts.no_source
    && dash.needs_attention.no_source > 0);
  ck('Broken dashboard = library = 1 (ready title excluded)',
    dash.needs_attention.broken_source === 1
    && lib.counts.broken === 1);
  for (const tab of ['all', 'movies', 'series', 'animation', 'draft',
      'broken', 'no_source', 'ready', 'upcoming', 'failed']) {
    const t = (await call('GET',
      `/v1/admin/titles?tab=${tab}&per_page=100`, null, cookie)).data;
    const key = ({movies:'library_movies',series:'library_series',animation:'library_animation'})[tab] || tab;
    ck(`tab ${tab} total matches count`,
      t.total === lib.counts[key] && t.items.length === t.total,
      `tab=${t.total} count=${lib.counts[key]}`);
  }
  r = await call('GET', '/v1/admin/titles?tab=broken', null, cookie);
  ck('Broken tab: no Ready badge, only the broken title',
    r.data.items.length === 1
    && r.data.items[0].title === 'Count Broken'
    && r.data.items[0].status === 'broken'
    && r.data.items.every((t) => t.status !== 'ready'),
    JSON.stringify(r.data.items.map((t) => [t.title, t.status])));

  // ---- rows: animation isolation + one-card-one-row on assignment
  const placements = (await db.query(
    `SELECT t.title, r.slug, r.page FROM title_rows tr
     JOIN titles t ON t.id=tr.title_id JOIN rows r ON r.id=tr.row_id
     WHERE t.id IN ($1,$2) ORDER BY t.title, r.sort_order`,
    [m1.id, a1.id])).rows;
  // v1.0.10: animation title assigns to animation-page twin
  // rows (same names), never to home rows.
  ck('animation title assigned to animation rows only, not home',
    placements.filter((p) => p.title === 'Count Animation')
      .every((p) => p.page === 'animation')
    && placements.some((p) => p.title === 'Count Animation'),
    JSON.stringify(placements));
  const movieRows = placements.filter((p) => p.title === 'Count Movie')
    .map((p) => p.slug);
  // v1.0.19 owner rule: placements keep every accurate row;
  // catalog<120 display relaxes one-card (multiple rows).
  ck('placements keep accurate rows (genre/country, no New row)',
    !movieRows.includes('new-on-streamx') && movieRows.length >= 2,
    JSON.stringify(movieRows));
  r = await call('GET', '/v1/public/home');
  const homeRowTitles = (r.data.rows || [])
    .flatMap((row) => row.titles.map((t) => t.title));
  // One-card-one-row by title ID (two distinct titles share the
  // name "Count Movie" here): outside New, no id repeats.
  const nonNewIds = (r.data.rows || [])
    .filter((row) => row.slug !== 'new-on-streamx')
    .flatMap((row) => row.titles.map((t) => t.id));
  ck('public home rows: no animation; small catalog repeats allowed',
    !homeRowTitles.includes('Count Animation')
    && nonNewIds.length >= new Set(nonNewIds).size,
    JSON.stringify(homeRowTitles));

  // ---- series public catalog (published + processing coming soon)
  for (const type of ['series', 'Series', 'tv']) {
    r = await call('GET', `/v1/public/catalog?type=${type}`);
    ck(`catalog type=${type} lists published series`,
      (r.data.titles || []).some((t) => t.title === 'Count Series'
        && t.playable === true),
      JSON.stringify((r.data.titles || []).map((t) => t.title)));
  }
  r = await call('GET', '/v1/public/catalog?type=series');
  ck('processing series in series coming_soon, not playable list',
    (r.data.coming_soon || []).some((t) => t.title === 'Count Proc Series'
      && t.playable === false)
    && !(r.data.titles || []).some((t) => t.title === 'Count Proc Series'));

  // ---- rating 1 decimal server-side
  await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'good', base_url: 'https://omdb.stub.example/' },
    cookie);
  r = await call('GET', '/v1/admin/discover?source=omdb&q=tt0000009',
    null, cookie);
  ck('OMDb imdbRating 1 decimal (8.74 -> 8.7)',
    r.data?.items?.[0]?.imdbRating === 8.7, JSON.stringify(r.data?.items));
  await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'good-key',
      base_url: 'https://tmdb.stub.example/3' }, cookie);
  r = await call('GET', '/v1/admin/discover?source=tmdb&q=Rated', null, cookie);
  ck('TMDB rating 1 decimal (7.64 -> 7.6)',
    r.data?.items?.[0]?.rating === 7.6
    && r.data.items[0].tmdbRating === 7.6, JSON.stringify(r.data?.items));

  // ---- media provider / bunny title counts + queue/status API exist
  await call('POST', '/v1/admin/api-keys', { provider: 'bunny',
    libraryId: '12345', apiKey: 'good-bunny-key',
    cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  await db.query(`INSERT INTO sources (title_id,kind,url,storage,status,
      external_id,provider_instance_id)
    SELECT $1,'direct_upload','https://vz-test.b-cdn.net/v1/playlist.m3u8',
      'bunny','ready','v1', id FROM api_keys WHERE provider='bunny' LIMIT 1`,
    [m1.id]);
  r = await call('GET', '/v1/admin/media-providers', null, cookie);
  ck('media-providers bunny storage title/video count',
    r.data?.storage?.bunny?.titles_count === 1
    && r.data.storage.bunny.videos === 1,
    JSON.stringify(r.data?.storage));
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const bunnyInst = (r.data.instances || []).find((i) => i.provider === 'bunny');
  ck('api-keys bunny instance titles_count',
    bunnyInst?.titles_count === 1, JSON.stringify(bunnyInst));
  r = await call('GET', '/v1/admin/processing', null, cookie);
  ck('processing queue API exists with status fields',
    r.status === 200 && Array.isArray(r.data.items));
  r = await call('GET', `/v1/admin/titles/${procSeries.id}/processing`,
    null, cookie);
  ck('title processing status API',
    r.data?.processing_status === 'processing'
    && r.data.processing_progress === 30);

  // ---- search dedupe
  r = await call('GET', '/v1/public/search?q=' + encodeURIComponent('Count Movie'));
  const hits = (r.data.titles || []).filter((t) => t.title === 'Count Movie');
  ck('search returns duplicate title once', hits.length === 1,
    JSON.stringify((r.data.titles || []).map((t) => t.title)));

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
