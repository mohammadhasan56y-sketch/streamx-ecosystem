// v1.0.15 API regression:
// 1 ROWS MAIN BLOCKER: 67-title seed — Hollywood/Bollywood/
//   Korean/Turkish/Bangla/Pakistani, genre and dub rows fill
//   from real metadata on Home, one card one home row (New
//   exempt), empty rows hidden, admin count = preview = public
//   count; Animation never in Home/New/hero, Animation page
//   rows+hero fill with animation only
// 2 Publish: series with 30 episodes publishes with queued
//   auto-post (external sends never block), explicit warnings
// 3 Metadata: country auto-map (IT->Italy, Other industry),
//   series genre Sci-Fi & Fantasy/Action & Adventure, age
//   PG-13->13+, OTT fold, dub row only from chosen dub,
//   episode ready count with title-level embed
// 4 Telegram: year, {link} never literal, one {url}, Watch on
//   StreamX inline button to detail page
// 5 Sitemap: ONE sitemap.xml with the new title; Site/SEO
//   Telegram field syncs with the public bot channel
// 6 Request search-miss rules
//   verbatim; request search does not pollute search misses
// 7 Badge/count truth: Missing excludes embed-covered series,
//   Trash count/expired, alerts = dashboard counts
// Run: node apps/api/tests/v115-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://stub';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';
delete process.env.TMDB_API_KEY;
delete process.env.OMDB_API_KEY;

const realFetch = fetch;
const tgSent = [];
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  if (u.includes('api.telegram.org')) {
    tgSent.push({ url: u,
      body: opts?.body ? JSON.parse(opts.body) : null });
    return { ok: true, status: 200,
      json: async () => ({ ok: true, result: {} }),
      text: async () => '{}',
      headers: { get: () => 'application/json' } };
  }
  if (u.includes('tmdb.stub.example')) {
    const body = u.includes('/tv/999')
      ? { id: 999, name: 'Italian Series', first_air_date: '2023-05-01',
          original_language: 'it',
          spoken_languages: [{ iso_639_1: 'it',
            english_name: 'Italian' }],
          genres: [{ name: 'Sci-Fi & Fantasy' },
            { name: 'Action & Adventure' }, { name: 'Drama' }],
          episode_run_time: [],
          last_episode_to_air: { runtime: 52 },
          production_countries: [{ iso_3166_1: 'IT',
            name: 'Italy' }],
          origin_country: ['IT'],
          content_ratings: { results: [
            { iso_3166_1: 'IT', rating: '14' }] },
          'watch/providers': { results: { BD: {
            flatrate: [{ provider_name: 'Amazon Prime Video' }],
            free: [{ provider_name: 'YouTube' }] } } },
          credits: { cast: [] }, images: { backdrops: [] },
          videos: { results: [] } }
      : { results: [] };
    return { ok: true, status: 200, json: async () => body,
      text: async () => JSON.stringify(body),
      headers: { get: () => 'application/json' } };
  }
  return { ok: false, status: 404, json: async () => ({}),
    text: async () => '{}',
    headers: { get: () => 'application/json' } };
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
  // Fresh schema seeds animation rows; v1.0.26 migration is
  // idempotent on it (run twice).
  const mig = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8');
  await db.exec(mig);
  await db.exec(mig);
  ck('migration v1.0.26 idempotent + animation rows seeded',
    (await db.query(`SELECT count(*)::int AS n FROM rows
      WHERE page='animation'`)).rows[0].n >= 10);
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
    let d = null; try { d = await r.json(); } catch { /* xml */ }
    return { status: r.status, data: d, headers: r.headers };
  };
  const dbq = async (sql, params) =>
    (await db.query(sql, params)).rows;

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);

  // ---------- 67-title seed ----------
  const GENRES = ['Action', 'Drama', 'Comedy', 'Crime', 'Romance',
    'Family', 'Horror', 'Science Fiction', 'Adventure'];
  let n = 0;
  const seed = async ({ type = 'movie', country, languages,
      genres, dub = [], ott = [], status = 'published',
      source = true, future = false }) => {
    n += 1;
    const title = `Seed ${n} ${country || ''} ${type}`;
    const rows = await dbq(
      `INSERT INTO titles (type,title,slug,release_date,country,
         languages,genres,dub_languages,ott_platforms,status,
         poster_url,banner_url,published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
         CASE WHEN $10='published' THEN now() ELSE NULL END)
       RETURNING id,title`,
      [type, title, `seed-${n}`,
       future ? '2099-01-01' : '2024-01-01', country,
       JSON.stringify(languages), JSON.stringify(genres),
       JSON.stringify(dub), JSON.stringify(ott), status,
       `https://img.example/${n}.jpg`,
       `https://img.example/${n}-bg.jpg`]);
    if (source)
      await db.query(
        `INSERT INTO sources (title_id,kind,url,status)
         VALUES ($1,'embed',$2,'unchecked')`,
        [rows[0].id, `https://embed.example/${n}`]);
    return rows[0];
  };
  const ottCycle = [['Netflix'], ['Prime Video'], [], ['Hoichoi']];
  for (let i = 0; i < 10; i++) await seed({ country: 'United States',
    languages: ['English'], genres: [GENRES[i % 9]],
    ott: ottCycle[i % 4] });
  for (let i = 0; i < 8; i++) await seed({ country: 'India',
    languages: ['Hindi'], genres: [GENRES[(i + 2) % 9]],
    ott: ottCycle[i % 4] });
  for (let i = 0; i < 6; i++) await seed({ country: 'South Korea',
    languages: ['Korean'], genres: [GENRES[(i + 1) % 9]],
    dub: i < 2 ? ['Bangla'] : [], ott: ottCycle[i % 4] });
  for (let i = 0; i < 6; i++) await seed({ type: 'series',
    country: 'Turkey', languages: ['Turkish'],
    genres: ['Drama', GENRES[i % 9]],
    dub: i < 2 ? ['Bangla'] : [], ott: ottCycle[i % 4] });
  for (let i = 0; i < 6; i++) await seed({ country: 'Bangladesh',
    languages: ['Bangla'], genres: [GENRES[(i + 3) % 9]],
    ott: ottCycle[i % 4] });
  for (let i = 0; i < 4; i++) await seed({ type: 'series',
    country: 'Bangladesh', languages: ['Bangla'],
    genres: ['Drama', 'Romance'], ott: ottCycle[i % 4] });
  for (let i = 0; i < 3; i++) await seed({ country: 'India',
    languages: ['Bangla'], genres: ['Drama'] });
  for (let i = 0; i < 4; i++) await seed({ type: 'series',
    country: 'Pakistan', languages: ['Urdu'],
    genres: ['Drama', 'Romance'] });
  for (let i = 0; i < 2; i++) await seed({ country: 'Pakistan',
    languages: ['Urdu'], genres: ['Action'] });
  for (let i = 0; i < 3; i++) await seed({ country: 'Italy',
    languages: ['Italian'],
    genres: [['Drama'], ['Romance'], ['Crime']][i] });
  for (let i = 0; i < 2; i++) await seed({ country: 'United States',
    languages: ['English'], genres: ['Action'], dub: ['Hindi'] });
  // animation 8
  for (let i = 0; i < 5; i++) await seed({ type: 'animation_movie',
    country: 'Japan', languages: ['Japanese'],
    genres: [['Family'], ['Comedy'], ['Action'], ['Adventure'],
      ['Family']][i],
    dub: i === 0 ? ['Bangla'] : i === 1 ? ['Hindi'] : [] });
  for (let i = 0; i < 3; i++) await seed({ type: 'animation_series',
    country: 'United States', languages: ['English'],
    genres: [['Comedy'], ['Family'], ['Action']][i],
    dub: i === 0 ? ['Bangla'] : [] });
  // upcoming 4 (3 home + 1 animation) + processing 1 = 67
  for (let i = 0; i < 3; i++) await seed({ country: 'United States',
    languages: ['English'], genres: ['Action'],
    status: 'upcoming', source: false, future: true });
  await seed({ type: 'animation_movie', country: 'Japan',
    languages: ['Japanese'], genres: ['Family'],
    status: 'upcoming', source: false, future: true });
  await seed({ type: 'series', country: 'Bangladesh',
    languages: ['Bangla'], genres: ['Drama'],
    status: 'processing', source: false });
  ck('seed is 67 titles', n === 67, String(n));
  // views: trending + BD top10 signal
  const someIds = (await dbq(
    `SELECT id FROM titles WHERE status='published'
       AND type IN ('movie','series') ORDER BY created_at
       LIMIT 12`)).map((x) => x.id);
  for (const [i, id] of someIds.entries())
    for (let v = 0; v < i + 1; v++)
      await db.query(
        `INSERT INTO views (title_id,country_code)
         VALUES ($1,'BD')`, [id]);

  // ---------- 1 rows ----------
  r = await call('GET', '/v1/public/home');
  const homeRows = r.data.rows || [];
  const bySlug = Object.fromEntries(homeRows.map((x) => [x.slug, x]));
  const mustFill = ['trending-now',
    'top-10-bangladesh', 'ott-platform', 'upcoming',
    'bangla-cinema', 'kolkata-bangla', 'bangla-natok',
    'hollywood', 'bollywood', 'korean', 'turkish',
    'pakistani-drama', 'pakistani-movies',
    'korean-bangla-dub', 'turkish-bangla-dub', 'hindi-dub',
    'action', 'drama', 'comedy', 'crime', 'romance', 'family',
    'horror', 'science-fiction', 'adventure'];
  const empty = mustFill.filter((s) =>
    !bySlug[s] || !(bySlug[s].titles || []).length);
  ck('home: country/genre/dub/top rows all fill (67 seed)',
    empty.length === 0, `empty: ${empty.join(',')}`);
  console.log('  home rows:', homeRows.map((x) =>
    `${x.slug}=${x.titles.length}`).join(' '));
  // New + Top 10 rank row exempt (neither claim nor lose):
  // Top 10 claiming emptied Trending when <=10 titles had
  // views; the rank row repeats titles like Netflix's.
  const nonNewIds = homeRows
    .filter((x) => x.slug !== 'new-on-streamx'
      && x.slug !== 'top-10-bangladesh')
    .flatMap((x) => x.titles.map((t) => t.id));
  // 67-title catalog (<120): one-card relaxed, same card in
  // multiple rows (owner v1.0.19, mirrors web rule).
  ck('catalog<120: multiple-row cards allowed',
    nonNewIds.length > new Set(nonNewIds).size);
  const animIds = new Set((await dbq(
    `SELECT id FROM titles WHERE type LIKE 'animation%'`))
    .map((x) => x.id));
  ck('animation never in home rows/hero/new',
    homeRows.every((x) => x.titles.every((t) =>
      !animIds.has(t.id)))
    && (r.data.hero || []).every((t) => !animIds.has(t.id)));
  ck('home count = visible titles, empty rows hidden',
    homeRows.every((x) => x.titles.length === Math.min(x.count, 50)
      && x.titles.length > 0));
  ck('italy (Other) fills genre, not a country row',
    homeRows.filter((x) => ['hollywood', 'bollywood', 'korean',
      'turkish', 'bangla-cinema'].includes(x.slug))
      .every((x) => x.titles.every((t) =>
        t.country !== 'Italy')));

  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  const adminBySlug = Object.fromEntries(
    r.data.items.map((x) => [x.slug, x]));
  ck('admin count = preview = public count per row',
    mustFill.every((s) => adminBySlug[s]
      && adminBySlug[s].count === (bySlug[s]?.count || 0)
      && adminBySlug[s].preview.length === Math.min(adminBySlug[s].count, 50)),
    mustFill.filter((s) => adminBySlug[s]?.count
      !== (bySlug[s]?.count || 0)).join(','));
  ck('placed/assigned truth kept (assigned >= visible)',
    mustFill.every((s) =>
      adminBySlug[s].assigned_count >= adminBySlug[s].count));

  r = await call('GET', '/v1/public/rows?page=animation');
  const animRows = r.data.rows || [];
  console.log('  animation rows:', animRows.map((x) =>
    `${x.slug}=${x.titles.length}`).join(' '));
  ck('animation page rows fill, animation only',
    animRows.length >= 5
    && animRows.every((x) => x.titles.every((t) =>
      animIds.has(t.id)))
    && !animRows.some((x) => x.slug === 'new-animation')
    && animRows.some((x) => x.slug === 'animation-movies')
    && animRows.some((x) => x.slug === 'animation-series'));
  ck('animation hero fills, animation only',
    (r.data.hero || []).length > 0
    && r.data.hero.every((t) => animIds.has(t.id)));
  r = await call('GET', '/v1/public/catalog?type=animation');
  ck('catalog animation carries rows+hero',
    (r.data.rows || []).length >= 5
    && (r.data.hero || []).length > 0);

  // ---------- 3 metadata via publish ----------
  const t0 = Date.now();
  r = await call('POST', '/v1/admin/titles', {
    title: 'Italian Job Series', type: 'series', publish: true,
    country: 'IT', languages: ['it'],
    genres: ['Sci-Fi & Fantasy', 'Action & Adventure'],
    age: 'PG-13', ott: ['Amazon Prime Video', 'Disney Plus'],
    releaseDate: '2023-05-01', sourceType: 'embed',
    link: 'https://embed.example/italian',
    episodes: Array.from({ length: 30 }, (_, i) => ({
      season: 1, episode: i + 1, status: 'no_source' })),
  }, cookie);
  const publishMs = Date.now() - t0;
  const ital = r.data.item;
  ck('publish series 30 eps: queued auto-post + warnings array',
    r.status === 201 && Array.isArray(r.data.warnings)
    && (r.data.auto_post?.queued === true
      || r.data.publish?.auto_post?.queued === true),
    JSON.stringify(r.data).slice(0, 300));
  console.log(`  publish ms (local PGlite): ${publishMs}`);
  ck('country IT->Italy, age PG-13->13+, genres folded, OTT folded',
    ital.country === 'Italy' && ital.age_rating === '13+'
    && ital.genres.includes('Science Fiction')
    && ital.genres.includes('Action')
    && ital.genres.includes('Adventure')
    && ital.ott_platforms.includes('Prime Video')
    && ital.ott_platforms.includes('Disney+')
    && ital.languages.includes('Italian'),
    JSON.stringify(ital));
  ck('industry Other for Italy', ital.industry === 'other');
  // episode ready count with title-level embed + Missing truth
  r = await call('GET', '/v1/admin/titles?tab=all&per_page=100',
    null, cookie);
  const italRow = r.data.items.find((x) => x.id === ital.id);
  ck('episode ready count 30/30 with embed template',
    italRow.episodes_ready === 30 && italRow.episodes_total === 30,
    JSON.stringify({ r: italRow.episodes_ready,
      t: italRow.episodes_total }));
  ck('Missing badge excludes embed-covered series',
    r.data.counts.missing === 0,
    JSON.stringify(r.data.counts));
  r = await call('GET', `/v1/public/title/${ital.sx_id}`);
  ck('public detail episodes ready + counts',
    r.data.episodes_ready === 30
    && r.data.episodes.every((e) => e.ready === true));

  // discover detail mapping (TMDB stub)
  await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'tmdb-secret-9999',
      base_url: 'https://tmdb.stub.example/3' }, cookie);
  r = await call('GET',
    '/v1/admin/discover/detail?tmdbId=999&type=series',
    null, cookie);
  const det = r.data.item || {};
  ck('discover series: Italy/SciFi/Action+Adventure/runtime/age/OTT',
    det.country === 'Italy' && det.runtime === 52
    && det.genres.includes('Science Fiction')
    && det.genres.includes('Action')
    && det.genres.includes('Adventure')
    && det.ageRating === '13+'
    && det.ott.includes('Prime Video')
    && det.languages.includes('Italian'),
    JSON.stringify(det).slice(0, 400));

  // ---------- 4 telegram ----------
  const { renderTemplate, autoPostNewTitle } =
    require(path.join(ROOT,
      'apps/api/src/services/autopost/autoPost.js'));
  const rendered = renderTemplate(
    '🎬 {title} ({year})\n▶️ {link}\n{url}',
    { title: 'X', release_date: new Date('2024-03-01'),
      sx_id: 'SX1001', slug: 'x', type: 'movie' });
  ck('telegram render: year + {link} not literal + one URL',
    rendered.includes('(2024)') && !rendered.includes('{link}')
    && (rendered.match(/https?:\/\//g) || []).length === 1,
    rendered);
  const { encryptValue } = require(path.join(ROOT,
    'apps/api/src/utils/crypto.js'));
  await db.query(
    `INSERT INTO api_keys (provider,label,fields_encrypted,masked,
       status) VALUES ('telegram','Telegram Public One',$1,$2,'ready')`,
    [JSON.stringify({ botToken: encryptValue('123:abc'),
        channel: encryptValue('@mystreamx') }),
     JSON.stringify({ channel: '@mystreamx' })]);
  tgSent.length = 0;
  const titleRow = (await dbq('SELECT * FROM titles WHERE id=$1',
    [ital.id]))[0];
  const results = await autoPostNewTitle(titleRow,
    { force: true });
  const tg = tgSent.find((x) => x.body?.reply_markup);
  ck('telegram post: Watch on StreamX button -> detail page',
    !!tg && tg.body.reply_markup.inline_keyboard[0][0].text
      .includes('Watch on StreamX')
    && /\/series\/italian-job-series-sx\d+/.test(
      tg.body.reply_markup.inline_keyboard[0][0].url)
    && results.some((x) => x.channel === 'telegram' && x.ok),
    JSON.stringify(tgSent).slice(0, 300));
  ck('telegram caption has year, no {link} literal',
    tgSent.some((x) => String(x.body?.caption || x.body?.text)
      .includes('(2023)'))
    && tgSent.every((x) => !String(x.body?.caption
      || x.body?.text || '').includes('{link}')));

  // ---------- 5 sitemap + telegram sync ----------
  r = await call('GET', '/v1/public/sitemap');
  ck('sitemap ONE file, new title included',
    Object.keys(r.data.parts).join() === 'sitemap.xml'
    && r.data.urls.some((u) => u.sx_id === ital.sx_id),
    JSON.stringify(r.data.parts));
  const xmlRes = await realFetch(`${base}/v1/public/sitemap.xml`);
  const xml = await xmlRes.text();
  ck('sitemap.xml endpoint serves canonical URL',
    xml.includes('<urlset') && xml.includes(ital.sx_id.toLowerCase()));
  r = await call('POST', '/v1/admin/site-seo',
    { action: 'site', site: { telegram: '@streamxnew' } }, cookie);
  ck('site-seo telegram save syncs bot channel',
    r.data.telegram === '@streamxnew'
    && r.data.telegram_instance?.id != null,
    JSON.stringify(r.data).slice(0, 300));
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  ck('site-seo telegram field reads synced value',
    r.data.site.telegram === '@streamxnew');
  r = await call('GET', '/v1/public/site-config');
  ck('public site-config telegram synced',
    r.data.site.telegram === '@streamxnew');

  // ---------- 6 request search misses ----------
  r = await call('GET',
    '/v1/public/search?q=zzznomatch&source=request');
  ck('request search does not pollute search misses',
    (await dbq(`SELECT count(*)::int AS n FROM search_misses
      WHERE normalized_query='zzznomatch'`))[0].n === 0);
  r = await call('GET', '/v1/public/search?q=zzznomatch2&complete=1');
  ck('normal search miss still recorded',
    (await dbq(`SELECT count(*)::int AS n FROM search_misses
      WHERE normalized_query='zzznomatch2'`))[0].n === 1);

  // ---------- 7 badges / trash ----------
  const trashMe = (await dbq(
    `SELECT id FROM titles WHERE status='published'
       AND type='movie' ORDER BY created_at LIMIT 1`))[0];
  await db.query(`UPDATE titles SET status='trash',
    trashed_at=now() - interval '40 days' WHERE id=$1`,
    [trashMe.id]);
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  const dash = r.data;
  r = await call('GET', '/v1/admin/alerts', null, cookie);
  ck('alerts = dashboard badge counts',
    r.data.alert_counts.requests
      === dash.alert_counts.requests
    && r.data.alert_counts.broken_source
      === dash.alert_counts.broken_source
    && r.data.alert_counts.comments
      === dash.alert_counts.comments);
  ck('trash count + expired truth',
    dash.counts.trash === 1 && dash.counts.trash_expired === 1,
    JSON.stringify({ t: dash.counts.trash,
      e: dash.counts.trash_expired }));
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('presence poll carries badge counts',
    r.data.alert_counts != null && r.data.counts != null
    && r.data.counts.trash === 1);

  console.log(`\n${pass} pass / ${fail} fail`);
  srv.close();
  await db.close();
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
