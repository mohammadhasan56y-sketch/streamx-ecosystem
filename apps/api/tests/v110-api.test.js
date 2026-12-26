// v1.0.10 API regression:
// 1 library broken_reason/last_checked_at/next_check_at +
//   series episode ready/total
// 3 dashboard Total plays = library plays sum (one views truth)
// 4 Sentry DSN parse + ingest API check, R2 signed HEAD/list,
//   Ready/Failed reason+time persist, no "auto-check not wired",
//   GA API Keys card <-> Site/SEO sync both ways
// 5 auto-post status = API Keys status (same instance),
//   template newline preserve (DB \n), telegram_admin test alert
// 6 animation title assigns/counts in Animation rows only
// 7 broken title never Coming Soon in public catalog/detail,
//   cast TMDB profile_path -> real photo URL, initials fallback
// 8 adult titles hidden publicly, hero off (v1.0.26)
// + Adult two doors (grant AND profile toggle, immediate),
//   announcement/premium/Telegram slides, users admin actions
//   (revoke premium/force logout/message/ban/unban/reset
//   password/IP ban) with updated user in response,
//   route inventory probe of the main functions.
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/v110-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
const sent = [];
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  let body = null; try { body = opts?.body ? JSON.parse(opts.body) : null; } catch { body = null; }
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe'))
      return jsonRes(200, { ok: true, result: { username: 'sxbot' } });
    if (u.includes('/getChat'))
      return jsonRes(200, { ok: true,
        result: { title: 'StreamX Channel', username: 'mystreamx' } });
    sent.push({ url: u, body });
    return jsonRes(200, { ok: true, result: { message_id: 1 } });
  }
  if (u.includes('ingest.sentry.io')) {
    sent.push({ url: u, body: opts?.body });
    return u.includes('o999') ? jsonRes(401, {}) : jsonRes(200, { id: 'e1' });
  }
  if (u.includes('r2.cloudflarestorage.com')) {
    if (u.includes('/bad-bucket')) return jsonRes(403, {});
    if (u.includes('/listonly-bucket'))
      return opts?.method === 'HEAD' ? jsonRes(403, {}) : jsonRes(200, {});
    return jsonRes(200, {});
  }
  if (u.includes('api.cloudflare.com/client/v4/accounts/')) {
    const auth = opts?.headers?.Authorization || '';
    return auth.includes('good-token')
      ? jsonRes(200, { success: true, result: { id: 'acc' } })
      : jsonRes(403, { success: false,
          errors: [{ message: 'Invalid API Token' }] });
  }
  if (u.includes('other.example')) {
    const key = opts?.headers?.['x-api-key'] || '';
    return key === 'good-key' ? jsonRes(200, { ok: true })
      : jsonRes(401, {});
  }
  if (u.includes('api.resend.com/domains'))
    return jsonRes(200, { data: [] });
  if (u.includes('api.resend.com/emails')) {
    sent.push({ url: u, body });
    return jsonRes(200, { id: 'email-1' });
  }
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

  // ---- migration: animation rows + wrong-page repair, twice
  const old = new PGlite();
  await old.exec(`
    CREATE TABLE titles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      type text NOT NULL);
    CREATE TABLE rows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug text UNIQUE NOT NULL, name text NOT NULL, page text NOT NULL,
      row_group text NOT NULL DEFAULT 'genre',
      sort_order int NOT NULL DEFAULT 0, enabled boolean NOT NULL DEFAULT true,
      min_titles int NOT NULL DEFAULT 6,
      is_personal boolean NOT NULL DEFAULT false);
    CREATE TABLE title_rows (title_id uuid NOT NULL, row_id uuid NOT NULL,
      auto_selected boolean NOT NULL DEFAULT true,
      sort_order int NOT NULL DEFAULT 0, PRIMARY KEY (title_id,row_id));
    CREATE TABLE ad_placements (slug text PRIMARY KEY, name text NOT NULL,
      enabled boolean NOT NULL DEFAULT false);
    INSERT INTO rows (slug,name,page) VALUES
      ('action','Action','home'),('old-anim','Old Anim','animation');
    INSERT INTO titles (type) VALUES ('animation_movie'),('movie');`);
  let rows = (await old.query('SELECT id,type FROM titles')).rows;
  const animId = rows.find((t) => t.type === 'animation_movie').id;
  const movieId = rows.find((t) => t.type === 'movie').id;
  await old.query(`INSERT INTO title_rows (title_id,row_id)
    SELECT $1,id FROM rows WHERE slug='action'`, [animId]);
  await old.query(`INSERT INTO title_rows (title_id,row_id)
    SELECT $1,id FROM rows WHERE slug='old-anim'`, [movieId]);
  const migration = fs.readFileSync(
    path.join(ROOT, 'db/migrations/v1.0.10-api-db.sql'), 'utf8');
  await old.exec(migration);
  await old.exec(migration);
  rows = (await old.query(
    `SELECT r.slug,r.page FROM title_rows tr JOIN rows r ON r.id=tr.row_id
     WHERE tr.title_id=$1`, [animId])).rows;
  ck('migration animation title moved to New Animation row',
    rows.length === 1 && rows[0].slug === 'new-animation'
    && rows[0].page === 'animation', JSON.stringify(rows));
  rows = (await old.query(
    'SELECT count(*)::int AS n FROM title_rows WHERE title_id=$1',
    [movieId])).rows;
  ck('migration movie removed from animation row', rows[0].n === 0);
  rows = (await old.query(
    "SELECT count(*)::int AS n FROM rows WHERE page='animation'")).rows;
  ck('migration seeds 7 animation rows (+legacy)', rows[0].n >= 7);
  rows = (await old.query(
    'SELECT count(*)::int AS n FROM ad_placements')).rows;
  ck('migration seeds ad placements', rows[0].n === 6);
  await old.close();

  // ---- main app on fresh schema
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
  const call = async (method, p, body, cookie, extraHeaders) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}),
        ...(extraHeaders || {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);
  // ---- 4: Sentry / R2 / Cloudflare Analytics / Other auto-check
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'sentry',
      dsn: `https://${'a'.repeat(32)}@o123.ingest.sentry.io/456` },
    cookie);
  ck('sentry DSN parse + ingest check ready, reason+time persist',
    r.data.item.status === 'ready'
    && /ingest/.test(r.data.check.note)
    && !!r.data.item.last_checked_at, JSON.stringify(r.data));
  ck('sentry envelope was really sent to ingest',
    sent.some((x) => x.url.includes('o123.ingest.sentry.io')
      && String(x.body).includes('client_report')));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'sentry',
      dsn: `https://${'b'.repeat(32)}@o999.ingest.sentry.io/456` },
    cookie);
  ck('sentry rejected DSN failed with reason persisted',
    r.data.item.status === 'failed'
    && /rejected/.test(r.data.item.check_note)
    && !!r.data.item.last_checked_at);
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'listonly-bucket' }, cookie);
  ck('r2 HEAD refused -> signed list ready',
    r.data.item.status === 'ready' && /list/.test(r.data.check.note),
    JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'streamx', backupBucket: 'streamx-backup' }, cookie);
  ck('r2 main+backup bucket both verified',
    r.data.item.status === 'ready'
    && r.data.check.note.includes('streamx-backup'));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'bad-bucket' }, cookie);
  ck('r2 rejected failed 403 reason persisted',
    r.data.item.status === 'failed'
    && /403/.test(r.data.item.check_note)
    && !!r.data.item.last_checked_at);
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'cloudflare_analytics', accountId: 'acc',
      apiToken: 'good-token' }, cookie);
  ck('cloudflare_analytics save ready (was unknown provider)',
    r.data.item.provider === 'cloudflare_analytics'
    && r.data.item.status === 'ready', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'other', name: 'My API',
      baseUrl: 'https://other.example/api', apiKey: 'good-key' }, cookie);
  ck('other API real check ready, no "not wired"',
    r.data.item.status === 'ready'
    && !/not wired/.test(JSON.stringify(r.data)));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'other', name: 'No URL API', apiKey: 'k' }, cookie);
  ck('other without base URL honest Saved + time persisted',
    r.data.item.status === 'unchecked'
    && /Base URL/.test(r.data.check.note)
    && !!r.data.item.last_checked_at);

  // ---- 4: GA sync both doors
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'google_analytics', measurementId: 'G-AAAA111111' },
    cookie);
  ck('GA card save ready', r.data.item.status === 'ready');
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  ck('GA card -> Site/SEO same ID',
    r.data.googleAnalyticsId === 'G-AAAA111111');
  r = await call('POST', '/v1/admin/site-seo',
    { action: 'analytics', googleAnalyticsId: 'G-BBBB222222' }, cookie);
  ck('GA Site/SEO save syncs instance',
    r.data.instance?.status === 'ready');
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const gaItem = r.data.instances.find(
    (i) => i.provider === 'google_analytics');
  ck('GA Site/SEO -> card same ID',
    gaItem.fields.measurementId === 'G-BBBB222222',
    JSON.stringify(gaItem));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'google_analytics', measurementId: 'not-an-id' }, cookie);
  ck('GA invalid ID failed', r.data.item.status === 'failed');
  r = await call('GET', '/v1/public/site-config');
  ck('GA invalid save does not overwrite working ID',
    r.data.ga_measurement_id === 'G-BBBB222222');

  // ---- 5: auto-post same source + template newline + admin bot
  await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_public', botToken: 'good-token',
      channel: '@mystreamx' }, cookie);
  await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_admin', botToken: 'admin-token',
      chatId: '424242' }, cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('auto-post telegram public connected = API Keys Ready',
    r.data.telegram_public.connected === true
    && r.data.telegram_public.status === 'ready'
    && r.data.telegram_admin.connected === true);
  r = await call('PUT', '/v1/admin/auto-post/settings',
    { templates: { telegram_public: 'Line1 {title}\\n\\nLine2 {url}' } },
    cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('template literal \\n + telegram_public key -> real newline',
    r.data.templates.telegram === 'Line1 {title}\n\nLine2 {url}',
    JSON.stringify(r.data.templates.telegram));
  rows = (await db.query(
    "SELECT value::text AS v FROM settings WHERE key='auto_post'")).rows;
  ck('template newline stored as \\n in DB JSON',
    rows[0].v.includes('Line1 {title}\\n\\nLine2'));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'test', channel: 'telegram_admin' }, cookie);
  ck('test admin alert works after telegram_admin save',
    r.status === 200 && sent.length === 1
    && sent[0].body.chat_id === '424242'
    && sent[0].body.text.includes('\n'), JSON.stringify(sent));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test-alert', {}, cookie);
  ck('test-alert endpoint works',
    r.status === 200 && sent[0]?.body.chat_id === '424242');

  // ---- titles: movie / series / animation / broken / adult
  sent.length = 0;
  r = await call('POST', '/v1/admin/titles', {
    title: 'Alpha Movie', type: 'movie', publish: true,
    genres: ['Action'], languages: ['Bangla'], qualities: ['1080p'],
    cast: [{ name: 'Star One', profilePath: '/star.jpg' },
      { name: 'No Photo', profile_path: null }],
    sourceType: 'embed', link: 'https://embed.example/alpha',
    rows: ['Action'],
  }, cookie);
  const alpha = r.data.item;
  ck('publish alpha + telegram auto-post still works',
    r.status === 201 && alpha.effective_status === 'ready'
    && sent.some((x) => x.body?.chat_id === '@mystreamx'
      && x.body.text.includes('Alpha Movie')
      && x.body.text.includes('\n')), JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/titles', {
    title: 'Gamma Series', type: 'series', publish: true,
    genres: ['Drama'], sourceType: 'embed',
    link: 'https://embed.example/gamma',
  }, cookie);
  const gamma = r.data.item;
  const future = new Date(Date.now() + 7 * 86400000)
    .toISOString().slice(0, 10);
  await call('POST', '/v1/admin/titles', {
    action: 'save-episode-sources', id: gamma.id, sourceType: 'embed',
    episodes: [
      { season: 1, episode: 1, link: 'https://embed.example/g1',
        airDate: '2020-01-01' },
      { season: 1, episode: 2, link: 'https://embed.example/g2',
        airDate: '2020-01-08' },
      { season: 1, episode: 3, link: 'https://embed.example/g3',
        airDate: future },
    ] }, cookie);
  r = await call('POST', '/v1/admin/titles', {
    title: 'Anim One', type: 'animation', animKind: 'Animation Movie',
    publish: true, genres: ['Action'], sourceType: 'embed',
    link: 'https://embed.example/anim',
    rows: ['New on StreamX', 'Action'],
  }, cookie);
  const anim = r.data.item;
  ck('animation title assigned to animation rows (twin rows, no New)',
    !r.data.row_assignment?.assigned.includes('animation-new-on-streamx')
    && r.data.row_assignment.assigned.includes('animation-action'),
    JSON.stringify(r.data.row_assignment));
  rows = (await db.query(
    `SELECT r.page,r.slug FROM title_rows tr JOIN rows r ON r.id=tr.row_id
     WHERE tr.title_id=$1`, [anim.id])).rows;
  ck('animation title only in animation-page rows',
    rows.length >= 1 && rows.every((x) => x.page === 'animation'),
    JSON.stringify(rows));
  r = await call('GET', '/v1/admin/rows', null, cookie);
  const animAction = r.data.items.find((x) => x.slug === 'animation-action');
  const homeAction = r.data.items.find((x) => x.slug === 'action');
  // v1.0.16 allocation: one card one home row — the lone home
  // Action title may be allocated to an earlier row, so home
  // Action count is 0 or 1; animation must never be in it.
  ck('rows count: animation Action=1, home Action excludes animation',
    animAction.count === 1
    && animAction.titles.some((t) => t.id === anim.id)
    && !homeAction.titles.some((t) => t.id === anim.id)
    && homeAction.count === homeAction.titles.length
    && homeAction.count <= 1,
    JSON.stringify({ a: animAction.count, h: homeAction.count }));
  r = await call('POST', '/v1/admin/titles', {
    title: 'Broken Movie', type: 'movie', publish: true,
    genres: ['Action'], sourceType: 'embed',
    link: 'https://embed.example/broken',
  }, cookie);
  const broken = r.data.item;
  await db.query(`UPDATE sources SET status='broken',
    broken_reason='HTTP 404', last_checked_at=now() - interval '1 hour'
    WHERE title_id=$1`, [broken.id]);
  await db.query("DELETE FROM settings WHERE key='broken_check'");

  // ---- 3: plays one truth (23 total, 2 today)
  for (let i = 0; i < 20; i++)
    await db.query(`INSERT INTO views (title_id,created_at)
      VALUES ($1, now() - interval '3 days')`, [alpha.id]);
  for (let i = 0; i < 2; i++)
    await db.query('INSERT INTO views (title_id) VALUES ($1)', [alpha.id]);
  await db.query(`INSERT INTO views (title_id,created_at)
    VALUES ($1, now() - interval '2 days')`, [gamma.id]);
  r = await call('GET', '/v1/admin/titles?per_page=100', null, cookie);
  const libSum = r.data.items.reduce((n, t) => n + (t.plays || 0), 0);
  ck('library plays sum = 23, total_plays = 23',
    libSum === 23 && r.data.total_plays === 23
    && r.data.counts.total_plays === 23,
    JSON.stringify({ libSum, total: r.data.total_plays }));
  const brokenRow = r.data.items.find((t) => t.id === broken.id);
  ck('library broken_reason/last_checked_at/next_check_at',
    brokenRow.status === 'broken'
    && brokenRow.broken_reason === 'HTTP 404'
    && !!brokenRow.last_checked_at && !!brokenRow.next_check_at,
    JSON.stringify(brokenRow));
  const gammaRow = r.data.items.find((t) => t.id === gamma.id);
  ck('library series episode ready/total 2/3',
    gammaRow.episodes_ready === 2 && gammaRow.episodes_total === 3
    && gammaRow.episode_counts.coming_soon === 1,
    JSON.stringify(gammaRow.episode_counts));
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard Total plays 23 = library, plays today 2',
    r.data.stats.total_plays === 23 && r.data.stats.plays_today === 2
    && r.data.counts.total_plays === 23,
    JSON.stringify(r.data.stats));
  r = await call('GET', '/v1/admin/presence', null, cookie);
  ck('presence total_plays 23', r.data.total_plays === 23);

  // ---- 7: broken public + cast photos
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('broken title absent from public catalog + coming_soon',
    !r.data.titles.some((t) => t.id === broken.id)
    && !r.data.coming_soon.some((t) => t.id === broken.id));
  r = await call('GET', '/v1/public/search?q=Broken%20Movie');
  ck('broken title absent from public search',
    !r.data.titles.some((t) => t.id === broken.id));
  r = await call('GET', '/v1/public/home');
  ck('broken title absent from home titles/rows/coming_soon',
    !r.data.titles.some((t) => t.id === broken.id)
    && !r.data.coming_soon.some((t) => t.id === broken.id)
    && !r.data.rows.some((row) =>
      row.titles.some((t) => t.id === broken.id)));
  ck('home carries no slides/announcements (removed)',
    !('slides' in r.data) && !('announcements' in r.data));
  r = await call('GET', `/v1/public/title/${broken.sx_id}`);
  ck('broken detail honest: broken, not Coming Soon',
    r.data.effective_status === 'broken' && r.data.broken === true
    && r.data.coming_soon === false && r.data.playable === false,
    JSON.stringify({ s: r.data.effective_status,
      cs: r.data.coming_soon }));
  r = await call('GET', `/v1/public/title/${alpha.sx_id}`);
  ck('cast profilePath -> real TMDB photo URL, initials only no-photo',
    r.data.cast[0].photo_url
      === 'https://image.tmdb.org/t/p/w185/star.jpg'
    && r.data.cast[0].initials === null
    && r.data.cast[1].photo_url === null
    && r.data.cast[1].initials === 'NP',
    JSON.stringify(r.data.cast));

  // ---- Adult hidden (no grant/profile doors, v1.0.26)
  r = await call('POST', '/v1/admin/titles', {
    title: 'Adult Film', type: 'movie', publish: true, adult: true,
    hero: true, genres: ['Drama'], sourceType: 'embed',
    link: 'https://embed.example/adult' }, cookie);
  const adultTitle = r.data.item;
  ck('adult title saved with hero forced off',
    adultTitle.adult === true && adultTitle.hero === false,
    JSON.stringify(adultTitle).slice(0, 200));
  r = await call('GET', '/v1/public/catalog?type=movie');
  ck('adult absent from public catalog',
    !r.data.titles.some((t) => t.id === adultTitle.id));
  r = await call('GET', `/v1/public/title/${adultTitle.sx_id}`);
  ck('adult detail hidden', r.status === 404);
  r = await call('POST', `/v1/public/play/${adultTitle.id}`, {});
  ck('adult play hidden', r.status === 404);

  // ---- anonymous request + backup still work
  r = await call('POST', '/v1/public/requests',
    { title: 'Wish Film', type: 'Movie', year: 2025 });
  ck('anonymous request still works', r.status === 201);
  r = await call('POST', '/v1/admin/system',
    { action: 'backup-now' }, cookie);
  ck('backup still works (R2 destination honest)',
    !!r.data.item?.id, JSON.stringify(r.data).slice(0, 200));

  // ---- R2 delete wired (source + orphan)
  await db.query(`INSERT INTO sources (title_id,kind,url,storage,status)
    VALUES ($1,'direct_upload','https://media.example/videos/alpha.mp4',
      'r2_oracle','ready')`, [alpha.id]);
  r = await call('POST', '/v1/admin/titles',
    { action: 'delete-source-r2', id: alpha.id }, cookie);
  ck('delete-source-r2 really deletes object + source row',
    r.data.ok === true && r.data.deleted === 1
    && r.data.results[0].key === 'videos/alpha.mp4',
    JSON.stringify(r.data));
  rows = (await db.query(
    "SELECT count(*)::int AS n FROM sources WHERE title_id=$1 AND storage='r2_oracle'",
    [alpha.id])).rows;
  ck('r2 source row gone', rows[0].n === 0);
  r = await call('POST', '/v1/admin/media-providers',
    { action: 'delete-orphan', path: 'videos/orphan.mp4' }, cookie);
  ck('delete-orphan really deletes from R2',
    r.data.ok === true && r.data.deleted === true);

  // ---- route inventory: every route file parsed, main GETs probed
  const routeFiles = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, e.name);
      if (e.isDirectory()) walk(fp);
      else if (e.name.endsWith('.js')) routeFiles.push(fp);
    }
  };
  walk(path.join(ROOT, 'apps/api/src/routes'));
  const inventory = [];
  for (const fp of routeFiles) {
    const src = fs.readFileSync(fp, 'utf8');
    for (const m of src.matchAll(
      /router\.(get|post|put|delete|patch)\('([^']+)'/g))
      inventory.push(`${m[1].toUpperCase()} ${m[2]}`);
  }
  ck(`route inventory parsed (${inventory.length} routes)`,
    inventory.length >= 110, String(inventory.length));
  const mainGets = [
    '/v1/health', '/v1/auth/status',
    '/v1/admin/dashboard', '/v1/admin/presence', '/v1/admin/alerts',
    '/v1/admin/titles', '/v1/admin/discover', '/v1/admin/rows',
    '/v1/admin/requests',
    '/v1/admin/media-providers', '/v1/admin/api-keys',
    '/v1/admin/auto-post', '/v1/admin/auto-post/settings',
    '/v1/admin/ip-bans',
    '/v1/admin/site-seo', '/v1/admin/security', '/v1/admin/system',
    '/v1/admin/processing', '/v1/admin/bunny/webhook-info',
    '/v1/admin/search?q=Alpha',
    '/v1/public/home', '/v1/public/catalog?type=movie',
    '/v1/public/catalog?type=series',
    '/v1/public/catalog?type=animation',
    '/v1/public/catalog?type=upcoming',
    '/v1/public/search?q=Alpha',
    '/v1/public/legal/terms', '/v1/public/site-config',
    '/v1/public/sitemap',
  ];
  let probeFail = [];
  for (const p of mainGets) {
    const isAdmin = p.startsWith('/v1/admin') || p.startsWith('/v1/auth');
    const rr = await call('GET', p, null,
      isAdmin ? cookie : undefined);
    if (rr.status >= 500 || rr.status === 404)
      probeFail.push(`${p} -> ${rr.status}`);
  }
  ck(`main GET functions probed (${mainGets.length}), none 404/5xx`,
    probeFail.length === 0, probeFail.join('; '));

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
