// Discover groups (preview-2): TMDB/OMDb separate, 12 group
// lines, click a group = its titles 50/page with Next/Prev,
// import one by one to Draft, added title disappears from the
// group (search keeps In Library), no key = honest message.
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/discover-groups.test.js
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
const seenUrls = [];
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
const tmdbMovie = (id, extra = {}) => ({ id, media_type: 'movie',
  title: `Movie ${id}`, release_date: '2024-01-01',
  original_language: 'bn', vote_average: 8.1,
  poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`,
  overview: `Movie ${id} story`, genre_ids: [18], ...extra });

global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  seenUrls.push(u);
  if (u.includes('tmdb.stub.example')) {
    const url2 = new URL(u);
    const p = parseInt(url2.searchParams.get('page')) || 1;
    if (u.includes('/configuration')) return jsonRes(200, { images: {} });
    if (u.includes('/trending/movie/')) return jsonRes(200, {
      page: p, total_pages: 10, total_results: 200,
      results: [tmdbMovie(9001, { title: 'Future Film',
          release_date: '2999-01-01' }),
        ...Array.from({ length: 19 }, (_, i) =>
          tmdbMovie((p - 1) * 20 + i + 1))] });
    if (u.includes('/discover/')) return jsonRes(200, {
      page: p, total_pages: 25, total_results: 500,
      results: Array.from({ length: 20 }, (_, i) =>
        tmdbMovie((p - 1) * 20 + i + 1,
          u.includes('/discover/tv')
            ? { media_type: 'tv', name: `Series ${(p - 1) * 20 + i + 1}`,
                first_air_date: '2024-02-01', title: undefined }
            : {})) });
    if (u.includes('/search/')) return jsonRes(200, { results: [
      tmdbMovie(5)] });
    const detail = u.match(/\/(movie|tv)\/(\d+)/);
    if (detail) return jsonRes(200, {
      ...tmdbMovie(Number(detail[2])),
      runtime: 121, genres: [{ id: 18, name: 'Drama' }],
      production_countries: [{ iso_3166_1: 'BD', name: 'Bangladesh' }],
      spoken_languages: [{ iso_639_1: 'bn', english_name: 'Bengali' }],
      credits: { cast: [] }, images: { backdrops: [] },
      videos: { results: [] }, external_ids: { imdb_id: 'tt0000005' },
      'watch/providers': { results: {} },
      release_dates: { results: [] }, content_ratings: { results: [] } });
    return jsonRes(200, { results: [] });
  }
  if (u.includes('omdb.stub.example')) {
    const q = new URL(u).searchParams;
    if (q.get('i')) return jsonRes(200, { Response: 'True',
      Title: 'OM Detail', Year: '2023', Rated: 'PG-13',
      Released: '05 May 2023', Runtime: '110 min', Genre: 'Drama',
      Director: 'Dir', Actors: 'Actor A', Plot: 'Plot.',
      Language: 'Hindi', Country: 'India',
      Poster: 'https://img.example/om.jpg', imdbRating: '8.4',
      imdbID: q.get('i'), Type: 'movie' });
    const p = parseInt(q.get('page')) || 1;
    const start = (p - 1) * 10;
    if (start >= 120) return jsonRes(200,
      { Response: 'False', Error: 'Movie not found!' });
    return jsonRes(200, { Response: 'True', totalResults: '120',
      Search: Array.from({ length: Math.min(10, 120 - start) },
        (_, i) => ({ Title: `OM ${start + i + 1}`, Year: '2023',
          imdbID: `tt${1000000 + start + i + 1}`, Type: 'movie',
          Poster: 'https://img.example/om.jpg' })) });
  }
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

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  // No key = honest not_connected, no fake group titles.
  r = await call('GET', '/v1/admin/discover?source=tmdb&group=bangla',
    null, cookie);
  ck('group no TMDB key -> honest not_connected',
    r.data.connected === false && r.data.items.length === 0
      && /not connected/.test(r.data.note), JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/discover?source=omdb&group=bollywood',
    null, cookie);
  ck('group no OMDb key -> honest not_connected',
    r.data.connected === false && r.data.items.length === 0,
    JSON.stringify(r.data));

  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'tmdb-secret-9999',
      base_url: 'https://tmdb.stub.example/3' }, cookie);
  ck('tmdb instance ready', r.data.item.status === 'ready');
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', apiKey: 'omdb-secret-8888',
      base_url: 'https://omdb.stub.example/' }, cookie);
  ck('omdb instance ready', r.data.item.status === 'ready');

  // Unknown group is an honest error, not an empty page.
  r = await call('GET', '/v1/admin/discover?source=tmdb&group=nope',
    null, cookie);
  ck('unknown group -> 400', r.status === 400, JSON.stringify(r.data));

  // TMDB Bangla group: 50 per page, Next/Prev truth.
  r = await call('GET', '/v1/admin/discover?source=tmdb&group=bangla&page=1',
    null, cookie);
  ck('tmdb bangla page1 = 50 titles', r.data.items.length === 50,
    `got ${r.data.items?.length}`);
  ck('tmdb bangla page1 has_next, no prev',
    r.data.has_next === true && r.data.has_prev === false
      && r.data.per_page === 50 && r.data.group.label === 'Bangla');
  ck('tmdb bangla uses original-language feed',
    seenUrls.some((u) => u.includes('with_original_language=bn')));
  ck('12 groups listed', r.data.groups.length === 12
    && ['bollywood', 'hollywood', 'bangla', 'urdu', 'arabic',
      'korean', 'anime'].every((id) =>
      r.data.groups.some((g) => g.id === id)));
  const page1First = r.data.items[0].tmdbId;
  r = await call('GET', '/v1/admin/discover?source=tmdb&group=bangla&page=2',
    null, cookie);
  ck('tmdb bangla page2 = next 50, has_prev',
    r.data.items.length === 50 && r.data.has_prev === true
      && r.data.items[0].tmdbId !== page1First,
    JSON.stringify(r.data.items?.[0]));

  // Trending group never carries a future release.
  r = await call('GET',
    '/v1/admin/discover?source=tmdb&group=trending-movies&page=1',
    null, cookie);
  ck('trending group excludes future title',
    !r.data.items.some((i) => i.tmdbId === 9001));

  // Import one title to Draft exactly as the card does:
  // detail first, then draft-autosave with no source.
  r = await call('GET', '/v1/admin/discover/detail?tmdbId=5&type=movie',
    null, cookie);
  const detail = r.data.item;
  ck('detail for import', detail?.tmdbId === 5 && detail.runtime === 121);
  const { id, inLibrary, in_library, libraryId, library_id,
    sxId, sx_id, upcoming, release_status, ...fields } = detail;
  r = await call('POST', '/v1/admin/titles',
    { action: 'draft-autosave', publish: false, status: 'draft',
      ...fields, sourceType: 'none' }, cookie);
  ck('import lands in Draft', r.data.item?.status === 'draft'
    && r.data.item?.tmdbId === 5, JSON.stringify(r.data).slice(0, 300));

  // Added title disappears from the group, page stays full.
  r = await call('GET', '/v1/admin/discover?source=tmdb&group=bangla&page=1',
    null, cookie);
  ck('imported title disappears from group, still 50',
    r.data.items.length === 50
      && !r.data.items.some((i) => i.tmdbId === 5));
  // Search still shows it, with the In Library badge truth.
  r = await call('GET', '/v1/admin/discover?source=tmdb&q=Movie%205',
    null, cookie);
  ck('search keeps imported title as In Library',
    r.data.items[0]?.inLibrary === true, JSON.stringify(r.data.items));

  // OMDb same shape: group page of 50, honest search note.
  r = await call('GET', '/v1/admin/discover?source=omdb&group=bollywood&page=1',
    null, cookie);
  ck('omdb bollywood page1 = 50 titles', r.data.items.length === 50,
    `got ${r.data.items?.length} ${JSON.stringify(r.data).slice(0, 200)}`);
  ck('omdb group honest note (no category browse)',
    /no category browse/.test(r.data.note || '')
      && r.data.has_next === true && r.data.total_results === 120);
  r = await call('GET', '/v1/admin/discover?source=omdb&group=bollywood&page=3',
    null, cookie);
  ck('omdb last page = 20, no next',
    r.data.items.length === 20 && r.data.has_next === false
      && r.data.has_prev === true, `got ${r.data.items?.length}`);

  // Old contract untouched: rows feed + search still answer.
  r = await call('GET', '/v1/admin/discover?source=tmdb', null, cookie);
  ck('legacy rows feed still works',
    Array.isArray(r.data.rows?.['Trending Movies']));

  // Admin page shape: group lines, pager, one-by-one import.
  const page = fs.readFileSync(path.join(ROOT,
    'apps/admin/app/discover/page.jsx'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT,
    'apps/admin/app/discover/discover.css'), 'utf8');
  ck('admin: 12 group lines, not rows',
    page.includes("['bollywood', 'Bollywood'")
      && page.includes("['anime', 'Anime'")
      && page.includes('className="dgroup"')
      && !page.includes('Load More'));
  ck('admin: Next/Prev pager + back to groups',
    page.includes('← Previous') && page.includes('Next →')
      && page.includes('← All groups'));
  ck('admin: import to draft one by one + Add kept',
    page.includes('Import to Draft')
      && page.includes("action: 'draft-autosave'")
      && page.includes('openAddContent'));
  ck('admin: both tabs always, honest no-key note',
    page.includes("['tmdb', 'Discover TMDB']")
      && page.includes("['omdb', 'Discover OMDb']")
      && page.includes('key not connected — add it in API Keys'));
  ck('admin: group lines full width, no overflow',
    css.includes('.dgroup{display:flex')
      && css.includes('width:100%'));

  console.log(`\n${pass} passed, ${fail} failed`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
