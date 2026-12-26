// v1.0.5 regression: provider auto-check, discover contract + ID lookup,
// title submit -> library -> public, dashboard alerts/counts, auth cache.
// Provider network is stubbed (no real keys). Needs PGlite:
//   npm i -D @electric-sql/pglite   (or PGLITE_PATH=/path/to/node_modules/@electric-sql/pglite)
// Run: node apps/api/tests/v105-fix.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub/stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'b'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

// ---- stub provider network (TMDB/OMDb/Bunny), pass local calls through
const realFetch = fetch;
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body,
  headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api.themoviedb.org')) {
    if (u.includes('api_key=bad')) return jsonRes(401, { status_message: 'Invalid API key' });
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.includes('/search/')) return jsonRes(200, { results: [
      { id: 19995, media_type: 'movie', title: 'Avatar', release_date: '2009-12-18',
        original_language: 'en', vote_average: 7.6, poster_path: '/avatar.jpg',
        backdrop_path: '/avatar-bg.jpg', overview: 'On Pandora.' }] });
    if (u.includes('/find/tt0499549')) return jsonRes(200, {
      movie_results: [{ id: 19995, title: 'Avatar', release_date: '2009-12-18',
        original_language: 'en', vote_average: 7.6, poster_path: '/avatar.jpg' }],
      tv_results: [] });
    if (u.match(/\/movie\/19995/)) return jsonRes(200, {
      id: 19995, title: 'Avatar', original_title: 'Avatar',
      release_date: '2009-12-18', runtime: 162, original_language: 'en',
      vote_average: 7.6, poster_path: '/avatar.jpg', backdrop_path: '/avatar-bg.jpg',
      overview: 'On Pandora.', genres: [{ name: 'Science Fiction' }, { name: 'Adventure' }],
      production_countries: [{ iso_3166_1: 'US' }],
      external_ids: { imdb_id: 'tt0499549' },
      credits: { cast: [{ name: 'Sam Worthington', character: 'Jake', profile_path: '/sam.jpg' }] },
      images: { backdrops: [{ file_path: '/shot1.jpg' }] },
      videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'abc123' }] },
      release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'PG-13' }] }] },
      'watch/providers': { results: { US: { flatrate: [{ provider_name: 'Disney+' }] } } },
    });
    if (u.match(/\/tv\/\d+/)) return jsonRes(404, {});
    if (u.includes('/trending/') || u.includes('/discover/'))
      return jsonRes(200, { results: [{ id: 1, title: 'Trend', release_date: '2026-01-01',
        original_language: 'bn', vote_average: 8, poster_path: '/t.jpg' }] });
    return jsonRes(404, {});
  }
  if (u.includes('omdbapi.com')) {
    if (u.includes('apikey=bad')) return jsonRes(401, { Response: 'False', Error: 'Invalid API key!' });
    return jsonRes(200, { Response: 'True', Title: 'The Matrix', imdbID: 'tt0133093' });
  }
  if (u.includes('video.bunnycdn.com')) {
    const key = opts?.headers?.AccessKey;
    if (key === 'good-bunny-key') return jsonRes(200, { Id: 12345, Name: 'StreamX' });
    return jsonRes(401, { Message: 'Unauthorized' });
  }
  return realFetch(url, opts);
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  // unit: detectQuery
  const { parseDiscoverQuery } = require(path.join(ROOT, 'apps/api/src/services/catalog/detectQuery.js'));
  ck('detect name', parseDiscoverQuery('Avatar').kind === 'name');
  ck('detect tmdb id', parseDiscoverQuery('19995').kind === 'tmdb_id');
  ck('detect tmdb link', parseDiscoverQuery('https://www.themoviedb.org/movie/19995-avatar').id === 19995);
  ck('detect tmdb tv link', parseDiscoverQuery('https://www.themoviedb.org/tv/1399').mediaType === 'series');
  ck('detect imdb id', parseDiscoverQuery('tt0499549').kind === 'imdb_id');
  ck('detect imdb link', parseDiscoverQuery('https://www.imdb.com/title/tt0499549/').id === 'tt0499549');

  // unit: providerCheck network failure -> unchecked, never ready
  const { checkProvider } = require(path.join(ROOT, 'apps/api/src/services/media/providerCheck.js'));
  const net = await checkProvider('tmdb', { apiKey: 'x' }, async () => { throw new Error('down'); });
  ck('provider network fail = unchecked', net.status === 'unchecked');
  const noChecker = await checkProvider('telegram', { botToken: 'x' }, async () => { throw new Error('no'); });
  ck('provider without checker = unchecked', noChecker.status === 'unchecked');
  const bunnyMissing = await checkProvider('bunny', { apiKey: 'x' }, async () => jsonRes(200, {}));
  ck('bunny missing libraryId = failed', bunnyMissing.status === 'failed');

  // unit: auth cache logic (ESM module, fake sessionStorage)
  const store = new Map();
  global.window = { sessionStorage: {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  } };
  const authCache = await import(path.join(ROOT, 'apps/admin/components/shell/authCache.js'));
  ck('auth cache empty first', authCache.cachedAuth() === null);
  authCache.rememberAuth('owner');
  ck('auth cache remembers', authCache.cachedAuth()?.username === 'owner' && authCache.authVerified());
  authCache.forgetAuth();
  ck('auth cache forgets', authCache.cachedAuth() === null && !authCache.authVerified());
  delete global.window; // PGlite must see a Node environment

  // integration with PGlite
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
    origin: 'https://streamx-admin-testing.vercel.app', 'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup', { username: 'owner', password: 'test-password-123' });
  ck('setup 201', r.status === 201, JSON.stringify(r.data));
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];

  // provider auto-check on save
  r = await call('POST', '/v1/admin/api-keys', { provider: 'tmdb', apiKey: 'bad-key' }, cookie);
  ck('tmdb bad key = failed', r.data?.check?.status === 'failed' && r.data?.item?.status === 'failed', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys', { provider: 'tmdb', apiKey: 'good-key' }, cookie);
  ck('tmdb good key = ready', r.data?.check?.status === 'ready' && r.data?.item?.status === 'ready', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys', { provider: 'omdb', apiKey: 'good' }, cookie);
  ck('omdb good key = ready', r.data?.check?.status === 'ready', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'bunny', libraryId: '12345', apiKey: 'wrong', cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  ck('bunny wrong key = failed', r.data?.check?.status === 'failed', JSON.stringify(r.data));
  // v1.0.8: POST always creates a NEW instance; updating/merging
  // fields is PUT by instance id.
  const bunnyOneId = r.data?.item?.id;
  r = await call('PUT', `/v1/admin/api-keys/${bunnyOneId}`,
    { libraryId: '12345', apiKey: 'good-bunny-key' }, cookie);
  ck('bunny good key = ready + fields merged (cdn kept)',
    r.data?.check?.status === 'ready' && !!r.data?.item?.masked?.cdnHostname,
    JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const tmdbRow = (r.data.items || [])
    .find((i) => i.provider === 'tmdb' && i.status === 'ready');
  ck('api-keys list saved+connected flags', tmdbRow?.saved === true && tmdbRow?.connected === true);

  // discover contract
  r = await call('GET', '/v1/admin/discover?source=tmdb&q=Avatar&type=Movie', null, cookie);
  const hit = r.data?.items?.[0];
  ck('discover name search camelCase', hit?.tmdbId === 19995 && !!hit?.poster && hit?.inLibrary === false,
    JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', '/v1/admin/discover?phase=tmdb&q=19995', null, cookie);
  ck('discover TMDB ID lookup', r.data?.items?.[0]?.title === 'Avatar' && r.data.items[0].cast?.length === 1,
    JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', '/v1/admin/discover?q=' +
    encodeURIComponent('https://www.imdb.com/title/tt0499549/'), null, cookie);
  ck('discover IMDb link lookup', r.data?.items?.[0]?.tmdbId === 19995, JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', '/v1/admin/discover/detail?tmdbId=19995&type=movie', null, cookie);
  ck('discover detail prefill', r.data?.item?.runtime === 162
    && r.data.item.genres.includes('Science Fiction')
    && r.data.item.cast[0].name === 'Sam Worthington'
    && r.data.item.ott.includes('Disney+')
    && r.data.item.ageRating === '13+', JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('discover rows labelled', Array.isArray(r.data?.rows?.['Trending Movies'])
    && r.data.rows['Trending Movies'].length === 1, JSON.stringify(Object.keys(r.data?.rows || {})));

  // title submit -> library -> public
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Avatar', releaseDate: '2009-12-18', runtime: 162,
    story: 'On Pandora.', poster: 'https://image.tmdb.org/t/p/w500/avatar.jpg',
    banner: 'https://image.tmdb.org/t/p/w1280/avatar-bg.jpg',
    tmdbId: 19995, imdbId: 'tt0499549', tmdbRating: 7.6,
    languages: ['English'], genres: ['Science Fiction'], country: 'United States',
    age: '13+', sourceType: 'embed', provider: '',
    source: { link: 'https://example.com/embed/19995', dest: 'r2' },
    rows: ['New on StreamX'], publish: true,
  }, cookie);
  ck('title submit published', r.status === 201 && r.data?.item?.status === 'published'
    && !!r.data?.item?.sxId, JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', '/v1/admin/titles', null, cookie);
  const lib = (r.data.items || []).find((t) => t.title === 'Avatar');
  ck('library shows title with poster+sxId aliases', !!lib?.poster && !!lib?.sxId,
    JSON.stringify(lib || {}).slice(0, 200));
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('public catalog shows title', (r.data.titles || []).some((t) => t.title === 'Avatar'),
    JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', '/v1/public/search?q=Avatar');
  ck('public search finds title', (r.data.titles || []).some((t) => t.title === 'Avatar'));
  r = await call('GET', '/v1/admin/discover?q=Avatar', null, cookie);
  ck('discover now marks In Library', r.data?.items?.[0]?.inLibrary === true);

  // dashboard alerts/counts shape
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard alerts is array', Array.isArray(r.data?.alerts));
  ck('dashboard counts present', typeof r.data?.counts === 'object' && 'apiKeys' in r.data.counts);
  ck('dashboard camelCase stats', r.data?.stats?.totalTitles === 1 && 'onlineNow' in r.data.stats);
  r = await call('GET', '/v1/admin/alerts', null, cookie);
  ck('alerts endpoint array + counts', Array.isArray(r.data?.alerts) && typeof r.data?.alert_counts === 'object');

  // media providers: bunny type + storage status
  r = await call('POST', '/v1/admin/media-providers',
    { action: 'create', type: 'bunny', name: 'Bunny Main', libraryId: '12345', key: 'good-bunny-key', cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  ck('media provider bunny create', r.status === 201, JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', '/v1/admin/media-providers', null, cookie);
  ck('media provider bunny type kept', (r.data.items || []).some((p) => p.type === 'bunny'));
  ck('media storage bunny ready', r.data?.storage?.bunny?.status === 'ready', JSON.stringify(r.data?.storage));

  // A-Z section GET sweep (keys printed for the audit list)
  const sections = ['dashboard', 'titles', 'discover', 'rows', 'requests',
    'media-providers', 'api-keys', 'auto-post', 'site-seo', 'security',
    'system', 'alerts', 'processing'];
  for (const s of sections) {
    r = await call('GET', '/v1/admin/' + s, null, cookie);
    ck('GET admin/' + s + ' 200', r.status === 200, 'status ' + r.status);
    console.log('  keys', s, Object.keys(r.data || {}).join(','));
  }

  console.log(`\nTOTAL ${pass} pass / ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
