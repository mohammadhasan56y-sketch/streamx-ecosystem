// v1.0.7 API regression: watch-source persist + template fill,
// publish-without-source honesty, one status truth (library counts /
// dashboard / public playable), dashboard dedupe + Oracle single
// source, rows preview titles + hero auto-fill, domain/backup honesty,
// public detail fields, auto-post/users/premium guards.
// Run: node apps/api/tests/v107-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'c'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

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
    origin: 'https://streamx-admin-testing.vercel.app', 'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };
  const future = `${new Date().getFullYear() + 2}-01-15`;

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  r = await call('POST', '/v1/admin/media-providers', {
    action: 'create', type: 'embed', name: 'MyEmbed',
    movieTemplate: 'https://embed.example/movie/{tmdb_id}',
    episodeTemplate: 'https://embed.example/tv/{tmdb}/{season}/{episode}',
  }, cookie);
  ck('embed provider create', r.status === 201, JSON.stringify(r.data));

  // 1a. Publish with raw template link: placeholders filled + persisted
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Alpha Movie', releaseDate: '2020-01-01',
    runtime: 100, story: 'A.', poster: 'https://img.example/a.jpg',
    tmdbId: 111, imdbId: 'tt0000111', languages: ['English'],
    genres: ['Drama'], country: 'US', age: '13+',
    cast: [{ name: 'Actor One' }], screenshots: ['https://img.example/s1.jpg'],
    trailer: 'https://www.youtube.com/watch?v=alpha',
    sourceType: 'embed', provider: 'MyEmbed',
    source: { link: 'https://embed.example/movie/{tmdb_id}?x={id}&i={imdb_id}' },
    publish: true,
  }, cookie);
  const alpha = r.data?.item;
  ck('publish with source = published/ready/source_saved',
    r.status === 201 && alpha?.status === 'published'
    && alpha.effective_status === 'ready' && alpha.has_source === true
    && alpha.source_saved === true, JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/titles/${alpha.id}`, null, cookie);
  ck('template placeholders all replaced in saved source',
    r.data?.item?.source?.link
      === 'https://embed.example/movie/111?x=111&i=tt0000111',
    r.data?.item?.source?.link);

  // 1b. Publish series, provider only (no link): template generates it
  r = await call('POST', '/v1/admin/titles', {
    type: 'Series', title: 'Beta Series', releaseDate: '2021-01-01',
    story: 'B.', poster: 'https://img.example/b.jpg', tmdbId: 222,
    languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
    episodes: [{ season: 1, episode: 1, status: 'ready' },
      { season: 1, episode: 2, status: 'no-source' }],
    sourceType: 'embed', provider: 'MyEmbed', source: { link: '' },
    publish: true,
  }, cookie);
  const beta = r.data?.item;
  ck('provider-template source generated on publish',
    beta?.status === 'published' && beta.has_source === true,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/titles/${beta.id}`, null, cookie);
  ck('episode template filled with season/episode',
    r.data?.item?.source?.link === 'https://embed.example/tv/222/1/1',
    r.data?.item?.source?.link);

  // 1c. Publish without source (past) -> Draft, never Ready
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Gamma NoSource', releaseDate: '2019-01-01',
    runtime: 90, story: 'G.', poster: 'https://img.example/g.jpg',
    languages: ['Bangla'], genres: ['Drama'], country: 'BD', age: '7+',
    sourceType: 'none', source: { link: '' }, publish: true,
  }, cookie);
  const gamma = r.data?.item;
  ck('publish no source (past) = draft + warning',
    gamma?.status === 'draft' && gamma.has_source === false
    && /No watch source/.test(r.data?.warning || ''),
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/public/title/${gamma.sxId}`);
  ck('draft no-source not public', r.status === 404);
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('catalog excludes draft no-source',
    !(r.data.titles || []).some((t) => t.title === 'Gamma NoSource'));

  // 1d. Publish without source (future) -> Upcoming / Coming Soon
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Delta Future', releaseDate: future,
    story: 'D.', poster: 'https://img.example/d.jpg',
    languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
    sourceType: 'none', publish: true,
  }, cookie);
  const delta = r.data?.item;
  ck('publish no source (future) = upcoming',
    delta?.status === 'upcoming' && delta.has_source === false,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/public/title/${delta.sxId}`);
  ck('upcoming detail coming_soon, not playable',
    r.status === 200 && r.data.playable === false
    && r.data.coming_soon === true && r.data.has_source === false);
  r = await call('GET', '/v1/public/catalog?type=upcoming');
  ck('catalog upcoming lists it unplayable',
    (r.data.titles || []).some((t) => t.title === 'Delta Future'
      && t.playable === false && t.coming_soon === true));

  // 1e. Unresolved placeholder link is not saved as a fake source
  r = await call('POST', '/v1/admin/titles', {
    type: 'Movie', title: 'Eta Placeholder', releaseDate: '2018-01-01',
    runtime: 80, story: 'E.', poster: 'https://img.example/e.jpg',
    languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
    sourceType: 'embed', provider: 'MyEmbed',
    source: { link: 'https://embed.example/movie/{tmdb_id}' }, publish: true,
  }, cookie);
  ck('unresolved placeholder -> draft + warning, no fake source',
    r.data?.item?.status === 'draft' && r.data.item.has_source === false
    && /placeholder/.test(r.data?.warning || ''),
    JSON.stringify(r.data).slice(0, 300));

  // 2. Legacy published rows: no-source / broken / old-broken+new-ready
  const legacy = async (title, slug) => (await db.query(
    `INSERT INTO titles (type,title,slug,release_date,status,published_at,
       cast_members,screenshots,trailer_url,poster_url)
     VALUES ('movie',$1,$2,'2017-01-01','published',now(),
       '[{"name":"Legacy Actor"}]'::jsonb,'["https://img.example/ls.jpg"]'::jsonb,
       'https://www.youtube.com/watch?v=legacy','https://img.example/l.jpg')
     RETURNING id,sx_id`, [title, slug])).rows[0];
  const eps = await legacy('Epsilon Legacy', 'epsilon-legacy');
  const zeta = await legacy('Zeta Broken', 'zeta-broken');
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/zeta','broken')`, [zeta.id]);
  const theta = await legacy('Theta Recovered', 'theta-recovered');
  await db.query(`INSERT INTO sources (title_id,kind,url,status,created_at)
    VALUES ($1,'embed','https://embed.example/old','broken',now()-interval '1 day'),
           ($1,'embed','https://embed.example/new','unchecked',now())`, [theta.id]);

  r = await call('GET', '/v1/admin/titles?per_page=100', null, cookie);
  const byTitle = Object.fromEntries((r.data.items || []).map((t) => [t.title, t]));
  ck('library badge: legacy no-source is no-source, not ready',
    byTitle['Epsilon Legacy']?.status === 'no-source'
    && byTitle['Epsilon Legacy'].playable === false);
  ck('library badge: broken / recovered / ready',
    byTitle['Zeta Broken']?.status === 'broken'
    && byTitle['Theta Recovered']?.status === 'ready'
    && byTitle['Alpha Movie']?.status === 'ready'
    && byTitle['Delta Future']?.status === 'upcoming'
    && byTitle['Gamma NoSource']?.status === 'draft',
    JSON.stringify(Object.fromEntries(Object.entries(byTitle)
      .map(([k, v]) => [k, v.status]))));
  const counts = r.data.counts || {};
  for (const tab of ['draft', 'broken', 'missing', 'no_source', 'upcoming', 'ready']) {
    const tr = await call('GET', `/v1/admin/titles?tab=${tab}&per_page=100`, null, cookie);
    ck(`tab ${tab} total matches count`,
      tr.data.total === counts[tab] && (tr.data.items || []).length === counts[tab],
      `total=${tr.data.total} count=${counts[tab]}`);
  }
  // v1.0.8 unified no_source: draft/published without a playable
  // source (Gamma + Eta drafts + Epsilon legacy) = 3, same number
  // on dashboard and library.
  // v1.0.15: Beta's title-level embed covers its episodes
  // (play endpoint serves it per episode) -> not Missing.
  ck('counts: broken=1 missing=0 no_source=3',
    counts.broken === 1 && counts.missing === 0 && counts.no_source === 3,
    JSON.stringify(counts));

  // public catalog/detail playable truth + detail fields (7)
  r = await call('GET', '/v1/public/catalog?type=movie&limit=50');
  const pub = Object.fromEntries((r.data.titles || []).map((t) => [t.title, t]));
  // v1.0.10: broken title is excluded from public catalog
  // entirely (never shown as Coming Soon).
  ck('public catalog playable flags',
    pub['Alpha Movie']?.playable === true
    && pub['Epsilon Legacy']?.playable === false
    && pub['Epsilon Legacy']?.effective_status === 'no-source'
    && pub['Zeta Broken'] === undefined);
  r = await call('GET', `/v1/public/title/${eps.sx_id}`);
  ck('detail fields: cast/trailer/screenshots/canonical/has_source',
    r.data?.cast?.[0]?.name === 'Legacy Actor'
    && r.data.trailer.includes('youtube')
    && r.data.screenshots.length === 1
    && r.data.canonical_slug === `epsilon-legacy-${eps.sx_id.toLowerCase()}`
    && r.data.has_source === false && r.data.playable === false,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/public/title/${alpha.sxId}`);
  ck('detail playable title fields',
    r.data?.has_source === true && r.data.playable === true
    && r.data.cast?.[0]?.name === 'Actor One'
    && r.data.screenshots.length === 1 && !!r.data.canonical_slug);

  // 3. Dashboard counts + dedupe + oracle single source
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  const dash = r.data;
  // v1.0.8 audit: Total = Catalog total = Library All (non-trash);
  // Ready is its own number.
  ck('dashboard total_titles = catalog total = library all (8), ready=3',
    dash.stats?.total_titles === 8 && dash.catalog?.total === 8
    && dash.stats?.ready_titles === 3
    && dash.catalog.movies + dash.catalog.series
      + dash.catalog.animation === 8,
    JSON.stringify({ stats: dash.stats, catalog: dash.catalog }));
  ck('dashboard attention matches library truth',
    dash.needs_attention?.broken_source === 1
    && dash.needs_attention?.draft_processing === counts.draft_processing,
    JSON.stringify(dash.needs_attention));
  const act = dash.recent_activity || [];
  const actKeys = act.map((a) => `${a.kind}|${a.text}|${a.at}`);
  ck('dashboard activity deduped (no exact repeats, audit shadows gone)',
    new Set(actKeys).size === actKeys.length
    && act.filter((a) => a.text === 'Title added').length <= 7
    && act.length <= 7,
    JSON.stringify(act.map((a) => a.text)));
  ck('oracle not_connected on dashboard',
    dash.oracle?.status === 'not_connected'
    && dash.storage_worker?.status === 'not_connected'
    && dash.health?.worker === 'not_connected');
  r = await call('GET', '/v1/admin/system', null, cookie);
  const sysOracle = (r.data.services || []).find((x) => x.name === 'Oracle worker');
  ck('oracle same value dashboard vs system',
    sysOracle?.status === dash.oracle.status
    && r.data.oracle?.status === dash.oracle.status);
  await db.query(`INSERT INTO api_keys (provider,status) VALUES ('oracle','ready')`);
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  const dash2 = r.data;
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('oracle ready same value after key saved',
    dash2.oracle?.status === 'ready'
    && (r.data.services || []).find((x) => x.name === 'Oracle worker')?.status === 'ready');

  // 4. Rows preview titles + hero auto-fill
  await db.query(`INSERT INTO title_rows (title_id,row_id)
    SELECT t.id, r.id FROM titles t, rows r
    WHERE t.title IN ('Alpha Movie','Beta Series') AND r.slug='hollywood'
    ON CONFLICT DO NOTHING`);
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  const newRow = (r.data.items || []).find((x) => x.slug === 'hollywood');
  ck('rows preview returns actual titles matching count; no New row',
    !(r.data.items || []).some((x) => x.slug === 'new-on-streamx')
    && newRow?.count >= 2 && newRow.titles?.length === newRow.count
    && newRow.titles.some((t) => t.title === 'Alpha Movie' && t.playable === true)
    && newRow.titles.some((t) => t.title === 'Beta Series'),
    JSON.stringify(newRow).slice(0, 300));
  ck('hero auto-fill: recent playable only, max 5',
    r.data.hero?.home?.auto === true
    && r.data.hero.home.slides.length === 3
    && r.data.hero.home.slide_titles.every((t) => t.playable),
    JSON.stringify(r.data.hero?.home));
  r = await call('GET', '/v1/public/home');
  ck('public home hero auto-filled playable',
    r.data.hero_auto === true && r.data.hero.length === 3
    && r.data.hero.every((t) => t.playable === true)
    && (r.data.coming_soon || []).some((t) => t.title === 'Delta Future'));
  await db.query(`UPDATE titles SET hero=true WHERE title='Theta Recovered'`);
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  ck('hero flag beats auto-fill',
    r.data.hero?.home?.source === 'hero_flag'
    && r.data.hero.home.slide_titles?.[0]?.title === 'Theta Recovered',
    JSON.stringify(r.data.hero?.home));

  // 5. Site/SEO domain honesty (testing origin)
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  // v1.0.27 owner: no address management in admin Site/SEO.
  ck('site-seo domain_connected false / testing, never live, no addresses',
    r.data.domain_connected === false && r.data.environment === 'testing'
    && r.data.live === false && !('addresses' in r.data)
    && !('sitemap' in r.data),
    JSON.stringify(Object.keys(r.data)));

  // 6. Backup honesty: actual copies count, no private-R2 claim
  r = await call('POST', '/v1/admin/system', { action: 'backup-now' }, cookie);
  ck('backup without R2 not_connected', r.data?.r2?.status === 'not_connected');
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('system copies_count actual (1) + label + destination honest',
    r.data.copies_count === 1 && r.data.copies_label === 'Latest 1 copy'
    && r.data.backupDestination === 'not_connected'
    && !/Private R2/.test(r.data.backup_destination_label || '')
    && /R2 not connected/.test(r.data.copies?.[0]?.storage_label || ''),
    JSON.stringify({ c: r.data.copies_count, l: r.data.copies_label,
      d: r.data.backup_destination_label }));

  // 8a. Auto-post guards: failed key is not connected
  await db.query(`INSERT INTO api_keys (provider,status) VALUES ('telegram','failed')`);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('auto-post failed key = not connected',
    r.data.channels_connected?.telegram === false);
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'test-post', channel: 'telegram' }, cookie);
  ck('auto-post test blocked when not connected',
    r.status === 501 && r.data.code === 'not_connected');
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'channel-toggle', channel: 'telegram', on: true }, cookie);
  ck('auto-post channel on blocked when not connected',
    r.status === 409 && r.data.code === 'not_connected');

  // Edit flow: removing source demotes; re-adding via template restores
  const editBody = { id: alpha.id, type: 'Movie', title: 'Alpha Movie',
    releaseDate: '2020-01-01', runtime: 100, story: 'A.',
    poster: 'https://img.example/a.jpg', tmdbId: 111,
    languages: ['English'], genres: ['Drama'], country: 'US', age: '13+',
    publish: true };
  r = await call('POST', '/v1/admin/titles',
    { ...editBody, sourceType: 'none', source: { link: '' } }, cookie);
  ck('edit remove source + publish = draft/no-source',
    r.data?.item?.status === 'draft' && r.data.item.has_source === false,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('POST', '/v1/admin/titles',
    { ...editBody, sourceType: 'embed', provider: 'MyEmbed', source: { link: '' } },
    cookie);
  ck('edit re-add source via provider template = published/ready',
    r.data?.item?.status === 'published' && r.data.item.has_source === true,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', `/v1/admin/titles/${alpha.id}`, null, cookie);
  ck('edit source persisted from template',
    r.data?.item?.source?.link === 'https://embed.example/movie/111',
    r.data?.item?.source?.link);

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
