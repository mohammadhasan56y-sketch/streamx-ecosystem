// v1.0.13 API regression:
// 1 Trash: count and list are one truth (default feed incl.
//   trash, tab=trash, counts.trash), trash status wins over
//   processing/broken, restore + permanent delete really work
// 2 Discover: Library titles (tmdb_id type-aware / imdb_id) are
//   excluded from every row feed, search keeps In Library badge,
//   add/trash/restore/delete reflected immediately (cache)
// 3 Discover OMDb: search enriched to TMDB-like items (poster /
//   rating / year / genre / story), params + base URL verified,
//   no key = honest not_connected, bad key = honest failed
// 4 API Keys masking: no plain secret / account ID in any
//   response scanned (api-keys, auto-post, bunny webhook-info,
//   media-providers, discover, system, backup JSON secrets);
//   masked placeholder sent back never overwrites the real value
// 5 Backup JSON: download -> mutate/delete -> restore really
//   lands in the DB (titles/episodes/sources/requests/
//   my_list/watch_progress/reminders/settings/rows), incl.
//   natural-key remap (slug / tmdb_id) and dead provider link
// 6 Telegram: Auto Post status/test run from the API Keys
//   instances (instance_id matches, both bots send correctly)
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/v113-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';
delete process.env.TMDB_API_KEY;
delete process.env.OMDB_API_KEY;

const realFetch = fetch;
const sent = [], seenUrls = [], r2Store = new Map();
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
const tmdbMovie = (id, title) => ({ id, media_type: 'movie', title,
  release_date: '2024-01-01', original_language: 'en',
  vote_average: 8.1, poster_path: `/p${id}.jpg`,
  backdrop_path: `/b${id}.jpg`, overview: `${title} story` });
const tmdbSeries = (id, title) => ({ id, media_type: 'tv', name: title,
  first_air_date: '2024-02-01', original_language: 'en',
  vote_average: 8.3, poster_path: `/p${id}.jpg`, overview: 'S' });

global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  seenUrls.push(u);
  let body = null;
  try { body = opts?.body ? JSON.parse(opts.body) : null; }
  catch { body = null; }
  if (u.includes('tmdb.stub.example')) {
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.includes('/trending/movie/')) return jsonRes(200, { results: [
      tmdbMovie(111, 'Lib Movie'), tmdbMovie(222, 'New Movie'),
      tmdbMovie(333, 'Third Movie'),
      ...Array.from({ length: 17 }, (_, i) =>
        tmdbMovie(1000 + i, `Filler ${i}`))] });
    if (u.includes('/trending/tv/')) return jsonRes(200, { results: [
      tmdbSeries(111, 'Same Id Series'), tmdbSeries(444, 'Lib Series'),
      tmdbSeries(666, 'New Series')] });
    if (u.includes('/discover/tv')) return jsonRes(200, { results: [
      tmdbSeries(444, 'Lib Series'), tmdbSeries(666, 'New Series')] });
    if (u.includes('/discover/')) return jsonRes(200, { results: [
      tmdbMovie(111, 'Lib Movie'), tmdbMovie(555, 'Bangla New')] });
    if (u.includes('/search/')) {
      const q = new URL(u).searchParams.get('query') || '';
      return jsonRes(200, { results: q.includes('Lib')
        ? [tmdbMovie(111, 'Lib Movie')]
        : [tmdbMovie(222, 'New Movie')] });
    }
    return jsonRes(200, { results: [] });
  }
  if (u.includes('omdb.stub.example')) {
    const q = new URL(u).searchParams;
    if (q.get('apikey') === 'bad-omdb-secret')
      return jsonRes(401, { Response: 'False', Error: 'Invalid API key!' });
    if (q.get('i')) return jsonRes(200, { Response: 'True',
      Title: 'Detail Title', Year: '2023', Rated: 'PG-13',
      Released: '05 May 2023', Runtime: '121 min', Genre: 'Drama, Thriller',
      Director: 'Dir One', Actors: 'Actor A, Actor B',
      Plot: 'A detailed plot.', Language: 'English, Bangla',
      Country: 'Bangladesh', Poster: 'https://img.example/omdb-d.jpg',
      imdbRating: '8.4', imdbID: q.get('i'),
      Type: q.get('i') === 'tt0000222' ? 'movie' : 'movie' });
    return jsonRes(200, { Response: 'True', totalResults: '2', Search: [
      { Title: 'Lib OM', Year: '2023', imdbID: 'tt0000111',
        Type: 'movie', Poster: 'https://img.example/lib-om.jpg' },
      { Title: 'New OM', Year: '2024', imdbID: 'tt0000222',
        Type: 'movie', Poster: 'https://img.example/new-om.jpg' }] });
  }
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe'))
      return jsonRes(200, { ok: true,
        result: { id: 777, username: 'sxbot' } });
    if (u.includes('/getChatMember'))
      return jsonRes(200, { ok: true,
        result: { status: 'administrator' } });
    if (u.includes('/getChat')) {
      const chat = decodeURIComponent(
        (u.match(/chat_id=([^&]+)/) || [])[1] || '');
      return jsonRes(200, { ok: true, result: /^-?\d+$/.test(chat)
        ? { id: Number(chat), type: 'private', first_name: 'Owner' }
        : { title: 'StreamX Channel', username: 'mystreamx',
            type: 'channel' } });
    }
    sent.push({ url: u, body });
    return jsonRes(200, { ok: true, result: { message_id: 1 } });
  }
  if (u.includes('video.bunnycdn.com'))
    return jsonRes(200, { Id: 987654321, Name: 'StreamX' });
  if (u.includes('r2.cloudflarestorage.com')) {
    // Real R2: PUT stores the object, GET returns the same bytes.
    if ((opts?.method || 'GET') === 'PUT') {
      r2Store.set(u, String(opts.body || ''));
      return jsonRes(200, {});
    }
    const stored = [...r2Store.entries()]
      .find(([k]) => k.split('?')[0] === u.split('?')[0]);
    if (stored) return { status: 200, ok: true,
      json: async () => JSON.parse(stored[1]),
      text: async () => stored[1],
      headers: { get: () => 'application/json' } };
    return jsonRes(404, {});
  }
  if (u.includes('graph.facebook.com'))
    return jsonRes(200, { id: 'page-123456', name: 'StreamX Page' });
  if (u.includes('embed.example')) return jsonRes(200, {});
  return jsonRes(404, {});
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT, 'db/fresh-database.sql'),
    'utf8').replace(/CREATE EXTENSION[^;]+;/, ''));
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
  const dbq = async (sql, params) => (await db.query(sql, params)).rows;

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);
  // No user accounts (v1.0.26): an anonymous request is the
  // user-data-shaped row backup/restore must carry.
  r = await call('POST', '/v1/public/requests',
    { title: 'Backup Wish', year: 2024 });
  const requestId = r.data.item.id;
  ck('anonymous request', r.status === 201 && !!requestId);

  // ---- 3a: no key = honest not_connected (both sources)
  r = await call('GET', '/v1/admin/discover?source=omdb&q=Avatar',
    null, cookie);
  ck('omdb no key -> honest not_connected',
    r.data.connected === false && r.data.status === 'not_connected'
      && r.data.items.length === 0, JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('tmdb no key -> honest not_connected',
    r.data.connected === false && r.data.status === 'not_connected',
    JSON.stringify(r.data));

  // save TMDB + OMDb instances (stub base URLs)
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'tmdb-secret-9999',
      base_url: 'https://tmdb.stub.example/3' }, cookie);
  ck('tmdb instance ready', r.data.item.status === 'ready',
    JSON.stringify(r.data.item));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'omdb-secret-8888',
      base_url: 'https://omdb.stub.example/' }, cookie);
  const omdbGoodId = r.data.item.id;
  ck('omdb instance ready', r.data.item.status === 'ready',
    JSON.stringify(r.data.item));

  // rows before any library title: everything shows
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('discover rows before library: trending shows 111+222',
    r.data.rows['Trending Movies'].some((i) => i.tmdbId === 111)
      && r.data.rows['Trending Movies'].some((i) => i.tmdbId === 222),
    JSON.stringify(Object.keys(r.data.rows || {})));

  // ---- library titles
  const mk = async (body) => (await call('POST', '/v1/admin/titles',
    { publish: true, sourceType: 'embed',
      link: 'https://embed.example/watch', ...body }, cookie)).data.item;
  const libMovie = await mk({ title: 'Lib Movie', type: 'movie',
    tmdbId: 111, imdbId: 'tt0000111', releaseDate: '2024-01-01',
    genres: ['Action'], languages: ['Bangla'] });
  const libSeries = await mk({ title: 'Lib Series', type: 'series',
    tmdbId: 444, releaseDate: '2024-02-01' });
  const trashMe = await mk({ title: 'Trash Me', type: 'movie',
    tmdbId: 777, releaseDate: '2024-03-01' });
  ck('library titles created', !!(libMovie?.id && libSeries?.id
    && trashMe?.id));

  // ---- 2: row feeds exclude Library, search keeps badge
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  const allRowItems = Object.values(r.data.rows).flat();
  ck('rows exclude library movie 111 + series 444 everywhere',
    !allRowItems.some((i) => i.tmdbId === 111 && i.type === 'movie')
      && !allRowItems.some((i) => i.tmdbId === 444),
    JSON.stringify(allRowItems.map((i) => [i.tmdbId, i.type])));
  ck('rows keep new titles (222/333/555/666) + same-id series 111',
    [222, 333, 555, 666].every((id) =>
      allRowItems.some((i) => i.tmdbId === id))
      && allRowItems.some((i) => i.tmdbId === 111
        && i.type === 'series'));
  ck('trending row refilled to 18 after exclusion',
    r.data.rows['Trending Movies'].length === 18,
    String(r.data.rows['Trending Movies'].length));
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('cached rows still exclude library (fresh mark on cache)',
    r.data.cached === true
      && !Object.values(r.data.rows).flat()
        .some((i) => i.tmdbId === 111 && i.type === 'movie'));
  r = await call('GET',
    '/v1/admin/discover?source=tmdb&q=Lib%20Movie&type=Movie',
    null, cookie);
  ck('search keeps library title with In Library badge fields',
    r.data.items[0]?.tmdbId === 111
      && r.data.items[0].inLibrary === true
      && r.data.items[0].libraryId === libMovie.id
      && !!r.data.items[0].sxId, JSON.stringify(r.data.items));

  // add New Movie -> leaves rows at once; trash it -> back;
  // restore -> out again; permanent delete -> back for good
  const newMovie = await mk({ title: 'New Movie', type: 'movie',
    tmdbId: 222, releaseDate: '2024-01-01' });
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('newly added title leaves rows immediately (cache invalidated)',
    !Object.values(r.data.rows).flat().some((i) => i.tmdbId === 222));
  await call('POST', '/v1/admin/titles',
    { action: 'trash', id: newMovie.id }, cookie);
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('trashed title re-enters rows (trash is not Library)',
    Object.values(r.data.rows).flat().some((i) => i.tmdbId === 222));
  await call('POST', '/v1/admin/titles',
    { action: 'restore', id: newMovie.id }, cookie);
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('restored title leaves rows again',
    !Object.values(r.data.rows).flat().some((i) => i.tmdbId === 222));
  await call('POST', '/v1/admin/titles',
    { action: 'trash', id: newMovie.id }, cookie);
  await call('POST', '/v1/admin/titles',
    { action: 'delete-forever', id: newMovie.id }, cookie);
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('permanently deleted title is discoverable again',
    Object.values(r.data.rows).flat().some((i) => i.tmdbId === 222));

  // ---- 3b: OMDb enriched search + default feed exclusion
  seenUrls.length = 0;
  r = await call('GET',
    '/v1/admin/discover?source=omdb&q=OM&type=movie&page=1&year=2024',
    null, cookie);
  const omdbSearchUrl = seenUrls.find((u) =>
    u.includes('omdb.stub.example') && u.includes('s=OM'));
  const oq = omdbSearchUrl ? new URL(omdbSearchUrl).searchParams : null;
  ck('omdb search URL: base + apikey/s/type/page/y/r params',
    omdbSearchUrl?.startsWith('https://omdb.stub.example/?')
      && oq.get('apikey') === 'omdb-secret-8888'
      && oq.get('s') === 'OM' && oq.get('type') === 'movie'
      && oq.get('page') === '1' && oq.get('y') === '2024'
      && oq.get('r') === 'json', omdbSearchUrl);
  const libOm = r.data.items.find((i) => i.imdbId === 'tt0000111');
  const newOm = r.data.items.find((i) => i.imdbId === 'tt0000222');
  ck('omdb search enriched: poster/rating/year/genre/story/runtime',
    newOm?.poster === 'https://img.example/new-om.jpg'
      && newOm.rating === 8.4 && newOm.imdbRating === 8.4
      && newOm.year === '2024'
      && newOm.genres.includes('Drama')
      && newOm.story === 'A detailed plot.'
      && newOm.runtime === 121 && newOm.language === 'English',
    JSON.stringify(newOm));
  ck('omdb search keeps library title with badge (imdb match)',
    libOm?.inLibrary === true && libOm.libraryId === libMovie.id);
  ck('omdb detail enrichment used i= + plot=short',
    seenUrls.some((u) => u.includes('i=tt0000222')
      && u.includes('plot=short')));
  r = await call('GET', '/v1/admin/discover?source=omdb', null, cookie);
  ck('omdb default feed excludes library, keeps new, labelled rows',
    r.data.default_term === 'Avengers'
      && !r.data.items.some((i) => i.imdbId === 'tt0000111')
      && r.data.items.some((i) => i.imdbId === 'tt0000222')
      && Array.isArray(r.data.rows['Popular on OMDb']),
    JSON.stringify(r.data.items));

  // ---- 1: Trash count/list one truth + restore/permanent
  await call('POST', '/v1/admin/titles',
    { action: 'trash', id: trashMe.id }, cookie);
  // processing + broken must not steal the Trash badge
  await dbq(`UPDATE titles SET processing_status='processing'
    WHERE id=$1`, [trashMe.id]);
  await dbq(`UPDATE sources SET status='broken' WHERE title_id=$1`,
    [trashMe.id]);
  r = await call('GET', '/v1/admin/titles?per_page=100', null, cookie);
  const trashInFeed = r.data.items.filter((t) => t.status === 'trash');
  ck('default feed lists trashed title, status=trash wins',
    trashInFeed.some((t) => t.id === trashMe.id
      && t.db_status === 'trash' && !!t.deleted_at
      && !!t.restore_deadline),
    JSON.stringify(trashInFeed.map((t) => [t.title, t.status])));
  ck('counts.trash === trash items in feed',
    r.data.counts.trash === trashInFeed.length
      && r.data.counts.trash >= 1,
    `counts=${r.data.counts.trash} feed=${trashInFeed.length}`);
  const tabTrash = (await call('GET',
    '/v1/admin/titles?tab=trash&per_page=100', null, cookie)).data;
  ck('tab=trash total === counts.trash, same titles',
    tabTrash.total === r.data.counts.trash
      && tabTrash.items.every((t) => t.status === 'trash')
      && tabTrash.items.some((t) => t.id === trashMe.id));
  const tabAll = (await call('GET',
    '/v1/admin/titles?tab=all&per_page=100', null, cookie)).data;
  ck('tab=all excludes trash, total === counts.total',
    !tabAll.items.some((t) => t.status === 'trash')
      && tabAll.total === tabAll.counts.total);
  r = await call('POST', '/v1/admin/titles',
    { action: 'delete-forever', id: libMovie.id }, cookie);
  ck('delete-forever on non-trash title refused 404',
    r.status === 404, JSON.stringify(r.data));
  r = await call('POST', `/v1/admin/titles/${trashMe.id}/restore`,
    {}, cookie);
  ck('restore endpoint works + counts updated',
    r.status === 200 && r.data.item.status === 'draft'
      && r.data.counts.trash === tabTrash.total - 1,
    JSON.stringify(r.data).slice(0, 200));
  r = await call('DELETE', `/v1/admin/titles/${trashMe.id}`,
    null, cookie);
  ck('DELETE moves to trash + counts', r.data.trashed === true
    && r.data.counts.trash === tabTrash.total);
  r = await call('DELETE',
    `/v1/admin/titles/${trashMe.id}?forever=1`, null, cookie);
  const gone = await dbq('SELECT id FROM titles WHERE id=$1',
    [trashMe.id]);
  ck('permanent delete really removes the row',
    r.data.deleted_forever === true && gone.length === 0
      && r.data.counts.trash === tabTrash.total - 1);

  // ---- 4 + 6: masking + Telegram from API Keys instances
  const secrets = ['tmdb-secret-9999', 'omdb-secret-8888',
    'r2-access-secret', 'r2-secret-value', 'acct-SECRETID-9876',
    'bunny-secret-key', '987654321', 'public-bot-token-secret',
    'admin-bot-token-secret', '987654', 'fb-page-token-secret',
    'page-123456', 'media-provider-secret', 'mp-account-5555',
    'mp-library-6666'];
  const scan = (label, data, allow = []) => {
    const text = JSON.stringify(data);
    const leaked = secrets.filter((x) => !allow.includes(x)
      && text.includes(x));
    ck(`no plain secret/account ID in ${label}`, leaked.length === 0,
      `leaked: ${leaked.join(',')}`);
  };
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acct-SECRETID-9876',
      accessKey: 'r2-access-secret', secret: 'r2-secret-value',
      bucket: 'streamx', backupBucket: 'streamx-backup' }, cookie);
  const r2Item = r.data.item;
  scan('r2 save response', r.data);
  ck('r2 accountId/accessKey/secret masked, bucket plain, status set',
    r2Item.fields.accountId === '••••9876'
      && r2Item.masked.accountId === '••••9876'
      && r2Item.fields.bucket === 'streamx'
      && r2Item.encrypted === true
      && r2Item.field_status.accountId === 'set'
      && r2Item.secrets_set.includes('secret'),
    JSON.stringify(r2Item.fields));
  r = await call('PUT', `/v1/admin/api-keys/${r2Item.id}`,
    { accountId: '••••0000', bucket: 'streamx2' }, cookie);
  ck('masked placeholder sent back does not overwrite accountId',
    r.data.item.fields.accountId === '••••9876'
      && r.data.item.fields.bucket === 'streamx2',
    JSON.stringify(r.data.item.fields));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'bunny', libraryId: '987654321',
      apiKey: 'bunny-secret-key',
      cdnHostname: 'vz-test.b-cdn.net' }, cookie);
  const bunnyItem = r.data.item;
  scan('bunny save response', r.data);
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_public',
      botToken: 'public-bot-token-secret', channel: '@mystreamx' },
    cookie);
  const tgPublic = r.data.item;
  scan('telegram public save response', r.data);
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_admin',
      botToken: 'admin-bot-token-secret', chatId: '987654' }, cookie);
  const tgAdmin = r.data.item;
  scan('telegram admin save response', r.data);
  ck('telegram chatId masked, public channel plain',
    tgAdmin.fields.chatId === '••••7654'
      && tgPublic.fields.channel === '@mystreamx');
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'facebook', pageId: 'page-123456',
      accessToken: 'fb-page-token-secret' }, cookie);
  scan('facebook save response', r.data);
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  scan('api-keys list', r.data);
  r = await call('GET', '/v1/admin/bunny/webhook-info', null, cookie);
  scan('bunny webhook-info', r.data);
  ck('bunny webhook-info library_id masked + set flag',
    r.data.instances[0]?.library_id === '••••4321'
      && r.data.instances[0].library_id_set === true,
    JSON.stringify(r.data.instances));
  r = await call('POST', '/v1/admin/media-providers',
    { name: 'MP Test', type: 'upload', accountId: 'mp-account-5555',
      libraryId: 'mp-library-6666', secret: 'media-provider-secret',
      baseUrl: 'https://embed.example' }, cookie);
  scan('media-provider save response', r.data);
  r = await call('GET', '/v1/admin/media-providers', null, cookie);
  scan('media-providers list', r.data);
  r = await call('GET', '/v1/admin/discover?source=tmdb&q=Lib',
    null, cookie);
  scan('discover response', r.data);
  r = await call('GET', '/v1/admin/system', null, cookie);
  scan('system response', r.data);

  // Telegram status/test from the API Keys instances
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  scan('auto-post status', r.data);
  ck('auto-post status reads API Keys instances (ids match)',
    r.data.telegram_public.connected === true
      && r.data.telegram_public.instance_id === tgPublic.id
      && r.data.telegram_public.handle === '@mystreamx'
      && r.data.telegram_admin.connected === true
      && r.data.telegram_admin.instance_id === tgAdmin.id
      && r.data.telegram_admin.chatId === '••••7654'
      && r.data.telegram_admin.target_set === true,
    JSON.stringify({ p: r.data.telegram_public,
      a: r.data.telegram_admin }));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test', {}, cookie);
  scan('auto-post test response', r.data);
  ck('public bot test sends to channel via saved instance',
    r.status === 200
      && sent.some((x) => x.body?.chat_id === '@mystreamx'
        && x.url.includes('public-bot-token-secret')),
    JSON.stringify(sent.map((x) => x.body)));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test-alert', {}, cookie);
  scan('auto-post test-alert response', r.data);
  ck('admin bot test alert sends to owner chat via saved instance',
    r.status === 200
      && sent.some((x) => x.body?.chat_id === '987654'
        && x.url.includes('admin-bot-token-secret')),
    JSON.stringify(sent.map((x) => x.body)));

  // ---- 5: backup download -> mutate -> restore end-to-end
  const backupSeries = await mk({ title: 'Backup Series',
    type: 'series', tmdbId: 999, releaseDate: '2024-04-01',
    episodes: [{ season: 1, episode: 1, name: 'Pilot',
      link: 'https://embed.example/bk-s1e1' }] });
  await dbq(`INSERT INTO download_links (title_id,quality,url,format)
    VALUES ($1,'720p','https://files.example/lib-720.mp4','mp4')`,
    [libMovie.id]);
  // source linked to the Bunny instance (deleted before restore)
  await dbq(`UPDATE sources SET provider_instance_id=$1
    WHERE title_id=$2`, [bunnyItem.id, libMovie.id]);
  const actionRow = (await dbq(
    "SELECT id FROM rows WHERE slug='action'"))[0];
  await dbq(`INSERT INTO title_rows (title_id,row_id)
    VALUES ($1,$2) ON CONFLICT DO NOTHING`,
    [libMovie.id, actionRow.id]);
  await dbq(`UPDATE settings SET value = value ||
    '{"site_name":"Before Backup"}'::jsonb WHERE key='site'`);

  r = await call('POST', '/v1/admin/system',
    { action: 'backup-now' }, cookie);
  const backupId = r.data.item.id;
  const dl = await realFetch(
    `${base}/v1/admin/system/backup/${backupId}/download`,
    { headers: { ...H, cookie } });
  const dumpText = await dl.text();
  const dump = JSON.parse(dumpText);
  ck('backup JSON downloaded with catalog + requests, no user tables',
    dl.status === 200 && dump.format === 'streamx-backup'
      && dump.tables.titles.some((t) => t.id === backupSeries.id)
      && dump.tables.requests.some((x) => x.id === requestId)
      && !dump.tables.users && !dump.tables.watch_progress);
  scan('backup JSON (secrets)', dumpText,
    ['acct-SECRETID-9876', '987654321', 'page-123456',
     'mp-account-5555', 'mp-library-6666', '987654']);
  ck('backup JSON has no api_keys/password hashes',
    !dump.tables.api_keys && !dumpText.includes('password_hash')
      && !dumpText.includes('fields_encrypted'));

  // mutate/delete: series gone, impostor takes its tmdb_id,
  // request gone, title renamed, setting changed, seeded row
  // replaced under a new id (slug conflict), bunny key deleted
  await dbq('DELETE FROM titles WHERE id=$1', [backupSeries.id]);
  const impostor = await mk({ title: 'Impostor', type: 'series',
    tmdbId: 999, releaseDate: '2025-01-01' });
  await dbq('DELETE FROM requests WHERE id=$1', [requestId]);
  await dbq("UPDATE titles SET title='Renamed Away' WHERE id=$1",
    [libMovie.id]);
  await dbq(`UPDATE settings SET value = value ||
    '{"site_name":"After Backup"}'::jsonb WHERE key='site'`);
  await dbq("DELETE FROM rows WHERE slug='action'");
  const newActionRow = (await dbq(`INSERT INTO rows
    (slug,name,page,row_group,sort_order,min_titles)
    VALUES ('action','Action','home','genre',19,6) RETURNING id`))[0];
  await call('DELETE', `/v1/admin/api-keys/${bunnyItem.id}`,
    null, cookie);

  r = await call('POST', '/v1/admin/system/restore',
    { backup: dump, confirm: true }, cookie);
  ck('restore succeeds with per-table counts + snapshot',
    r.status === 200 && r.data.ok === true
      && r.data.total_restored > 0
      && !!r.data.pre_restore_snapshot
      && r.data.restored.titles >= 3
      && r.data.restored.requests >= 1,
    JSON.stringify(r.data).slice(0, 400));
  const restoredSeries = (await dbq(
    'SELECT * FROM titles WHERE tmdb_id=999'))[0];
  ck('tmdb natural-key remap: impostor row becomes backup series',
    restoredSeries?.id === impostor.id
      && restoredSeries.title === 'Backup Series',
    JSON.stringify(restoredSeries?.title));
  const eps = await dbq(
    'SELECT * FROM episodes WHERE title_id=$1', [impostor.id]);
  const srcs = await dbq(
    'SELECT * FROM sources WHERE title_id=$1', [impostor.id]);
  ck('episodes + sources restored onto remapped title',
    eps.length === 1 && eps[0].name === 'Pilot' && srcs.length >= 1);
  const libAfter = (await dbq(
    'SELECT title FROM titles WHERE id=$1', [libMovie.id]))[0];
  const libSrc = (await dbq(
    'SELECT provider_instance_id FROM sources WHERE title_id=$1',
    [libMovie.id]))[0];
  ck('renamed title restored; dead provider link nulled, source kept',
    libAfter.title === 'Lib Movie'
      && libSrc && libSrc.provider_instance_id === null);
  const requestAfter = await dbq(
    'SELECT id,title FROM requests WHERE id=$1', [requestId]);
  const dlAfter = await dbq(
    'SELECT * FROM download_links WHERE title_id=$1', [libMovie.id]);
  ck('anonymous request + download link restored',
    requestAfter.length === 1
      && requestAfter[0].title === 'Backup Wish'
      && dlAfter.length === 1,
    JSON.stringify({ r: requestAfter.length, d: dlAfter.length }));
  const siteAfter = (await dbq(
    "SELECT value->>'site_name' AS n FROM settings WHERE key='site'"))[0];
  const titleRowAfter = await dbq(
    'SELECT row_id FROM title_rows WHERE title_id=$1', [libMovie.id]);
  ck('setting restored; row slug remap keeps title_rows link',
    siteAfter.n === 'Before Backup'
      && titleRowAfter.some((x) => x.row_id === newActionRow.id),
    JSON.stringify({ site: siteAfter.n, rows: titleRowAfter }));

  // ---- 3c: bad OMDb key = honest failed (after deleting good)
  await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'bad-omdb-secret',
      base_url: 'https://omdb.stub.example/' }, cookie);
  await call('DELETE', `/v1/admin/api-keys/${omdbGoodId}`, null, cookie);
  r = await call('GET', '/v1/admin/discover?source=omdb&q=Avatar',
    null, cookie);
  ck('omdb invalid key -> honest failed, no fake items',
    r.data.status === 'failed' && r.data.items.length === 0
      && /rejected the API key/.test(r.data.error || ''),
    JSON.stringify(r.data).slice(0, 200));
  scan('omdb failed response', r.data);

  console.log(`\n${pass} pass / ${fail} fail`);
  srv.close();
  await db.close();
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
