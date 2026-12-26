// v1.0.6 regression: discover cache/age fallback, SX canonical+short,
// library movie tab data, edit persist, embed template placeholders,
// provider remove, Bunny full fields, Add API groups, R2 backup.
// Provider network stubbed (no real keys). Needs PGlite (see v105 test).
// Run: node apps/api/tests/v106-fix.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'c'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
let tmdbCalls = 0, r2Puts = [];
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes('api.themoviedb.org')) {
    tmdbCalls++;
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.match(/\/movie\/19995/)) return jsonRes(200, {
      id: 19995, title: 'Avatar', release_date: '2009-12-18', runtime: 162,
      original_language: 'en', vote_average: 7.6, poster_path: '/a.jpg',
      backdrop_path: '/ab.jpg', overview: 'On Pandora.',
      genres: [{ name: 'Science Fiction' }],
      production_countries: [{ iso_3166_1: 'US' }],
      external_ids: { imdb_id: 'tt0499549' },
      credits: { cast: [{ name: 'Sam Worthington', profile_path: '/s.jpg' }] },
      images: { backdrops: [{ file_path: '/shot.jpg' }] },
      videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'xyz' }] },
      // No US cert — IN 'UA' must fall back to 13+.
      release_dates: { results: [
        { iso_3166_1: 'IN', release_dates: [{ certification: 'UA' }] }] },
      'watch/providers': { results: {} },
    });
    if (u.includes('/trending/') || u.includes('/discover/'))
      return jsonRes(200, { results: [{ id: 19995, title: 'Avatar',
        release_date: '2009-12-18', original_language: 'en',
        vote_average: 7.6, poster_path: '/a.jpg' }] });
    if (u.includes('/search/')) return jsonRes(200, { results: [
      { id: 19995, media_type: 'movie', title: 'Avatar',
        release_date: '2009-12-18', original_language: 'en',
        vote_average: 7.6, poster_path: '/a.jpg' }] });
    return jsonRes(404, {});
  }
  if (u.includes('video.bunnycdn.com')) {
    return opts?.headers?.AccessKey === 'good-bunny-key'
      ? jsonRes(200, { Id: 12345 }) : jsonRes(401, {});
  }
  if (u.includes('r2.cloudflarestorage.com')) {
    r2Puts.push({ url: u, method: opts?.method,
      auth: opts?.headers?.Authorization || '' });
    return jsonRes(200, {});
  }
  return realFetch(url, opts);
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  // unit: embed template placeholders (admin ESM util)
  const { fillEmbedTemplate, providerTemplate } = await import(
    path.join(ROOT, 'apps/admin/lib/utils/embedTemplate.js'));
  ck('template {tmdb} fills',
    fillEmbedTemplate('https://x.example/embed/{tmdb}', { tmdbId: 19995 })
      === 'https://x.example/embed/19995');
  ck('template all placeholder forms + repeats',
    fillEmbedTemplate('https://x/{tmdb_id}/{id}/{imdb}/{imdb_id}/{season}/{episode}/{tmdb}',
      { tmdbId: 7, imdbId: 'tt1', season: 2, episode: 3 })
      === 'https://x/7/7/tt1/tt1/2/3/7');
  ck('template missing value left visible',
    fillEmbedTemplate('https://x/{tmdb}', {}) === 'https://x/{tmdb}');
  ck('provider template picks episode for series',
    providerTemplate({ movieTemplate: 'm', episodeTemplate: 'e' }, true) === 'e'
    && providerTemplate({ movieTemplate: 'm', episodeTemplate: 'e' }, false) === 'm');

  // unit: Add API groups + Bunny full fields (admin catalog)
  const { API_GROUPS, API_PROVIDERS } = await import(
    path.join(ROOT, 'apps/admin/features/api-keys/providers.js'));
  const groupNames = API_GROUPS.map(([g]) => g);
  ck('add api groups preview order',
    JSON.stringify(groupNames) === JSON.stringify(['Metadata & Images',
      'Video Storage', 'Subtitles', 'Email & Alerts', 'Error & Analytics',
      'Social Auto Post', 'Other']), groupNames.join(','));
  ck('bunny full fields incl read-only + webhook',
    ['libraryId', 'apiKey', 'readOnlyApiKey', 'cdnHostname', 'webhookSecret']
      .every((k) => (API_PROVIDERS.find((p) => p[0] === 'bunny')
        ?.[4] || []).some(([f]) => f === k)));

  // unit: SX links
  const { titleLinks, sxFromKey } = require(
    path.join(ROOT, 'apps/api/src/services/catalog/links.js'));
  const links = titleLinks({ slug: 'avatar', sx_id: 'SX1001' });
  ck('canonical slug+SX', links.canonicalPath === '/movie/avatar-sx1001');
  ck('short SX only', links.shortPath === '/s/SX1001');
  ck('sx from composite', sxFromKey('avatar-sx1001') === 'SX1001'
    && sxFromKey('SX1001') === 'SX1001' && sxFromKey('avatar') === null);

  // integration PGlite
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

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'good-key' }, cookie);
  ck('tmdb ready', r.data?.check?.status === 'ready');

  // discover rows cache: second call must not refetch TMDB feeds
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('discover rows', (r.data?.rows?.['Trending Movies'] || []).length === 1);
  const callsAfterFirst = tmdbCalls;
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('discover rows cached (no refetch, egress)',
    r.data?.cached === true && tmdbCalls === callsAfterFirst,
    `calls ${callsAfterFirst} -> ${tmdbCalls}`);

  // age fallback IN UA -> 13+
  r = await call('GET', '/v1/admin/discover/detail?tmdbId=19995&type=movie', null, cookie);
  ck('age rating fallback country', r.data?.item?.ageRating === '13+'
    && r.data.item.certification === 'UA', JSON.stringify(r.data?.item || {}).slice(0, 200));
  ck('trailer youtube link', r.data?.item?.trailer
    === 'https://www.youtube.com/watch?v=xyz');

  // media provider with template + bunny full fields
  r = await call('POST', '/v1/admin/media-providers', {
    action: 'create', type: 'embed', name: 'MyEmbed',
    movieTemplate: 'https://embed.example/movie/{tmdb}',
    episodeTemplate: 'https://embed.example/tv/{tmdb_id}/{season}/{episode}',
  }, cookie);
  ck('embed provider create', r.status === 201, JSON.stringify(r.data).slice(0, 200));
  const embedId = r.data?.item?.id;
  r = await call('POST', '/v1/admin/api-keys', {
    provider: 'bunny', libraryId: '12345', apiKey: 'good-bunny-key',
    readOnlyApiKey: 'ro-key', cdnHostname: 'vz-x.b-cdn.net',
    webhookSecret: 'wh-secret',
  }, cookie);
  ck('bunny full fields save+ready, masked read-only present',
    r.data?.check?.status === 'ready' && !!r.data?.item?.masked?.readOnlyApiKey
    && !JSON.stringify(r.data).includes('ro-key'), JSON.stringify(r.data).slice(0, 200));

  // submit movie with template-filled link
  const embedLink = fillEmbedTemplate(
    'https://embed.example/movie/{tmdb}', { tmdbId: 19995 });
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Avatar', releaseDate: '2009-12-18', runtime: 162,
    story: 'On Pandora.', poster: 'https://image.tmdb.org/t/p/w500/a.jpg',
    banner: 'https://image.tmdb.org/t/p/w1280/ab.jpg',
    trailer: 'https://www.youtube.com/watch?v=xyz',
    tmdbId: 19995, imdbId: 'tt0499549', languages: ['English'],
    genres: ['Science Fiction'], country: 'United States', age: '13+',
    sourceType: 'embed', provider: 'MyEmbed',
    source: { link: embedLink, dest: 'r2' },
    rows: ['New on StreamX'], publish: true,
  }, cookie);
  const title = r.data?.item;
  ck('submit SX ID + canonical + short',
    r.status === 201 && /^SX\d+$/.test(title?.sxId || '')
    && title.canonicalPath === `/movie/avatar-${title.sxId.toLowerCase()}`
    && title.shortPath === `/s/${title.sxId}`,
    JSON.stringify(title || {}).slice(0, 300));

  // library movie tab data (type lowercase + source columns)
  r = await call('GET', '/v1/admin/titles?tab=movies', null, cookie);
  const lib = (r.data.items || [])[0];
  ck('library movies tab returns movie', lib?.title === 'Avatar'
    && lib.type === 'movie', JSON.stringify(r.data).slice(0, 200));
  ck('library source columns', lib?.sourceType === 'embed'
    && lib.source === 'MyEmbed' && lib.sourceUrl === embedLink);
  const { inTab, typeLabel, sourceLabel, statusOf } = await import(
    path.join(ROOT, 'apps/admin/features/content/library/library-tabs.js'));
  ck('frontend movie tab matches lowercase type',
    inTab(lib, 'movies') && typeLabel(lib) === 'Movie'
    && sourceLabel(lib).includes('Embed') && statusOf(lib) === 'ready');

  // edit load full + update persists
  r = await call('GET', `/v1/admin/titles/${title.id}`, null, cookie);
  ck('edit load full payload', r.data?.item?.provider === 'MyEmbed'
    && r.data.item.source.link === embedLink
    && r.data.item.trailer.includes('youtube')
    && !r.data.item.rows.includes('New on StreamX')
    && r.data.item.ageRating === '13+',
    JSON.stringify(r.data?.item || {}).slice(0, 300));
  r = await call('POST', '/v1/admin/titles', {
    id: title.id, type: 'Movie', title: 'Avatar Edited',
    releaseDate: '2009-12-18', runtime: 170, story: 'Edited story.',
    poster: title.poster, banner: title.banner, trailer: title.trailer_url,
    tmdbId: 19995, imdbId: 'tt0499549', languages: ['English'],
    genres: ['Adventure'], country: 'United States', age: '16+',
    sourceType: 'embed', provider: 'MyEmbed',
    source: { link: 'https://embed.example/movie/19995?v=2', dest: 'r2' },
    rows: ['Hollywood'], publish: true,
  }, cookie);
  ck('edit update persists, SX unchanged',
    r.data?.item?.title === 'Avatar Edited' && r.data.item.sxId === title.sxId
    && r.data.item.ageRating === '16+', JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/titles/${title.id}`, null, cookie);
  ck('edit reload shows new source+rows',
    r.data?.item?.source?.link?.includes('v=2')
    && r.data.item.rows.includes('Hollywood'));

  // public canonical + short resolve + sitemap
  const sx = title.sxId;
  r = await call('GET', `/v1/public/title/avatar-edited-${sx.toLowerCase()}`);
  ck('public canonical composite resolves', r.data?.title?.sx_id === sx
    && !!r.data.title.canonicalPath, JSON.stringify(r.data).slice(0, 200));
  r = await call('GET', `/v1/public/title/${sx}`);
  ck('public SX short resolves', r.data?.title?.title === 'Avatar Edited');
  r = await call('GET', '/v1/public/sitemap');
  ck('sitemap canonical urls', (r.data.urls || [])
    .some((u) => u.path === `/movie/avatar-edited-${sx.toLowerCase()}`),
    JSON.stringify(r.data).slice(0, 200));

  // provider remove: in-use warning then force
  r = await call('POST', '/v1/admin/media-providers',
    { action: 'delete', id: embedId }, cookie);
  ck('provider remove warns when in use',
    r.status === 409 && r.data?.code === 'provider_in_use');
  r = await call('POST', '/v1/admin/media-providers',
    { action: 'delete', id: embedId, force: true }, cookie);
  ck('provider remove force ok', r.data?.ok === true);
  r = await call('GET', '/v1/admin/media-providers', null, cookie);
  ck('provider gone from list',
    !(r.data.items || []).some((p) => p.name === 'MyEmbed'));

  // backup: no R2 = honest, with R2 = real signed PUT (stubbed)
  r = await call('POST', '/v1/admin/system', { action: 'backup-now' }, cookie);
  ck('backup without R2 honest not_connected',
    r.data?.r2?.status === 'not_connected', JSON.stringify(r.data?.r2));
  r = await call('POST', '/v1/admin/api-keys', {
    provider: 'r2', accountId: 'acc123', accessKey: 'ak', secret: 'sk',
    bucket: 'streamx', backupBucket: 'streamx-backup',
  }, cookie);
  ck('r2 keys saved', r.status === 200);
  r = await call('POST', '/v1/admin/system', { action: 'backup-now' }, cookie);
  const r2Put = r2Puts.find((x) => x.method === 'PUT');
  ck('backup uploads to R2 signed PUT',
    r.data?.r2?.status === 'uploaded_r2' && !!r2Put
    && r2Put.url.includes('streamx-backup/backups/')
    && r2Put.auth.startsWith('AWS4-HMAC-SHA256'),
    JSON.stringify(r.data?.r2));
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('system shows R2 backup destination',
    r.data?.backupDestination === 'r2' && r.data?.version === 'v1.0.35');

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
