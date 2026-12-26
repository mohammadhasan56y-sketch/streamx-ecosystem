// v1.0.8 API/DB regression: presence heartbeat/leave/expire (online
// now is NOT session tables), OMDb/TMDB base_url + params + honest
// errors (stubbed), unlimited API-key instances One/Two + catalog,
// backup file download + restore-test + transactional restore,
// episode auto-source all seasons + Coming Soon, request gate 401,
// animation isolation. No real keys — provider network is stubbed.
// Run: node apps/api/tests/v108-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'd'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
const seenUrls = [];
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  seenUrls.push(u);
  // TMDB default base: bad key rejected; stub base: good key works.
  if (u.includes('api.themoviedb.org'))
    return jsonRes(401, { status_message: 'Invalid API key' });
  if (u.includes('tmdb.stub.example')) {
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.includes('/search/')) return jsonRes(200, { results: [
      { id: 19995, media_type: 'movie', title: 'Avatar',
        release_date: '2009-12-18', original_language: 'en',
        vote_average: 7.6, poster_path: '/avatar.jpg' }] });
    return jsonRes(200, { results: [] });
  }
  if (u.includes('omdb.stub.example')) {
    const q = new URL(u).searchParams;
    if (q.get('apikey') === 'bad-omdb')
      return jsonRes(401, { Response: 'False', Error: 'Invalid API key!' });
    if (q.get('i'))
      return jsonRes(200, { Response: 'True', Title: 'The Matrix',
        Year: '1999', imdbID: q.get('i'), Type: 'movie',
        imdbRating: '8.7', Poster: 'N/A', Plot: 'Neo.', Genre: 'Action' });
    return jsonRes(200, { Response: 'True', totalResults: '42', Search: [
      { Title: `${q.get('s')} Result`, Year: '2020', imdbID: 'tt0000001',
        Type: q.get('type') || 'movie', Poster: 'N/A' }] });
  }
  if (u.includes('video.bunnycdn.com')) {
    const key = opts?.headers?.AccessKey;
    return key === 'good-bunny-key'
      ? jsonRes(200, { Id: 12345, Name: 'StreamX' })
      : jsonRes(401, { Message: 'Unauthorized' });
  }
  if (u.includes('webservice.fanart.tv')) return jsonRes(200, { name: 'X' });
  if (u.includes('api.mux.com')) return jsonRes(200, { data: [] });
  if (u.includes('api.cloudflare.com'))
    return jsonRes(200, { success: true, result: [] });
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

  // ---- migration on an OLD (v1.0.7) schema, run twice = idempotent
  const old = new PGlite();
  await old.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE api_keys (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL UNIQUE,
      fields_encrypted jsonb NOT NULL DEFAULT '{}',
      masked jsonb NOT NULL DEFAULT '{}',
      status text NOT NULL DEFAULT 'not_connected',
      last_checked_at timestamptz, check_note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO api_keys (provider,status) VALUES ('bunny','ready'),('tmdb','ready');`);
  const migration = fs.readFileSync(
    path.join(ROOT, 'db/migrations/v1.0.8-api-db.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, '');
  await old.exec(migration);
  await old.exec(migration); // second run must not error or relabel
  let rows = (await old.query(
    'SELECT provider,label FROM api_keys ORDER BY provider')).rows;
  ck('migration labels old rows One',
    rows[0].label === 'Bunny Stream One' && rows[1].label === 'TMDB One',
    JSON.stringify(rows));
  await old.query(
    "INSERT INTO api_keys (provider,label,status) VALUES ('bunny','Bunny Stream Two','ready')");
  rows = (await old.query(
    "SELECT count(*)::int AS n FROM api_keys WHERE provider='bunny'")).rows;
  ck('migration allows second instance of same provider', rows[0].n === 2);
  rows = (await old.query(
    "SELECT count(*)::int AS n FROM presence_sessions")).rows;
  ck('migration creates presence_sessions', rows[0].n === 0);
  await old.close();

  // ---- main app on fresh schema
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
    let d = null; try { d = await r.json(); } catch { /* file */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  // ---- anonymous requests (no account, v1.0.26)
  r = await call('POST', '/v1/public/requests', { title: 'Guest Wish' });
  ck('anonymous request = 201, no user_id',
    r.status === 201 && !('user_id' in r.data.item),
    JSON.stringify(r.data));
  r = await call('POST', '/v1/public/requests',
    { title: 'User Wish', type: 'Movie', year: 2024 });
  ck('second anonymous request = 201',
    r.status === 201 && r.data.item.request_count === 1,
    JSON.stringify(r.data));

  // ---- presence: admin sessions do NOT count, heartbeats do
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('online now 0 before heartbeat (admin session ignored)',
    r.data?.stats?.online_now === 0, JSON.stringify(r.data?.stats));
  r = await call('POST', '/v1/public/presence',
    { session_id: 'guest-tab-1', page: '/home' });
  ck('anonymous heartbeat ok', r.data?.ok === true
    && r.data.ttl_seconds === 60, JSON.stringify(r.data));
  r = await call('POST', '/v1/public/presence',
    { session_id: 'user-tab-1', page: '/movies' });
  ck('second anonymous heartbeat ok', r.data?.ok === true);
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard online=2 anonymous tabs',
    r.data?.stats?.online_now === 2
    && r.data.presence?.storage === 'db', JSON.stringify(r.data?.presence));
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('presence poll light + counts', r.data?.online_now === 2);
  r = await call('POST', '/v1/public/presence/leave',
    { session_id: 'guest-tab-1' });
  ck('leave beacon ok', r.data?.ok === true);
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('online drops to 1 after leave', r.data?.online_now === 1);
  // expire: heartbeat older than TTL no longer counts
  await db.query(`UPDATE presence_sessions
    SET last_seen_at = now() - interval '61 seconds'
    WHERE session_id='user-tab-1'`);
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('presence expires after TTL', r.data?.online_now === 0,
    JSON.stringify(r.data));
  const presenceSvc = require(path.join(ROOT, 'apps/api/src/services/presence.js'));
  presenceSvc._memory.set('stale-1',
    { page: '/', at: Date.now() - 61000 });
  presenceSvc._pruneMemory();
  ck('memory presence prune expires stale', !presenceSvc._memory.has('stale-1'));

  // ---- API key instances One/Two + catalog
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'bunny', libraryId: '12345', apiKey: 'wrong' }, cookie);
  const bunnyOne = r.data?.item;
  ck('bunny first instance = One + failed',
    bunnyOne?.label === 'Bunny Stream One' && bunnyOne.status === 'failed',
    JSON.stringify(bunnyOne));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'bunny', libraryId: '12345', apiKey: 'good-bunny-key' }, cookie);
  const bunnyTwo = r.data?.item;
  ck('bunny second POST = Two (new instance, not overwrite)',
    bunnyTwo?.label === 'Bunny Stream Two' && bunnyTwo.status === 'ready'
    && bunnyTwo.id !== bunnyOne.id, JSON.stringify(bunnyTwo));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'bunny', label: 'Bunny Backup', libraryId: '12345',
      apiKey: 'good-bunny-key' }, cookie);
  const bunnyCustom = r.data?.item;
  ck('frontend label kept', bunnyCustom?.label === 'Bunny Backup');
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const bunnyItems = (r.data.instances || []).filter((i) => i.provider === 'bunny');
  ck('GET items/instances list every bunny instance', bunnyItems.length === 3);
  const groups = Object.fromEntries((r.data.groups || [])
    .map((g) => [g.group, g.providers.map((p) => p.provider)]));
  ck('catalog: fanart/tvdb in Metadata, stream/mux/oracle in Video Storage',
    groups['Metadata & Images']?.includes('fanart')
    && groups['Metadata & Images']?.includes('tvdb')
    && groups['Video Storage']?.includes('cloudflare_stream')
    && groups['Video Storage']?.includes('mux')
    && groups['Video Storage']?.includes('oracle'),
    JSON.stringify(groups));
  r = await call('PUT', `/v1/admin/api-keys/${bunnyOne.id}`,
    { apiKey: 'good-bunny-key', cdnHostname: 'vz-x.b-cdn.net' }, cookie);
  ck('update by id merges + ready',
    r.data?.item?.status === 'ready' && !!r.data.item.masked.cdnHostname
    && r.data.item.label === 'Bunny Stream One', JSON.stringify(r.data?.item));
  r = await call('DELETE', `/v1/admin/api-keys/${bunnyCustom.id}`, null, cookie);
  ck('delete by id', r.data?.ok === true && r.data.deleted === bunnyCustom.id);
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  ck('deleted instance gone, others stay',
    (r.data.instances || []).filter((i) => i.provider === 'bunny').length === 2);
  // new providers save + auto-check (stubbed)
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'fanart', apiKey: 'fanart-key' }, cookie);
  ck('fanart instance ready', r.data?.item?.label === 'Fanart.tv One'
    && r.data.item.status === 'ready', JSON.stringify(r.data?.item));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'mux', tokenId: 'tid', tokenSecret: 'tsecret' }, cookie);
  ck('mux instance ready', r.data?.item?.status === 'ready');
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'cloudflare-stream', accountId: 'acc', apiToken: 'tok' }, cookie);
  ck('cloudflare-stream instance ready', r.data?.item?.status === 'ready');

  // ---- TMDB base_url + first ready instance wins in Discover
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'bad-key' }, cookie);
  ck('tmdb One bad = failed', r.data?.item?.status === 'failed');
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'good-key',
      base_url: 'https://tmdb.stub.example/3' }, cookie);
  ck('tmdb Two with base_url = ready + base_url surfaced',
    r.data?.item?.status === 'ready'
    && r.data.item.base_url === 'https://tmdb.stub.example/3',
    JSON.stringify(r.data?.item));
  seenUrls.length = 0;
  r = await call('GET', '/v1/admin/discover?source=tmdb&q=Avatar&type=Movie',
    null, cookie);
  ck('discover uses first READY tmdb instance + its base_url',
    r.data?.items?.[0]?.title === 'Avatar'
    && seenUrls.some((u) => u.startsWith('https://tmdb.stub.example/3/search/')
      && u.includes('api_key=good-key')),
    JSON.stringify(seenUrls));

  // ---- OMDb base_url, params, default feed, honest invalid key
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'bad-omdb',
      base_url: 'https://omdb.stub.example/' }, cookie);
  ck('omdb bad key check failed with reason',
    r.data?.item?.status === 'failed'
    && /Invalid API key/.test(r.data.item.check_note || ''),
    JSON.stringify(r.data?.item));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'good-omdb',
      base_url: 'https://omdb.stub.example/' }, cookie);
  const omdbGood = r.data?.item;
  ck('omdb Two ready', omdbGood?.label === 'OMDb Two'
    && omdbGood.status === 'ready');
  seenUrls.length = 0;
  r = await call('GET',
    '/v1/admin/discover?source=omdb&q=Avatar&type=movie&page=2', null, cookie);
  const omdbSearch = seenUrls.find((u) => u.includes('omdb.stub.example'));
  const oq = omdbSearch ? new URL(omdbSearch).searchParams : null;
  ck('omdb search params apikey/s/type/page correct',
    oq?.get('apikey') === 'good-omdb' && oq.get('s') === 'Avatar'
    && oq.get('type') === 'movie' && oq.get('page') === '2'
    && r.data?.items?.[0]?.title === 'Avatar Result'
    && r.data.total_results === 42,
    `${omdbSearch} ${JSON.stringify(r.data).slice(0, 200)}`);
  r = await call('GET', '/v1/admin/discover?source=omdb', null, cookie);
  ck('omdb no-q = labelled popular default search, not empty/fake trending',
    r.data?.default_term === 'Avengers' && r.data.items.length === 1
    && /no trending/.test(r.data.note || ''), JSON.stringify(r.data).slice(0, 200));
  r = await call('GET',
    '/v1/admin/discover?source=omdb&q=tt0133093', null, cookie);
  ck('omdb imdb id lookup uses i= param',
    r.data?.items?.[0]?.title === 'The Matrix'
    && r.data.items[0].imdbRating === 8.7);
  await call('DELETE', `/v1/admin/api-keys/${omdbGood.id}`, null, cookie);
  r = await call('GET', '/v1/admin/discover?source=omdb&q=Avatar', null, cookie);
  ck('omdb invalid key error honest in response',
    r.data?.status === 'failed' && /Invalid API key/.test(r.data.error || ''),
    JSON.stringify(r.data));

  // ---- titles for backup / animation / plays / episode auto-source
  const mkTitle = async (body) => {
    const out = await call('POST', '/v1/admin/titles', {
      story: 'S.', poster: 'https://img.example/p.jpg',
      languages: ['English'], genres: ['Drama'], country: 'US',
      age: '13+', ...body }, cookie);
    return out.data?.item;
  };
  const movie = await mkTitle({ type: 'Movie', title: 'Iso Movie',
    releaseDate: '2020-01-01', tmdbId: 1001, ott: ['Netflix'],
    sourceType: 'embed', source: { link: 'https://embed.example/movie/1001' },
    publish: true });
  const series = await mkTitle({ type: 'Series', title: 'Iso Series',
    releaseDate: '2021-01-01', tmdbId: 1002,
    episodes: [{ season: 1, episode: 1 }, { season: 1, episode: 2 },
      { season: 2, episode: 1 }],
    sourceType: 'none', publish: false });
  const anim = await mkTitle({ type: 'Animation', title: 'Iso Animation',
    releaseDate: '2022-01-01', tmdbId: 1003, ott: ['Netflix'],
    sourceType: 'embed', source: { link: 'https://embed.example/anim/1003' },
    publish: true });
  const future = `${new Date().getFullYear() + 2}-01-15`;
  const animSoon = await mkTitle({ type: 'Animation',
    title: 'Iso Animation Soon', releaseDate: future, tmdbId: 1004,
    sourceType: 'none', publish: true });
  ck('seed titles created', !!movie?.id && !!series?.id && !!anim?.id
    && anim.type === 'animation_movie', JSON.stringify({ movie, anim }).slice(0, 200));
  // animation placed in a home row on purpose — server must filter it
  await db.query(`INSERT INTO title_rows (title_id,row_id)
    SELECT t.id, r.id FROM titles t, rows r
    WHERE t.title IN ('Iso Movie','Iso Animation') AND r.slug='new-on-streamx'
    ON CONFLICT DO NOTHING`);

  // plays today + broken source move immediately on the light poll
  r = await call('POST', `/v1/public/play/${movie.sxId}`, {});
  ck('anonymous play ok', r.status === 200, JSON.stringify(r.data).slice(0, 150));
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('plays_today counts the play immediately', r.data?.plays_today === 1);
  await db.query(`UPDATE sources SET status='broken'
    WHERE title_id=$1`, [movie.id]);
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('broken_source appears immediately', r.data?.broken_source === 1);
  await db.query(`UPDATE sources SET status='unchecked'
    WHERE title_id=$1`, [movie.id]);

  // ---- animation isolation
  r = await call('GET', '/v1/public/home');
  const homeTitles = [...(r.data.hero || []), ...(r.data.titles || []),
    ...(r.data.coming_soon || []),
    ...(r.data.rows || []).flatMap((x) => x.titles || [])];
  ck('home hero/titles/rows/coming_soon have NO animation',
    homeTitles.length > 0
    && !homeTitles.some((t) => String(t.type).startsWith('animation')),
    JSON.stringify(homeTitles.map((t) => t.title)));
  for (const type of ['movie', 'series', '', 'ott', 'upcoming']) {
    r = await call('GET', `/v1/public/catalog${type ? `?type=${type}` : ''}`);
    ck(`catalog type=${type || 'all'} excludes animation`,
      !(r.data.titles || []).some((t) =>
        String(t.type).startsWith('animation')),
      JSON.stringify((r.data.titles || []).map((t) => t.title)));
  }
  r = await call('GET', '/v1/public/catalog?type=animation');
  ck('animation catalog ONLY animation + its coming soon',
    (r.data.titles || []).length >= 1
    && r.data.titles.every((t) => String(t.type).startsWith('animation'))
    && (r.data.coming_soon || []).some((t) => t.title === 'Iso Animation Soon'),
    JSON.stringify(r.data).slice(0, 300));

  // ---- episode auto-source: all seasons, one call, no duplicates
  r = await call('POST', '/v1/admin/media-providers', {
    action: 'create', type: 'embed', name: 'EpEmbed',
    movieTemplate: 'https://embed.example/movie/{tmdb}',
    episodeTemplate: 'https://embed.example/tv/{tmdb}/{season}/{episode}',
  }, cookie);
  ck('episode provider create', r.status === 201);
  r = await call('POST', `/v1/admin/titles/${series.id}/episodes/auto-source`,
    { provider: 'EpEmbed' }, cookie);
  ck('auto-source generates every episode all seasons',
    r.data?.total === 3 && r.data.generated === 3
    && r.data.coming_soon === 0
    && r.data.episodes.some((e) => e.season === 2
      && e.source_url === 'https://embed.example/tv/1002/2/1'
      && e.status === 'ready'), JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', `/v1/admin/titles/${series.id}/episodes/auto-source`,
    { provider: 'EpEmbed' }, cookie);
  const srcCount = (await db.query(
    'SELECT count(*)::int AS n FROM sources WHERE title_id=$1',
    [series.id])).rows[0].n;
  ck('auto-source re-run updates, never duplicates', srcCount === 3);
  const noImdb = await mkTitle({ type: 'Series', title: 'No Imdb Series',
    releaseDate: '2021-01-01', tmdbId: 1005,
    episodes: [{ season: 1, episode: 1 }], sourceType: 'none',
    publish: false });
  r = await call('POST', `/v1/admin/titles/${noImdb.id}/episodes/auto-source`,
    { template: 'https://embed.example/tv/{imdb_id}/{season}/{episode}' },
    cookie);
  ck('unfillable template episode = Coming Soon, no fake source',
    r.data?.generated === 0 && r.data.coming_soon === 1
    && r.data.episodes[0].status === 'upcoming'
    && /imdb/.test(r.data.skipped[0].reason), JSON.stringify(r.data));
  r = await call('POST', `/v1/admin/titles/${movie.id}/episodes/auto-source`,
    { provider: 'EpEmbed' }, cookie);
  ck('movie auto-source rejected honestly', r.status === 400);

  // ---- backup: real file download, restore-test, real restore
  r = await call('POST', '/v1/admin/system', { action: 'backup-now' }, cookie);
  const backupId = r.data?.item?.id;
  ck('backup created, R2 honest not_connected',
    !!backupId && r.data.r2?.status === 'not_connected'
    && r.data.counts?.titles >= 4, JSON.stringify(r.data).slice(0, 200));
  const dl = await realFetch(
    `${base}/v1/admin/system/backup/${backupId}/download`,
    { headers: { ...H, cookie } });
  const dlText = await dl.text();
  const dump = JSON.parse(dlText);
  ck('download is a real file (content-disposition + json)',
    dl.status === 200
    && /attachment; filename="streamx-backup-.*\.json"/.test(
      dl.headers.get('content-disposition') || '')
    && (dl.headers.get('content-type') || '').includes('application/json'),
    dl.headers.get('content-disposition'));
  ck('backup dump has titles, NO api_keys/secrets/password hashes',
    dump.format === 'streamx-backup'
    && dump.tables.titles.some((t) => t.title === 'Iso Movie')
    && !('api_keys' in dump.tables)
    && !dlText.includes('password_hash')
    && !dlText.includes('good-bunny-key')
    && !dlText.includes('fields_encrypted'));
  r = await call('GET',
    '/v1/admin/system/backup/00000000-0000-4000-8000-000000000001/download',
    null, cookie);
  ck('download unknown backup = 404', r.status === 404);
  // restore-test on uploaded (modified) dump: validate + count only
  const modified = JSON.parse(dlText);
  modified.tables.titles.find((t) => t.title === 'Iso Movie').title =
    'Iso Movie Restored';
  modified.api_keys = [{ provider: 'bunny', fields_encrypted: { x: 'y' } }];
  modified.tables.api_keys = modified.api_keys;
  r = await call('POST', '/v1/admin/system/restore-test',
    { backup: modified }, cookie);
  ck('restore-test validates + counts + warns secrets ignored',
    r.data?.valid === true && r.data.counts.titles === dump.counts.titles
    && r.data.warnings.some((w) => /api_keys/.test(w)),
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('restore-test changed nothing',
    !(r.data.titles || []).some((t) => t.title === 'Iso Movie Restored'));
  r = await call('POST', '/v1/admin/system/restore-test',
    { backup: { tables: { titles: 'nope' } } }, cookie);
  ck('restore-test invalid file = 400 valid:false',
    r.status === 400 && r.data.valid === false);
  const keysBefore = (await db.query(
    'SELECT count(*)::int AS n FROM api_keys')).rows[0].n;
  r = await call('POST', '/v1/admin/system/restore',
    { backup: modified }, cookie);
  ck('restore without confirm = 409', r.status === 409);
  r = await call('POST', '/v1/admin/system/restore',
    { backup: modified, confirm: true }, cookie);
  ck('restore merges in transaction + snapshot taken',
    r.data?.ok === true && r.data.total_restored > 0
    && !!r.data.pre_restore_snapshot, JSON.stringify(r.data).slice(0, 300));
  const renamed = (await db.query(
    'SELECT title FROM titles WHERE id=$1', [movie.id])).rows[0];
  const keysAfter = (await db.query(
    'SELECT count(*)::int AS n FROM api_keys')).rows[0].n;
  ck('restored title renamed, api_keys untouched',
    renamed.title === 'Iso Movie Restored' && keysAfter === keysBefore);

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
