// v1.0.18 API regressions (owner fix list, API side):
// dashboard running/pending/online truth, Discover future/
// duplicate/In Library, rows count/placed + Upcoming future
// title, anonymous requests poster/year + complete-search
// log + realtime badge, media health, API Keys catalog
// OpenSubtitles/Oracle/IndexNow addable, IP bans, Site/SEO
// Terms default + sitemap/IndexNow/GA honest status, backup
// count + retention keeps 4, unreleased source hidden,
// IMDb rating auto.
// Run: node apps/api/tests/v118-api.test.js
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
const FUTURE = new Date(Date.now() + 90 * 86400000)
  .toISOString().slice(0, 10);
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  const json = (body, status = 200) => ({ ok: status < 300,
    status, json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: () => 'application/json' } });
  if (u.includes('tmdb.stub.example')) {
    if (u.includes('/trending/movie/week')) return json({ results: [
      { id: 101, title: 'Future Hit', release_date: FUTURE,
        poster_path: '/f.jpg', vote_average: 8.1 },
      { id: 102, title: 'Released Hit', release_date: '2024-05-01',
        poster_path: '/r.jpg', vote_average: 7.9 },
      { id: 102, title: 'Released Hit', release_date: '2024-05-01',
        poster_path: '/r.jpg', vote_average: 7.9 },
      { id: 103, title: 'Manual Library Film',
        release_date: '2023-03-03', poster_path: '/m.jpg' },
    ] });
    if (u.includes('/discover/movie')) return json({ results: [
      { id: 102, title: 'Released Hit', release_date: '2024-05-01',
        poster_path: '/r.jpg' },
    ] });
    if (u.includes('/movie/102')) return json({ id: 102,
      title: 'Released Hit', release_date: '2024-05-01',
      imdb_id: 'tt1020000', vote_average: 7.9, runtime: 110,
      genres: [{ name: 'Drama' }], credits: { cast: [] },
      images: { backdrops: [] }, videos: { results: [] } });
    return json({ results: [] });
  }
  if (u.includes('omdb.stub.example')) {
    if (u.includes('i=tt1020000'))
      return json({ Response: 'True', imdbRating: '8.4',
        Title: 'Released Hit' });
    if (u.includes('i=tt0133093'))
      return json({ Response: 'True', imdbRating: '8.7' });
    if (u.includes('i=tt9990000'))
      return json({ Response: 'True', imdbRating: '7.7' });
    return json({ Response: 'False', Error: 'not found' });
  }
  if (u.includes('mystreamx.site') && u.endsWith('.txt'))
    return { ok: false, status: 404,
      json: async () => ({}), text: async () => 'nope',
      headers: { get: () => 'text/plain' } };
  return json({}, 404);
};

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
  const mig = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8');
  await db.exec(mig);
  await db.exec(mig);
  ck('v1.0.26 SQL idempotent on fresh DB', true);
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
    'x-forwarded-proto': 'https',
    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 '
      + 'like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
    'cf-connecting-ip': '203.0.113.77' };
  const call = async (method, p, body, cookie) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* xml */ }
    return { status: r.status, data: d, headers: r.headers };
  };
  const dbq = async (sql, params) =>
    (await db.query(sql, params)).rows;

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const admin = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201, JSON.stringify(r.data));

  // ---- seed titles ----
  const seed = async ({ title, release, status = 'published',
    source = null, genres = ['Drama'], tmdb = null }) => {
    const [t] = await dbq(
      `INSERT INTO titles (type,title,slug,release_date,genres,
         languages,status,poster_url,banner_url,published_at,tmdb_id)
       VALUES ('movie',$1,$2,$3,$4,'["English"]',$5,'/p.jpg','/b.jpg',
         CASE WHEN $5='published' THEN now() ELSE NULL END,$6)
       RETURNING *`,
      [title, title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
       release, JSON.stringify(genres), status, tmdb]);
    if (source)
      await dbq(`INSERT INTO sources (title_id,kind,url,status)
        VALUES ($1,'embed',$2,$3)`,
        [t.id, 'https://embed.example/' + t.sx_id, source]);
    return t;
  };
  const released = await seed({ title: 'Released Film',
    release: '2024-01-01', source: 'ready' });
  const futureSrc = await seed({ title: 'Future With Source',
    release: FUTURE, source: 'ready' });
  const futureNoSrc = await seed({ title: 'Future No Source',
    release: FUTURE });
  await seed({ title: 'Manual Library Film', release: '2023-03-03',
    source: 'ready' });

  // ---- unreleased: Upcoming flag, no playable source ----
  r = await call('GET', `/v1/public/title/${futureSrc.sx_id}`);
  ck('unreleased detail Upcoming + no source',
    r.data.upcoming === true && r.data.has_source === false
    && r.data.playable === false
    && r.data.effective_status === 'upcoming',
    JSON.stringify({ u: r.data.upcoming, h: r.data.has_source,
      p: r.data.playable, e: r.data.effective_status }));
  r = await call('POST', `/v1/public/play/${futureSrc.sx_id}`, {});
  ck('unreleased play gives no source',
    r.status === 404 && r.data.code === 'coming_soon'
    && r.data.upcoming === true && !r.data.source,
    JSON.stringify(r.data));
  r = await call('POST', `/v1/public/play/${released.sx_id}`, {});
  ck('released play still works', r.status === 200
    && !!r.data.source?.url, JSON.stringify(r.data).slice(0, 200));

  // ---- rows: future only in Upcoming, count/placed truth ----
  const dramaRow = (await dbq(
    "SELECT id FROM rows WHERE slug='drama'"))[0];
  const upcomingRow = (await dbq(
    "SELECT id FROM rows WHERE slug='upcoming'"))[0];
  // placements: future title placed in Drama (not visible there),
  // released placed in Drama, trashed placement counts raw only
  const trashed = await seed({ title: 'Trashed Film',
    release: '2024-01-01', status: 'trash', source: 'ready' });
  await dbq(`INSERT INTO title_rows (title_id,row_id) VALUES
    ($1,$3),($2,$3),($4,$3) ON CONFLICT DO NOTHING`,
    [futureSrc.id, released.id, dramaRow.id, trashed.id]);
  r = await call('GET', '/v1/admin/rows?page=home', null, admin);
  const rowsBySlug = Object.fromEntries(
    (r.data.items || []).map((x) => [x.slug, x]));
  const drama = rowsBySlug.drama || {};
  const upcoming = rowsBySlug.upcoming || {};
  ck('Upcoming row holds future titles (with + without source)',
    (upcoming.titles || []).some((t) => t.id === futureSrc.id)
    && (upcoming.titles || []).some((t) => t.id === futureNoSrc.id),
    JSON.stringify((upcoming.titles || []).map((t) => t.title)));
  ck('future title not in Drama row',
    !(drama.titles || []).some((t) => t.id === futureSrc.id));
  ck('placed_count visible only, placed_total raw',
    drama.placed_count === 1 && drama.placed_total === 3,
    `placed=${drama.placed_count} total=${drama.placed_total}`);
  ck('row count = preview titles',
    drama.count === (drama.titles || []).length
    && drama.preview_count === drama.count,
    `count=${drama.count} titles=${(drama.titles || []).length}`);

  // ---- dashboard running/pending/online ----
  await dbq(`UPDATE titles SET processing_status='processing'
    WHERE id=$1`, [released.id]);
  await dbq(`INSERT INTO processing_jobs (title_id,step,provider)
    VALUES ($1,'encoding','r2_oracle'),($1,'queued','r2_oracle'),
           ($1,'downloading','bunny'),($2,'encoding','r2_oracle')`,
    [released.id, trashed.id]);
  // presence: three anonymous tabs = 3 online sessions
  await call('POST', '/v1/public/presence',
    { session_id: 'tab-session-0001', page: '/home' });
  await call('POST', '/v1/public/presence',
    { session_id: 'tab-session-0002', page: '/home' });
  await call('POST', '/v1/public/presence',
    { session_id: 'tab-session-0003', page: '/home' });
  r = await call('GET', '/v1/admin/dashboard', null, admin);
  ck('dashboard online counts anonymous tabs',
    r.data.stats.online_now === 3
    && !('online_users' in r.data.stats)
    && !('online_guests' in r.data.stats),
    JSON.stringify(r.data.stats));
  ck('dashboard running = Oracle only, queued separate',
    r.data.stats.running === 1 && r.data.stats.queued === 1,
    `running=${r.data.stats.running} queued=${r.data.stats.queued}`);
  ck('dashboard pending = needs-attention sum',
    r.data.stats.pending_total
      === r.data.needs_attention.pending_total
    && r.data.stats.pending_total >= 1,
    JSON.stringify(r.data.needs_attention));
  r = await call('GET', '/v1/admin/presence', null, admin);
  ck('presence poll badge counts realtime',
    r.data.badge_counts
    && r.data.badge_counts.requests === r.data.alert_counts.requests
    && r.data.running === 1 && r.data.queued === 1,
    JSON.stringify({ b: r.data.badge_counts,
      run: r.data.running, q: r.data.queued }));
  await dbq(`UPDATE titles SET processing_status=NULL WHERE id=$1`,
    [released.id]);
  await dbq('DELETE FROM processing_jobs');

  // ---- IP bans (security) ----
  r = await call('GET', '/v1/admin/ip-bans', null, admin);
  ck('ip-bans list loads', r.status === 200
    && Array.isArray(r.data.items), JSON.stringify(r.data));

  // ---- API Keys catalog: OpenSubtitles/Oracle/IndexNow ----
  r = await call('GET', '/v1/admin/api-keys', null, admin);
  const catalogIds = (r.data.catalog || [])
    .map((c) => c.provider_key || c.provider);
  ck('catalog has opensubtitles/oracle/indexnow addable',
    ['opensubtitles', 'oracle', 'indexnow']
      .every((p) => catalogIds.includes(p))
    && (r.data.catalog || []).every((c) => c.addable !== false),
    catalogIds.join(','));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'open_subtitles',
      fields: { apiKey: 'os-test-key' } }, admin);
  ck('OpenSubtitles addable via alias',
    r.status === 200 && r.data.item?.provider_key === 'opensubtitles',
    JSON.stringify(r.data).slice(0, 200));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'oracle_worker',
      fields: { workerUrl: 'https://oracle.stub.example',
        workerToken: 'tok' } }, admin);
  ck('Oracle addable via alias',
    r.status === 200 && r.data.item?.provider_key === 'oracle',
    JSON.stringify(r.data).slice(0, 200));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'indexnow', fields: { apiKey: 'abc12345key' } },
    admin);
  ck('IndexNow addable, honest unchecked (no key file)',
    r.status === 200 && r.data.item?.status === 'unchecked',
    JSON.stringify(r.data.item || r.data).slice(0, 200));

  // ---- Discover: future/duplicate/In Library + IMDb auto ----
  await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', fields: { apiKey: 'tmdb-key',
      base_url: 'https://tmdb.stub.example/3' } }, admin);
  await call('POST', '/v1/admin/api-keys',
    { provider: 'omdb', fields: { apiKey: 'omdb-key',
      base_url: 'https://omdb.stub.example' } }, admin);
  r = await call('GET', '/v1/admin/discover', null, admin);
  const trending = r.data.rows?.['Trending Movies'] || [];
  ck('Discover Trending: no future, no duplicate, no in-library',
    !trending.some((t) => t.title === 'Future Hit')
    && trending.filter((t) => t.title === 'Released Hit').length === 1
    && !trending.some((t) => t.title === 'Manual Library Film'),
    JSON.stringify(trending.map((t) => t.title)));
  const allRowTitles = Object.values(r.data.rows || {})
    .flat().map((t) => t.title);
  ck('Discover rows cross-row duplicate-free',
    allRowTitles.filter((t) => t === 'Released Hit').length === 1,
    allRowTitles.join(','));
  r = await call('GET',
    '/v1/admin/discover?q=Manual%20Library%20Film', null, admin);
  // search stub returns [] for search/multi; detail path instead:
  r = await call('GET',
    '/v1/admin/discover/detail?tmdbId=102&type=movie', null, admin);
  ck('Discover detail IMDb rating auto from OMDb',
    r.data.item?.imdbRating === 8.4,
    JSON.stringify(r.data.item || {}).slice(0, 200));

  // ---- IMDb rating auto on title save ----
  r = await call('POST', '/v1/admin/titles',
    { title: 'IMDb Auto Film', type: 'movie', imdbId: 'tt9990000',
      releaseDate: '2024-02-02', publish: false }, admin);
  ck('title save IMDb rating auto',
    Number(r.data.item?.imdb_rating) === 7.7,
    JSON.stringify(r.data.item || r.data).slice(0, 200));

  // ---- media health: unchecked is not Healthy ----
  const [prov] = await dbq(`INSERT INTO media_providers
    (name,type,status) VALUES ('Unchecked Embed','embed','unchecked')
    RETURNING id`);
  await dbq(`INSERT INTO sources (title_id,kind,url,status,provider_id)
    VALUES ($1,'embed','https://embed.example/x','unchecked',$2)`,
    [released.id, prov.id]);
  r = await call('GET', '/v1/admin/media-providers', null, admin);
  const provItem = (r.data.items || [])
    .find((p) => p.id === prov.id) || {};
  ck('media health not Healthy when unchecked',
    provItem.health === 'Not checked yet' && provItem.score === null,
    JSON.stringify({ h: provItem.health, s: provItem.score }));

  // ---- anonymous requests poster/year ----
  r = await call('POST', '/v1/public/requests',
    { title: 'Wanted Film', type: 'movie', year: 2025,
      poster_url: 'https://img.example/wanted.jpg' });
  const reqId = r.data.item?.id;
  ck('request created with poster/year',
    !!reqId && r.data.item.poster_url?.includes('wanted.jpg')
    && Number(r.data.item.year) === 2025,
    JSON.stringify(r.data.item || r.data).slice(0, 200));
  r = await call('GET', '/v1/admin/requests', null, admin);
  const reqItem = (r.data.items || []).find((x) => x.id === reqId)
    || {};
  ck('admin anonymous request poster/year/count',
    !!reqItem.poster && Number(reqItem.year) === 2025
    && reqItem.requesters >= 1 && !('user_id' in reqItem),
    JSON.stringify({ p: reqItem.poster, y: reqItem.year }));
  ck('request badge count pending',
    r.data.badge_count === r.data.pending_count
    && r.data.badge_count >= 1);
  r = await call('POST', '/v1/admin/requests',
    { action: 'dismiss', id: reqId }, admin);
  ck('request dismiss ok', r.data.ok === true,
    JSON.stringify(r.data));

  // ---- search log: complete only ----
  await dbq('DELETE FROM search_misses');
  await call('GET', '/v1/public/search?q=par');
  await call('GET', '/v1/public/search?q=para');
  await call('GET', '/v1/public/search?q=parasite%20xyz');
  let misses = await dbq('SELECT normalized_query FROM search_misses');
  ck('partial keystrokes not logged yet', misses.length === 0,
    JSON.stringify(misses));
  await call('GET',
    '/v1/public/search?q=parasite%20xyz&complete=1');
  misses = await dbq('SELECT normalized_query FROM search_misses');
  ck('complete search logged once',
    misses.length === 1
    && misses[0].normalized_query === 'parasite xyz',
    JSON.stringify(misses));
  // legacy prefix rows hidden in admin list
  await dbq(`INSERT INTO search_misses
    (query,normalized_query,type,language,last_searched_at)
    VALUES ('par','par','','',now()),('para','para','','',now())`);
  r = await call('GET', '/v1/admin/requests', null, admin);
  ck('admin search misses hide prefixes',
    !(r.data.search_misses || [])
      .some((m) => ['par', 'para'].includes(m.normalized_query)),
    JSON.stringify((r.data.search_misses || [])
      .map((m) => m.normalized_query)));

  // ---- Site/SEO Terms default + honest status ----
  r = await call('GET', '/v1/admin/site-seo', null, admin);
  ck('Terms default filled',
    (r.data.pages?.terms || '').includes('Terms of Service')
    && r.data.pages_source?.terms === 'default',
    JSON.stringify(r.data.pages_source || {}));
  ck('IndexNow/GA honest (saved key unverified, no GA)',
    r.data.seo?.indexNow === 'unchecked'
    && r.data.seo?.analytics === 'not_connected'
    && !('sitemap' in r.data), // v1.0.27: no admin sitemap
    JSON.stringify({ i: r.data.seo?.indexNow,
      a: r.data.seo?.analytics, s: r.data.seo?.sitemap_status }));
  r = await call('GET', '/v1/public/legal/terms');
  ck('public Terms default filled',
    r.data.content.includes('Terms of Service')
    && r.data.source === 'default');
  r = await call('GET', '/v1/public/sitemap');
  ck('sitemap excludes unreleased, counts match',
    !(r.data.urls || []).some((u) =>
      (u.path || '').includes('future-with-source'))
    && r.data.counts.titles === r.data.titles.length,
    JSON.stringify(r.data.counts || {}));

  // ---- backup count + retention keeps 4 ----
  for (let i = 0; i < 6; i++)
    r = await call('POST', '/v1/admin/system/backup', {}, admin);
  const copies = await dbq('SELECT count(*)::int AS n FROM backups');
  ck('backup retention keeps 4', copies[0].n === 4,
    `copies=${copies[0].n}`);
  ck('backup counts match dump',
    r.data.counts?.titles >= 4
    && r.data.item?.titles_count === r.data.counts.titles
    && r.data.copies_count === 4,
    JSON.stringify({ c: r.data.counts?.titles,
      item: r.data.item?.titles_count,
      copies: r.data.copies_count }));

  console.log(`\nv118: ${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
