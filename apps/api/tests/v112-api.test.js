// v1.0.12 API regression:
// 1 Auto Post recent-posts sent map + toggle truth + template
//   newlines (blank lines) preserved save/return/render
// 2 Telegram private warning bot: legacy chatId-only generic row
//   heals to the admin bot, getMe+getChat check persists Ready,
//   test alert sends; public bot test still works
// 3 OpenSubtitles: no key = honest not_connected (search +
//   check endpoint); saved unchecked key searches and heals
//   Ready; rejected key persists Failed
// 4 Sentry/R2 Ready + backup copy label/destination one truth
// 5 Rows: count>0 = showing (below minimum flagged), empty =
//   waiting, Top 10 BD honest count/geo meta
// 6 Request status: old pending whose title published heals to
//   Added on admin + public + badge + notification; migration
//   SQL idempotent, no data loss
// 7 Home: no personal rows (removed with accounts)
//   every reload when data exists (incl. genre-less history)
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/v112-api.test.js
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
      return jsonRes(200, { ok: true,
        result: { status: 'administrator' } });
    if (u.includes('/getChat')) {
      const chat = decodeURIComponent(
        (u.match(/chat_id=([^&]+)/) || [])[1] || '');
      return jsonRes(200, { ok: true, result: /^\d+$/.test(chat)
        ? { id: Number(chat), type: 'private', first_name: 'Owner' }
        : { title: 'StreamX Channel', username: 'mystreamx',
            type: 'channel' } });
    }
    sent.push({ url: u, body });
    return jsonRes(200, { ok: true, result: { message_id: 1 } });
  }
  if (u.includes('api.opensubtitles.com')) {
    const key = opts?.headers?.['Api-Key'] || '';
    if (key === 'bad-os-key') return jsonRes(403, {});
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
            tmdb_id: 555, feature_type: 'Movie' } } }] });
    return jsonRes(404, {});
  }
  if (u.includes('ingest.sentry.io')) return jsonRes(200, { id: 'e1' });
  if (u.includes('r2.cloudflarestorage.com'))
    return jsonRes(200, {});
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

  // ---- 6: migration heal on an old schema, twice (idempotent)
  const old = new PGlite();
  await old.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE titles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title text, tmdb_id bigint, release_date date,
      status text NOT NULL DEFAULT 'published',
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id), title text NOT NULL,
      year int, type text, tmdb_id bigint,
      request_count int NOT NULL DEFAULT 1,
      status text NOT NULL DEFAULT 'pending',
      fulfilled_title_id uuid REFERENCES titles(id),
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE notifications (id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id),
      type text NOT NULL, title text NOT NULL, body text,
      read_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE views (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title_id uuid, country_code text,
      created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE rows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug text UNIQUE, min_titles int NOT NULL DEFAULT 6);
    CREATE TABLE api_keys (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      provider text NOT NULL, status text NOT NULL DEFAULT 'unchecked',
      fields_encrypted jsonb NOT NULL DEFAULT '{}',
      check_note text, last_checked_at timestamptz);
    CREATE TABLE profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE watch_history (id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(), profile_id uuid, title_id uuid,
      watched_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO users DEFAULT VALUES;
    INSERT INTO titles (title, release_date)
      VALUES ('Old Film', '2020-01-01');
    INSERT INTO requests (user_id, title, year)
      SELECT id, 'Old Film', 2020 FROM users;
    INSERT INTO views (country_code) VALUES (' bd '), ('US');
    INSERT INTO rows (slug, min_titles) VALUES ('upcoming', 6),
      ('action', 6);
    INSERT INTO api_keys (provider, status) VALUES
      ('r2', 'ready'), ('telegram-private', 'unchecked');`);
  const migration = fs.readFileSync(
    path.join(ROOT, 'db/migrations/v1.0.12-api-db.sql'), 'utf8');
  await old.exec(migration);
  await old.exec(migration);
  let rows = (await old.query(
    `SELECT status, fulfilled_title_id IS NOT NULL AS linked,
            fulfilled_at IS NOT NULL AS stamped FROM requests`)).rows;
  ck('migration heals old pending request to fulfilled+linked',
    rows[0].status === 'fulfilled' && rows[0].linked
      && rows[0].stamped, JSON.stringify(rows));
  rows = (await old.query(
    'SELECT count(*)::int AS n FROM notifications')).rows;
  ck('migration notifies requester exactly once (idempotent)',
    rows[0].n === 1, JSON.stringify(rows));
  rows = (await old.query(
    `SELECT count(*)::int AS n FROM views
     WHERE country_code='BD'`)).rows;
  ck('migration normalizes country_code for Top 10 BD',
    rows[0].n === 1, JSON.stringify(rows));
  rows = (await old.query(
    'SELECT slug, min_titles FROM rows ORDER BY slug')).rows;
  ck('migration preview minimum: upcoming 1, action keeps 6',
    rows[0].min_titles === 6 && rows[1].min_titles === 1,
    JSON.stringify(rows));
  rows = (await old.query(
    'SELECT provider, status FROM api_keys ORDER BY provider')).rows;
  ck('migration ready-without-fields -> unchecked, telegram renamed',
    rows.some((r) => r.provider === 'r2' && r.status === 'unchecked')
      && rows.some((r) => r.provider === 'telegram_admin'),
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
  const call = async (method, p, body, cookie) => {
    const r = await realFetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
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
  // ---- 3: OpenSubtitles honest not-connected, then saved key works
  r = await call('GET',
    '/v1/admin/subtitles/search?q=Alpha&language=bn', null, cookie);
  ck('opensubtitles no key -> honest not_connected',
    r.status === 501 && r.data.code === 'not_connected'
      && r.data.connected === false && r.data.items.length === 0,
    JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys/check',
    { provider: 'opensubtitles' }, cookie);
  ck('api-keys check endpoint no key -> honest not_connected',
    r.status === 501 && r.data.status === 'not_connected',
    JSON.stringify(r.data));
  const osId = await insertKey('opensubtitles', 'OpenSubtitles',
    { apiKey: 'os-key', username: 'u', password: 'p' }, 'unchecked');
  r = await call('GET',
    '/v1/admin/subtitles/search?q=Alpha&language=bn', null, cookie);
  ck('opensubtitles saved unchecked key searches',
    r.status === 200 && r.data.items.length === 1
      && r.data.connected === true, JSON.stringify(r.data));
  rows = (await db.query(
    'SELECT status FROM api_keys WHERE id=$1', [osId])).rows;
  ck('opensubtitles search heals status to ready (persisted)',
    rows[0].status === 'ready', JSON.stringify(rows));
  r = await call('POST', '/v1/admin/api-keys/check',
    { provider: 'opensubtitles' }, cookie);
  ck('api-keys check endpoint verifies saved key Ready',
    r.status === 200 && r.data.status === 'ready'
      && r.data.item.provider === 'opensubtitles',
    JSON.stringify(r.data));
  await db.query('DELETE FROM api_keys WHERE id=$1', [osId]);
  const badOsId = await insertKey('opensubtitles', 'OpenSubtitles',
    { apiKey: 'bad-os-key' }, 'unchecked');
  r = await call('GET',
    '/v1/admin/subtitles/search?q=Beta&language=bn', null, cookie);
  ck('opensubtitles rejected key -> provider_rejected, saved=true',
    r.status === 502 && r.data.code === 'provider_rejected'
      && r.data.saved === true, JSON.stringify(r.data));
  rows = (await db.query(
    'SELECT status FROM api_keys WHERE id=$1', [badOsId])).rows;
  ck('opensubtitles rejection persists Failed',
    rows[0].status === 'failed', JSON.stringify(rows));
  await db.query('DELETE FROM api_keys WHERE id=$1', [badOsId]);

  // ---- 2: private bot legacy generic chatId-only + public bot
  await insertKey('telegram', 'Telegram',
    { botToken: ' admin-token ', chatId: '424242' }, 'unchecked');
  await insertKey('telegram_public', 'Telegram Public Bot',
    { botToken: 'public-token', channel: '@mystreamx' }, 'unchecked');
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('private bot healed connected+saved, public connected',
    r.data.telegram_admin.connected === true
      && r.data.telegram_admin.saved === true
      && r.data.telegram_public.connected === true
      && r.data.channels_connected.telegram_public === true,
    JSON.stringify({ a: r.data.telegram_admin,
      p: r.data.telegram_public }));
  rows = (await db.query(
    `SELECT provider, status FROM api_keys
     WHERE provider LIKE 'telegram%' ORDER BY provider`)).rows;
  ck('private bot stored as telegram_admin Ready (persisted)',
    rows.some((x) => x.provider === 'telegram_admin'
        && x.status === 'ready')
      && rows.some((x) => x.provider === 'telegram_public'
        && x.status === 'ready'), JSON.stringify(rows));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test-alert', {}, cookie);
  ck('test alert sends via private bot to owner chat',
    r.status === 200
      && sent.some((x) => x.body?.chat_id === '424242'),
    JSON.stringify(r.data));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post/test', {}, cookie);
  ck('public bot test post still works (not broken)',
    r.status === 200
      && sent.some((x) => x.body?.chat_id === '@mystreamx'),
    JSON.stringify(r.data));
  // Save path with pasted spaces trims and checks for real.
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_admin', botToken: ' admin2-token ',
      chatId: ' 555000 ' }, cookie);
  ck('private bot save trims + getMe/getChat Ready',
    r.data.item.status === 'ready'
      && r.data.item.provider === 'telegram_admin',
    JSON.stringify(r.data.item));
  await db.query('DELETE FROM api_keys WHERE id=$1', [r.data.item.id]);

  // ---- 1: toggle truth + template newlines + alerts labels
  await db.query(
    `INSERT INTO settings (key, value) VALUES ('auto_post', $1)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
    [JSON.stringify({
      channels: { telegram_public: { enabled: false },
        telegram: { enabled: true } },
      templates: { telegram: 'Line1 {title}\n\n\nLine2 {url}' },
    })]);
  // Direct DB write bypasses put/merge invalidation
  // (v1.0.51 settings cache); admin saves invalidate themselves.
  require(path.join(ROOT,
    'apps/api/src/repositories/settings.js'))
    .invalidateSetting('auto_post');
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('toggle truth: canonical On wins over stale alias Off',
    r.data.telegram_public.autoPost_saved === true
      && r.data.telegram_public.enabled === true
      && r.data.items.find((i) => i.channel === 'telegram')
        .autoPost_saved === true,
    JSON.stringify(r.data.telegram_public));
  ck('template blank lines preserved on return',
    r.data.templates.telegram === 'Line1 {title}\n\n\nLine2 {url}',
    JSON.stringify(r.data.templates.telegram));
  const { renderTemplate } = require(path.join(ROOT,
    'apps/api/src/services/autopost/autoPost.js'));
  ck('template blank lines preserved on render',
    renderTemplate('A {title}\n\n\nB', { title: 'X' })
      === 'A X\n\n\nB');
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'channel-toggle', channel: 'telegram_public',
      on: 'false' }, cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('toggle string "false" saves Off (never reads On)',
    r.data.telegram_public.autoPost_saved === false,
    JSON.stringify(r.data.telegram_public));
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'channel-toggle', channel: 'telegram_public',
      on: true }, cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('toggle On saves and returns On',
    r.data.telegram_public.autoPost_saved === true
      && r.data.telegram_public.autoPost === true,
    JSON.stringify(r.data.telegram_public));
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'alerts',
      alerts: { 'Processing failed': false } }, cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('alert label toggle maps to snake_case truth',
    r.data.alerts.processing_failed === false,
    JSON.stringify(r.data.alerts));
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'template', channel: 'telegram',
      template: 'One\n\nTwo {title}' }, cookie);
  ck('template save returns newlines uncollapsed',
    r.data.effective.templates.telegram === 'One\n\nTwo {title}',
    JSON.stringify(r.data.effective?.templates?.telegram));

  // ---- titles for recent/rows/requests
  const mkTitle = (body) =>
    call('POST', '/v1/admin/titles', body, cookie);
  r = await mkTitle({ title: 'Alpha Movie', type: 'movie',
    publish: true, genres: ['Action'], languages: ['Bangla'],
    poster_url: 'https://img.example/alpha.jpg',
    banner_url: 'https://img.example/alpha-bg.jpg',
    release_date: '2024-01-01',
    sourceType: 'embed', link: 'https://embed.example/alpha' });
  const alpha = r.data.item;
  r = await mkTitle({ title: 'Beta Movie', type: 'movie',
    publish: true, genres: ['Action'], languages: ['English'],
    poster_url: 'https://img.example/beta.jpg',
    banner_url: 'https://img.example/beta-bg.jpg',
    release_date: '2024-02-01',
    sourceType: 'embed', link: 'https://embed.example/beta' });
  const beta = r.data.item;
  r = await mkTitle({ title: 'Old Film', type: 'movie',
    publish: true, genres: [], languages: ['English'],
    poster_url: 'https://img.example/old.jpg',
    banner_url: 'https://img.example/old-bg.jpg',
    release_date: '2020-01-01',
    sourceType: 'embed', link: 'https://embed.example/old' });
  const oldFilm = r.data.item;
  ck('titles published', !!alpha.id && !!beta.id && !!oldFilm.id);

  // ---- 1: recent posts sent map matches connected truth
  await db.query('DELETE FROM auto_post_log');
  await db.query(
    `INSERT INTO auto_post_log (title_id, channel, kind, status, detail)
     VALUES ($1,'telegram','new_title','sent','Sent to @mystreamx'),
            ($1,'facebook','new_title','not_connected','no key'),
            ($1,'discord','new_title','failed','webhook gone')`,
    [alpha.id]);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  const recent = r.data.recent_posts[0] || {};
  ck('recent posts grouped with per-channel sent map + at',
    recent.title === 'Alpha Movie' && !!recent.at
      && recent.sent.telegram_public === true
      && recent.sent.telegram === true
      && recent.sent.facebook === false
      && recent.statuses.discord === 'failed',
    JSON.stringify(recent));

  // ---- 5: rows showing/waiting + Top 10 BD honest
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  let top10 = r.data.items.find((x) => x.slug === 'top-10-bangladesh');
  ck('top10 no BD views: count 0 waiting, geo honestly unseen',
    top10.count === 0 && top10.state === 'waiting'
      && top10.top10.geo_header_seen === false
      && top10.top10.has_bd_views === false,
    JSON.stringify({ c: top10.count, s: top10.state,
      meta: top10.top10 }));
  const bangla = r.data.items.find((x) => x.slug === 'bangla-cinema');
  const horror = r.data.items.find((x) => x.slug === 'horror');
  ck('row count>0 showing even below minimum (flagged)',
    bangla.count >= 1 && bangla.state === 'showing'
      && bangla.showing === true
      && bangla.meets_minimum
        === (bangla.count >= bangla.effective_min)
      && bangla.effective_min === 6,
    JSON.stringify({ c: bangla.count, s: bangla.state,
      min: bangla.effective_min }));
  ck('empty row waiting count 0',
    horror.count === 0 && horror.state === 'waiting');
  ck('rows stats sum to total',
    r.data.stats.showing + r.data.stats.waiting + r.data.stats.off
      === r.data.items.length, JSON.stringify(r.data.stats));
  for (let i = 0; i < 3; i++)
    await db.query(
      `INSERT INTO views (title_id, country_code) VALUES ($1,'BD')`,
      [alpha.id]);
  await db.query(
    `INSERT INTO views (title_id, country_code) VALUES ($1,' bd ')`,
    [beta.id]);
  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  top10 = r.data.items.find((x) => x.slug === 'top-10-bangladesh');
  ck('top10 BD count honest (2 titles, 4 BD views), showing',
    top10.count === 2 && top10.state === 'showing'
      && top10.titles[0].id === alpha.id
      && top10.titles[0].rank === 1
      && top10.top10.bd_views_total === 4
      && top10.top10.geo_header_seen === true,
    JSON.stringify({ c: top10.count, s: top10.state,
      meta: top10.top10 }));
  r = await call('GET', '/v1/public/home');
  ck('public home includes count>0 rows + Top 10 BD',
    (r.data.rows || []).some((x) => x.slug === 'top-10-bangladesh'
        && x.titles.length === 2)
      && (r.data.rows || []).some((x) => x.count > 0
        && x.state === 'showing'),
    JSON.stringify((r.data.rows || []).map((x) => x.slug)));

  // ---- 4: Sentry/R2 ready + backup copy one truth
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'sentry',
      dsn: `https://${'a'.repeat(32)}@o123.ingest.sentry.io/456` },
    cookie);
  ck('sentry save Ready', r.data.item.status === 'ready',
    JSON.stringify(r.data.item));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak',
      secret: 'sk', bucket: 'streamx',
      backupBucket: 'streamx-backup' }, cookie);
  ck('r2 save Ready', r.data.item.status === 'ready',
    JSON.stringify(r.data.item));
  await db.query(
    `INSERT INTO backups (status, storage, titles_count)
     VALUES ('created', 'not_connected', 3)`);
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('backup destination R2 + sentry connected (one truth)',
    r.data.r2_connected === true
      && r.data.backup_destination === 'r2'
      && r.data.sentry_connected === true,
    JSON.stringify({ r2: r.data.r2_connected,
      d: r.data.backup_destination, s: r.data.sentry_connected }));
  ck('old JSON copy label does not claim R2 not connected',
    !/R2 not connected/.test(r.data.copies[0].storage_label)
      && /not uploaded to R2/.test(r.data.copies[0].storage_label),
    JSON.stringify(r.data.copies[0].storage_label));
  r = await call('POST', '/v1/admin/system',
    { action: 'backup-now' }, cookie);
  ck('backup-now uploads to R2 with same truth fields',
    r.status === 201 && r.data.item.storage === 'uploaded_r2'
      && r.data.r2_connected === true
      && r.data.backup_destination === 'r2',
    JSON.stringify({ s: r.data.item?.storage,
      d: r.data.backup_destination }));

  // ---- 6: old pending anonymous request heals admin + badge
  await db.query(
    `INSERT INTO requests (title, year, status)
     VALUES ('Old Film', 2020, 'pending')`);
  r = await call('GET', '/v1/admin/requests', null, cookie);
  const adminReq = r.data.items.find((x) => x.title === 'Old Film');
  ck('admin request Added + badge 0 after heal',
    adminReq.status === 'fulfilled'
      && adminReq.status_label === 'Added'
      && adminReq.added === true && r.data.badge_count === 0,
    JSON.stringify({ s: adminReq.status, b: r.data.badge_count }));

  // ---- 7: home has no personal rows, stable on reload
  const h1 = await call('GET', '/v1/public/home');
  const h2 = await call('GET', '/v1/public/home');
  ck('home rows stable, no personal rows/personalized',
    !('personalized' in h1.data)
      && !h1.data.rows.some((x) => ['for-you',
        'continue-watching', 'because-you-watched'].includes(x.slug))
      && JSON.stringify(h1.data.rows.map((x) => x.slug))
        === JSON.stringify(h2.data.rows.map((x) => x.slug)),
    JSON.stringify(h1.data.rows.map((x) => x.slug)));

  console.log(`\n${pass} pass / ${fail} fail`);
  srv.close();
  await db.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
