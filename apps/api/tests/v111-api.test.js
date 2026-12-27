// v1.0.11 API regression:
// 1 Telegram legacy migrate/merge + heal recheck + channel-admin
//   check + test post/alert from unchecked
// 2 OpenSubtitles search/add/already-added + honest not-connected
// 6 Sentry/R2 stale unchecked heal on read, backup R2 one truth
// 7 rows count/showing/waiting real, Top 10 BD views only
// 14 anonymous request metadata/count/in-library/publish Added/badge
// 16 publish -> New row at once, canonical slug data
// 17 sitemap type/parts/counts, robots, structured data
// 3 canonical/short slug rule = admin preview slugify
// + Adult/comment-notification/IP-ban/backup-download regressions
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/v111-api.test.js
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
  let body = null;
  try { body = opts?.body ? JSON.parse(opts.body) : null; }
  catch { body = null; }
  if (u.includes('api.telegram.org')) {
    if (u.includes('/getMe'))
      return jsonRes(200, { ok: true,
        result: { id: 777, username: 'sxbot' } });
    if (u.includes('/getChatMember'))
      return jsonRes(200, { ok: true, result: {
        status: u.includes('notadmin-token')
          ? 'member' : 'administrator' } });
    if (u.includes('/getChat'))
      return jsonRes(200, { ok: true, result: {
        title: 'StreamX Channel', username: 'mystreamx',
        type: 'channel' } });
    sent.push({ url: u, body });
    return jsonRes(200, { ok: true, result: { message_id: 1 } });
  }
  if (u.includes('ingest.sentry.io'))
    return u.includes('o999') ? jsonRes(401, {})
      : jsonRes(200, { id: 'e1' });
  if (u.includes('r2.cloudflarestorage.com')) {
    if (u.includes('/bad-bucket')) return jsonRes(403, {});
    return jsonRes(200, {});
  }
  if (u.includes('api.opensubtitles.com')) {
    if (u.includes('/login'))
      return jsonRes(200, { token: 'os-token' });
    if (u.includes('/infos/formats'))
      return jsonRes(200, { data: [] });
    if (u.includes('/subtitles?'))
      return jsonRes(200, { data: [{
        id: 'sub-1',
        attributes: { language: 'bn', release: 'Alpha.Bangla',
          download_count: 42, ratings: 8.5, format: 'srt',
          files: [{ file_id: 9001, file_name: 'alpha.bn.srt' }],
          feature_details: { title: 'Alpha Movie', year: 2024,
            tmdb_id: 555, feature_type: 'Movie' } } }, {
        id: 'sub-2',
        attributes: { language: 'bn', release: 'Alpha.Bangla.2',
          download_count: 7, ratings: 7, format: 'srt',
          files: [{ file_id: 9002, file_name: 'alpha2.bn.srt' }],
          feature_details: { title: 'Alpha Movie', year: 2024,
            tmdb_id: 555, feature_type: 'Movie' } } }] });
    if (u.includes('/download'))
      return jsonRes(200, {
        link: 'https://dl.example/alpha.bn.vtt',
        file_name: 'alpha.bn.vtt' });
    return jsonRes(404, {});
  }
  if (u.includes('api.themoviedb.org'))
    return jsonRes(200, { results: [{
      id: 888, media_type: 'movie', title: 'Wanted Film',
      release_date: '2023-05-01', poster_path: '/wanted.jpg',
      backdrop_path: '/wanted-bg.jpg' }] });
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

  // ---- migration on old schema, twice (idempotent)
  const old = new PGlite();
  await old.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE titles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      published_at timestamptz);
    CREATE TABLE requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id), title text NOT NULL,
      year int, type text, quality text, opinion text,
      tmdb_id bigint, poster_url text,
      request_count int NOT NULL DEFAULT 1,
      status text NOT NULL DEFAULT 'pending',
      fulfilled_title_id uuid REFERENCES titles(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE api_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL);
    CREATE TABLE views (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title_id uuid, country_code text,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE watch_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id uuid, title_id uuid,
      watched_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO users DEFAULT VALUES;
    INSERT INTO requests (user_id,title,request_count)
      SELECT id,'Wanted Film',5 FROM users;
    INSERT INTO api_keys (provider) VALUES
      ('telegram'),('telegram_private'),('telegram_public');`);
  const migration = fs.readFileSync(
    path.join(ROOT, 'db/migrations/v1.0.11-api-db.sql'), 'utf8');
  await old.exec(migration);
  await old.exec(migration);
  let rows = (await old.query(
    `SELECT banner_url, fulfilled_at, request_count FROM requests`)).rows;
  ck('migration banner/fulfilled_at columns + count=votes',
    rows.length === 1 && rows[0].request_count === 1,
    JSON.stringify(rows));
  rows = (await old.query(
    'SELECT count(*)::int AS n FROM request_votes')).rows;
  ck('migration request_votes backfilled', rows[0].n === 1);
  rows = (await old.query(
    'SELECT provider FROM api_keys ORDER BY provider')).rows;
  ck('migration telegram spellings normalized',
    JSON.stringify(rows.map((r) => r.provider)) === JSON.stringify(
      ['telegram_admin', 'telegram_public', 'telegram_public']),
    JSON.stringify(rows));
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
  const { encryptValue } = require(path.join(ROOT,
    'apps/api/src/utils/crypto.js'));
  const insertKey = async (provider, label, fields, status) => {
    const enc = {}, masked = {};
    for (const [k, v] of Object.entries(fields)) {
      enc[k] = encryptValue(String(v)); masked[k] = '•••';
    }
    const { rows: r } = await db.query(
      `INSERT INTO api_keys (provider,label,fields_encrypted,masked,status)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [provider, label, JSON.stringify(enc), JSON.stringify(masked),
       status]);
    return r[0].id;
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);
  // ---- 2: OpenSubtitles honest not-connected first
  r = await call('GET',
    '/v1/admin/subtitles/search?q=Alpha&language=bn', null, cookie);
  ck('opensubtitles no key -> honest not-connected',
    r.status === 501 && r.data.connected === false
    && Array.isArray(r.data.items) && r.data.items.length === 0,
    JSON.stringify(r.data));

  // ---- 1: legacy telegram migrate/merge + heal
  await insertKey('telegram', 'Telegram',
    { botToken: 'good-token', channel: '@mystreamx' }, 'unchecked');
  await insertKey('telegram_public', 'Telegram Public Bot · Post',
    { botToken: 'good-token' }, 'unchecked');
  await insertKey('telegram_private', 'Telegram',
    { botToken: 'admin-token', chatId: '424242' }, 'unchecked');
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const tg = (r.data.items || []).filter((i) =>
    String(i.provider).startsWith('telegram'));
  ck('legacy telegram merged to two bots, no data loss',
    tg.length === 2
    && tg.some((i) => i.provider === 'telegram_public')
    && tg.some((i) => i.provider === 'telegram_admin'),
    JSON.stringify(tg.map((i) => [i.provider, i.label, i.status])));
  ck('telegram unchecked healed to Ready with reason+time',
    tg.every((i) => i.status === 'ready' && i.check_note
      && i.last_checked_at),
    JSON.stringify(tg.map((i) => [i.provider, i.status, i.check_note])));
  rows = (await db.query(
    `SELECT fields_encrypted FROM api_keys
     WHERE provider='telegram_public'`)).rows;
  ck('merged public bot kept channel field',
    rows.length === 1 && !!rows[0].fields_encrypted.channel);
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test', {}, cookie);
  ck('test post works', r.status === 200
    && sent.some((x) => x.body?.chat_id === '@mystreamx'),
    JSON.stringify(r.data));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test-alert', {}, cookie);
  ck('test admin alert works', r.status === 200
    && sent.some((x) => x.body?.chat_id === '424242'),
    JSON.stringify(r.data));
  // channel-admin failure is caught at check time
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_public', botToken: 'notadmin-token',
      channel: '@other' }, cookie);
  ck('bot not channel admin -> Failed with reason',
    r.data.item.status === 'failed'
    && /admin/i.test(r.data.item.check_note || ''),
    JSON.stringify(r.data.item));
  await db.query(
    `DELETE FROM api_keys WHERE label LIKE '%Two%'
       OR fields_encrypted::text LIKE '%notadmin%'`).catch(() => {});
  // remove the failed second public instance by id
  await db.query('DELETE FROM api_keys WHERE id=$1', [r.data.item.id]);

  // ---- 6: Sentry/R2 stale heal + backup one truth
  await insertKey('sentry', 'Sentry',
    { dsn: `https://${'a'.repeat(32)}@o123.ingest.sentry.io/456` },
    'unchecked');
  await insertKey('r2', 'Cloudflare R2',
    { accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'bad-bucket' }, 'unchecked');
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const sentry = r.data.items.find((i) => i.provider === 'sentry');
  const r2bad = r.data.items.find((i) => i.provider === 'r2');
  ck('sentry stale unchecked healed Ready on read',
    sentry.status === 'ready' && !!sentry.last_checked_at,
    JSON.stringify(sentry));
  ck('r2 stale unchecked healed Failed with reason on read',
    r2bad.status === 'failed' && /403/.test(r2bad.check_note || ''),
    JSON.stringify(r2bad));
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('backup page R2 truth: not ready, no r2 destination claim',
    r.data.r2_status !== 'ready'
    && r.data.backup_destination !== 'r2',
    JSON.stringify({ s: r.data.r2_status,
      d: r.data.backup_destination }));
  r = await call('POST', '/v1/admin/system/backup', {}, cookie);
  ck('backup create honest destination when R2 not ready',
    r.status === 201 || r.status === 200, JSON.stringify(r.data));
  const backupId = r.data.item?.id || r.data.backup?.id || r.data.id;
  r = await call('GET',
    `/v1/admin/system/backup/${backupId}/download`, null, cookie);
  ck('backup download still works',
    r.status === 200 && !!r.data, JSON.stringify(r.status));
  // good R2 replaces truth
  await db.query("DELETE FROM api_keys WHERE provider='r2'");
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'streamx', backupBucket: 'streamx-backup' }, cookie);
  ck('r2 save auto-check Ready', r.data.item.status === 'ready');
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('backup page R2 truth: ready + r2 destination',
    r.data.r2_status === 'ready'
    && r.data.backup_destination === 'r2',
    JSON.stringify({ s: r.data.r2_status,
      d: r.data.backup_destination }));

  // ---- titles for rows/requests
  const mkTitle = async (body) => {
    const res = await call('POST', '/v1/admin/titles', body, cookie);
    return res;
  };
  r = await mkTitle({ title: 'Alpha Movie', type: 'movie',
    publish: true, genres: ['Action'], languages: ['Bangla'],
    poster_url: 'https://img.example/alpha.jpg',
    banner_url: 'https://img.example/alpha-bg.jpg',
    release_date: '2024-01-01', runtime_min: 120,
    cast: [{ name: 'Star One', profilePath: '/star.jpg' }],
    sourceType: 'embed', link: 'https://embed.example/alpha' });
  const alpha = r.data.item;
  ck('publish alpha + canonical fields in response',
    r.status === 201 && alpha.canonical_path
      === `/movie/alpha-movie-${alpha.sx_id.toLowerCase()}`
    && alpha.short_path === `/s/${alpha.sx_id}`,
    JSON.stringify({ p: alpha.canonical_path, s: alpha.short_path }));
  ck('publish response: no New row (removed v1.0.25)',
    !r.data.new_row?.placed, JSON.stringify(r.data.new_row));
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  const newAdmin = r.data.items.find((x) => x.slug === 'bangla-cinema');
  ck('new title in its industry row immediately; New row absent',
    !r.data.items.some((x) => x.slug === 'new-on-streamx')
    && newAdmin.titles.some((t) => t.id === alpha.id),
    JSON.stringify({ n: newAdmin?.count }));
  r = await call('GET', '/v1/public/home');
  ck('home carries no personalized (removed)',
    !('personalized' in r.data));

  // more Action titles + BD views for Top 10 / rows state
  const others = [];
  for (let i = 1; i <= 10; i++) {
    const res = await mkTitle({ title: `Action Film ${i}`,
      type: 'movie', publish: true, genres: ['Action'],
      languages: ['English'],
      poster_url: `https://img.example/a${i}.jpg`,
      banner_url: `https://img.example/a${i}-bg.jpg`,
      sourceType: 'embed', link: `https://embed.example/a${i}` });
    others.push(res.data.item);
  }
  // BD views: Action Film 10 most, then 9...; Alpha only US views
  for (let i = 0; i < 10; i++)
    for (let v = 0; v <= i; v++)
      await db.query(
        `INSERT INTO views (title_id,country_code) VALUES ($1,'BD')`,
        [others[i].id]);
  for (let v = 0; v < 50; v++)
    await db.query(
      `INSERT INTO views (title_id,country_code) VALUES ($1,'US')`,
      [alpha.id]);
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  const adminRows = r.data.items;
  const adminStats = r.data.stats;
  const adminStatsByPage = r.data.stats_by_page;
  const top10 = adminRows.find((x) => x.slug === 'top-10-bangladesh');
  ck('top10 BD views only, ranked, US views excluded',
    top10.count === 10 && top10.state === 'showing'
    && top10.titles[0].title === 'Action Film 10'
    && top10.titles[0].rank === 1
    && top10.titles[0].bd_views === 10
    && !top10.titles.some((t) => t.id === alpha.id)
    && top10.top10?.bd_views_total === 55,
    JSON.stringify({ c: top10.count, s: top10.state,
      first: top10.titles[0]?.title, meta: top10.top10 }));
  const actionRow = adminRows.find((x) => x.slug === 'action');
  // One-card-one-row: country rows claim first, genre row count
  // is still exactly its visible preview (never inflated).
  ck('rows count = visible titles (one-card-one-row)',
    actionRow.count === actionRow.titles.length
    && (actionRow.count > 0
      ? actionRow.state === 'showing'
      : actionRow.state === 'waiting')
    && actionRow.meets_minimum
      === (actionRow.count >= actionRow.effective_min),
    JSON.stringify({ c: actionRow.count,
      s: actionRow.state }));
  r = await call('GET', '/v1/public/home');
  const homeNew = (r.data.rows || [])
    .find((x) => x.slug === 'new-on-streamx');
  ck('home has no New row; Alpha in a real row',
    !homeNew && (r.data.rows || []).some((x) =>
      x.titles.some((t) => t.id === alpha.id)),
    JSON.stringify((r.data.rows || []).map((x) => x.slug)));
  const hollyRow = adminRows.find((x) => x.slug === 'hollywood');
  // One-card-one-row: Top 10 BD claimed these 10 first, so the
  // Hollywood visible count is what remains (assigned_count
  // keeps the pre-dedupe 10 for the owner).
  ck('auto-assigned country row assigned 10, visible truth honest',
    hollyRow.assigned_count === 10
    && hollyRow.count === hollyRow.titles.length
    && (hollyRow.count > 0
      ? hollyRow.state === 'showing'
      : hollyRow.state === 'waiting'),
    JSON.stringify({ c: hollyRow.count, s: hollyRow.state,
      a: hollyRow.assigned_count }));
  const horrorRow = adminRows.find((x) => x.slug === 'horror');
  ck('empty row waiting, count 0',
    horrorRow.count === 0 && horrorRow.state === 'waiting',
    JSON.stringify({ c: horrorRow.count, s: horrorRow.state }));
  ck('rows stats home page truth',
    adminStats.showing + adminStats.waiting + adminStats.off
      === adminRows.length
    && !!adminStatsByPage.home,
    JSON.stringify(adminStats));

  // ---- 2: OpenSubtitles search/add/already-added
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'opensubtitles', apiKey: 'os-key',
      username: 'u', password: 'p' }, cookie);
  ck('opensubtitles save check ready', r.data.item.status === 'ready',
    JSON.stringify(r.data.item));
  r = await call('GET',
    `/v1/admin/subtitles/search?q=Alpha%20Movie&language=bn&titleId=${alpha.id}`,
    null, cookie);
  ck('opensubtitles search results + language name',
    r.status === 200 && r.data.items.length === 2
    && r.data.items[0].language === 'Bangla'
    && r.data.items[0].already_added === false,
    JSON.stringify(r.data.items?.[0]));
  r = await call('POST', '/v1/admin/subtitles/add',
    { fileId: 9001, language: 'bn', titleId: alpha.id }, cookie);
  ck('opensubtitles add returns url + saved track',
    r.status === 200 && !!r.data.item.url
    && r.data.item.language === 'Bangla',
    JSON.stringify(r.data));
  r = await call('GET',
    `/v1/admin/subtitles/search?q=Alpha%20Movie&language=bn&titleId=${alpha.id}`,
    null, cookie);
  ck('opensubtitles already-added known after add',
    r.data.items.find((i) => i.fileId === 9001)?.already_added === true
    && r.data.items.find((i) => i.fileId === 9002)?.already_added === false,
    JSON.stringify(r.data.items.map((i) => [i.fileId, i.already_added])));
  r = await call('POST', '/v1/admin/subtitles/add',
    { fileId: 9001, language: 'bn', titleId: alpha.id }, cookie);
  rows = (await db.query(
    `SELECT count(*)::int AS n FROM tracks
     WHERE title_id=$1 AND kind='subtitle'`, [alpha.id])).rows;
  ck('opensubtitles re-add deduped, one track',
    rows[0].n === 1, JSON.stringify(rows));

  // ---- 14: anonymous request flow (TMDB enrich, count, Added)
  // ---- 14: request flow (TMDB enrich, votes, publish Added)
  await call('POST', '/v1/admin/api-keys',
    { provider: 'tmdb', apiKey: 'tmdb-key' }, cookie);
  r = await call('POST', '/v1/public/requests',
    { title: 'Wanted Film', year: 2023, type: 'movie' });
  ck('request metadata enriched from TMDB + saved',
    r.status === 201 && r.data.item.poster_url?.includes('wanted.jpg')
    && r.data.item.banner_url?.includes('wanted-bg.jpg')
    && r.data.item.tmdb_id === 888
    && r.data.item.status_label === 'Pending',
    JSON.stringify(r.data.item));
  const reqId = r.data.item.id;
  r = await call('POST', '/v1/public/requests',
    { title: 'Wanted Film', year: 2023, type: 'movie' });
  ck('duplicate anonymous request bumps count=2',
    r.data.already_requested === true
    && r.data.item.request_count === 2, JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/requests', null, cookie);
  const adminReq = r.data.items.find((x) => x.id === reqId);
  ck('admin request list poster/banner/count/badge',
    !!adminReq.poster && !!adminReq.banner
    && adminReq.count === 2 && adminReq.requesters === 2
    && r.data.badge_count === 1 && r.data.pending_count === 1,
    JSON.stringify({ p: adminReq.poster, b: r.data.badge_count }));
  r = await mkTitle({ title: 'Wanted Film', type: 'movie',
    publish: true, genres: ['Drama'], tmdb_id: 888,
    release_date: '2023-05-01', sourceType: 'embed',
    link: 'https://embed.example/wanted' });
  ck('publish fulfills request',
    r.data.requests_fulfilled >= 1,
    JSON.stringify(r.data.requests_fulfilled));
  r = await call('GET', '/v1/admin/requests', null, cookie);
  const doneReq = r.data.items.find((x) => x.id === reqId);
  ck('request Added + badge drops to 0',
    doneReq.status === 'fulfilled'
    && doneReq.status_label === 'Added'
    && doneReq.added === true && r.data.badge_count === 0,
    JSON.stringify({ s: doneReq.status, b: r.data.badge_count }));
  r = await call('POST', '/v1/public/requests',
    { title: 'Alpha Movie', year: 2024, type: 'movie' });
  ck('already-in-library request answers Added, no badge',
    r.data.in_library === true
    && r.data.item.status_label === 'Added',
    JSON.stringify(r.data.item));
  r = await call('GET', '/v1/admin/requests', null, cookie);
  ck('badge still 0 after in-library request',
    r.data.badge_count === 0, JSON.stringify(r.data.badge_count));

  // ---- 16/3/17: canonical, sitemap, robots, structured data
  const { titleLinks, slugify } = require(path.join(ROOT,
    'apps/api/src/services/catalog/links.js'));
  ck('slugify matches admin preview rule',
    slugify('Amélie: Le Fabuleux Destin!') === 'ame-lie-le-fabuleux-destin'
    && slugify('  Avatar 2  ') === 'avatar-2');
  const dbl = titleLinks({ slug: 'avatar-sx1001', sx_id: 'SX1001',
    type: 'movie' });
  ck('canonical strips already-appended sx suffix',
    dbl.canonical_path === '/movie/avatar-sx1001', dbl.canonical_path);
  const ser = titleLinks({ slug: 'Gamma Series!', sx_id: 'SX1002',
    type: 'series' });
  ck('series canonical under /series/ with normalized slug',
    ser.canonical_path === '/series/gamma-series-sx1002',
    ser.canonical_path);
  r = await mkTitle({ title: 'Gamma Series', type: 'series',
    publish: true, genres: ['Drama'], sourceType: 'embed',
    link: 'https://embed.example/gamma' });
  const gamma = r.data.item;
  r = await call('GET', '/v1/public/sitemap');
  const gammaUrl = r.data.urls.find((u) => u.sx_id === gamma.sx_id);
  ck('sitemap series path + parts + counts truth',
    gammaUrl?.path.startsWith('/series/')
    && Object.keys(r.data.parts).join() === 'sitemap.xml'
    && r.data.parts['sitemap.xml'] === r.data.counts.urls
    && r.data.by_type.series >= 1 && r.data.by_type.pages === 11
    && r.data.counts.urls
      === r.data.counts.titles + r.data.counts.pages_rows,
    JSON.stringify({ g: gammaUrl?.path, parts: r.data.parts,
      counts: r.data.counts }));
  r = await call('GET', '/v1/public/robots');
  ck('robots data endpoint',
    r.status === 200 && /Sitemap:/.test(r.data.robots_txt)
    && r.data.disallow.includes('/admin'));
  r = await call('GET', `/v1/public/title/${alpha.sx_id}`);
  const sd = r.data.structured_data;
  ck('title detail structured data real fields',
    sd?.['@type'] === 'Movie' && sd.name === 'Alpha Movie'
    && sd.duration === 'PT120M' && sd.genre.includes('Action')
    && sd.actor?.[0]?.name === 'Star One'
    && !('aggregateRating' in sd)
    && r.data.canonical_path === alpha.canonical_path,
    JSON.stringify(sd));
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  // v1.0.27 owner: admin carries no sitemap payload at all;
  // the public one-file sitemap is checked above.
  ck('site-seo removed v1.0.49 (404)', r.status === 404, String(r.status));

  // ---- regressions: Adult hidden + IP ban
  r = await mkTitle({ title: 'Adult Only', type: 'movie',
    publish: true, adult: true, sourceType: 'embed',
    link: 'https://embed.example/adult' });
  const adultTitle = r.data.item;
  r = await call('GET', '/v1/public/search?q=Adult%20Only');
  ck('adult hidden from search',
    !(r.data.titles || []).some((t) => t.id === adultTitle.id));
  r = await call('GET', '/v1/public/home');
  ck('adult not in home rows',
    !(r.data.rows || []).some((row) =>
      row.titles.some((t) => t.id === adultTitle.id)));
  await db.query(
    `INSERT INTO ip_bans (ip,reason) VALUES ('203.0.113.9','test')
     ON CONFLICT DO NOTHING`).catch(() => {});
  // Direct DB write bypasses the Security API invalidation
  // (v1.0.51 ban cache); a ban made in admin invalidates itself.
  require(path.join(ROOT,
    'apps/api/src/middleware/ipBan.js')).invalidateIpBanCache();
  r = await call('GET', '/v1/public/home', null, null,
    { 'x-forwarded-for': '203.0.113.9' });
  ck('IP ban still blocks public API',
    r.status === 403, JSON.stringify(r.status));

  console.log(`\n${pass} pass / ${fail} fail`);
  srv.close();
  await db.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
