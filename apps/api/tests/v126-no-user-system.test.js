// v1.0.26: user authentication removed completely — no
// login/signup/coin/profile/history/notification/comment/
// premium/ads/announcement/app user system. Public site is
// anonymous (catalog/play/requests), manual-Adult titles are
// hidden + hero off, flagged own/licensed MP4 downloads are
// public, admin auth/security/IP-bans/backup stay.
// Run: node apps/api/tests/v126-no-user-system.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const exists = (p) => fs.existsSync(path.join(ROOT, p));

  // ---- static: removed files / mounts / schema ---------------
  for (const p of [
    'apps/api/src/routes/user',
    'apps/api/src/routes/public/comments.js',
    'apps/api/src/routes/public/guest.js',
    'apps/api/src/routes/admin/comments.js',
    'apps/api/src/routes/admin/users.js',
    'apps/api/src/routes/admin/premiumCoin.js',
    'apps/api/src/routes/admin/announcements.js',
    'apps/api/src/routes/admin/ads.js',
    'apps/api/src/routes/admin/adminApp.js',
    'apps/api/src/middleware/requireUser.js',
    'apps/api/src/services/auth/userSession.js',
    'apps/api/src/services/auth/profiles.js',
    'apps/api/src/services/auth/guestMode.js',
    'apps/api/src/services/catalog/access.js',
    'apps/api/src/services/catalog/loginWall.js',
    'apps/api/src/services/catalog/personalized.js',
    'apps/api/src/services/catalog/match.js',
    'apps/api/src/services/catalog/slides.js',
    'apps/api/src/services/payment',
    'apps/api/src/services/notifications',
  ]) ck(`removed: ${p}`, !exists(p));
  const appSrc = read('apps/api/src/app.js');
  ck('app.js mounts no user/removed routers',
    !/routes\/(user|admin\/(users|comments|premiumCoin|announcements|ads|adminApp)|public\/(comments|guest))/.test(appSrc));
  const fresh = read('db/fresh-database.sql');
  ck('fresh schema has no user-system tables',
    !/CREATE TABLE IF NOT EXISTS (users|profiles|user_sessions|guest_sessions|notifications|comments|premium_|coin_|payments|referrals|announcements|ad_|adult_grants|watch_|my_list|likes|reminders|request_votes|app_events)/.test(fresh));
  ck('fresh schema seeds no personal rows / removed settings',
    !fresh.includes("'for-you'") && !fresh.includes("('coin'")
    && !fresh.includes("('premium'") && !fresh.includes("('ads'"));
  const mig = read('db/migrations/v1.0.26-api-db.sql');
  ck('migration drops user tables + obsolete settings',
    mig.includes('DROP TABLE IF EXISTS users CASCADE')
    && mig.includes('DROP TABLE IF EXISTS comments CASCADE')
    && mig.includes("key IN ('coin'"));

  // ---- DB (PGlite) + API --------------------------------------
  let dbRef = null;
  class FakePool {
    on() {}
    async query(text, params) {
      const r = await dbRef.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
    async connect() {
      return { query: (t, p) => this.query(t, p), release() {} };
    }
  }
  const pgPath = require.resolve('pg',
    { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };
  let PGlite;
  try { ({ PGlite } = await import('@electric-sql/pglite')); }
  catch {
    const { createRequire } = require('module');
    const req = createRequire(process.env.PGLITE_PATH
      || '/tmp/pglite-test/package.json');
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
  }
  const db = new PGlite(); dbRef = db;
  await db.exec(fresh.replace(/CREATE EXTENSION[^;]+;/, ''));
  const tables = (await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public'`)).rows.map((r) => r.table_name);
  ck('fresh DB: admin/catalog tables exist, user tables do not',
    tables.includes('admins') && tables.includes('titles')
    && tables.includes('requests') && !tables.includes('users')
    && !tables.includes('comments') && !tables.includes('profiles'),
    tables.join(','));
  const settingKeys = (await db.query(
    'SELECT key FROM settings')).rows.map((r) => r.key);
  ck('fresh DB: no obsolete settings keys',
    !settingKeys.some((k) => ['coin', 'referral', 'guest',
      'premium', 'ads', 'announcement_rotation', 'comments',
      'app'].includes(k)), settingKeys.join(','));

  const title = async (cols) => (await db.query(
    `INSERT INTO titles (${Object.keys(cols).join(',')})
     VALUES (${Object.keys(cols).map((_, i) => `$${i + 1}`).join(',')})
     RETURNING *`, Object.values(cols))).rows[0];
  const base = { type: 'movie', release_date: '2020-01-01',
    status: 'published', published_at: new Date().toISOString() };
  const normal = await title({ ...base, title: 'Normal One',
    slug: 'normal-one' });
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/n','ready')`,
    [normal.id]);
  const adult = await title({ ...base, title: 'Adult One',
    slug: 'adult-one', adult: true, hero: true });
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/a','ready')`,
    [adult.id]);
  await db.query(`INSERT INTO hero_slides (page,title_id,sort_order)
    VALUES ('home',$1,0)`, [adult.id]);
  const dl = await title({ ...base, title: 'Download One',
    slug: 'download-one', download_enabled: true,
    own_or_licensed: true });
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/d','ready')`,
    [dl.id]);
  await db.query(`INSERT INTO download_links
      (title_id,quality,url,format) VALUES
      ($1,'720p','https://files.example/d-720.mp4','mp4'),
      ($1,'1080p','https://files.example/d-1080.mkv','mkv')`,
    [dl.id]);
  await db.query(`UPDATE settings SET value =
    '{"enabled":true,"website":true,"gate":"everyone"}'::jsonb
    WHERE key='download'`);

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const srv = app.listen(0);
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json',
    origin: 'https://streamx-admin-testing.vercel.app',
    'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie) => {
    const r = await fetch(baseUrl + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  // Removed endpoints are really gone (404), not disabled stubs.
  for (const [method, p, body] of [
    ['GET', '/v1/user/me'], ['POST', '/v1/user/login', {}],
    ['POST', '/v1/user/register', {}],
    ['GET', '/v1/user/profiles'], ['GET', '/v1/user/my-list'],
    ['GET', '/v1/user/history'], ['GET', '/v1/user/notifications'],
    ['GET', '/v1/user/premium'], ['GET', '/v1/user/coin'],
    ['GET', '/v1/public/announcements'],
    ['GET', '/v1/public/ads-config'], ['GET', '/v1/public/plans'],
    ['GET', '/v1/public/login-wall'], ['GET', '/v1/public/app-config'],
    ['GET', '/v1/public/comments'], ['GET', '/v1/public/personalized'],
    ['POST', '/v1/public/guest', {}],
  ]) {
    const r = await call(method, p, body);
    ck(`removed endpoint ${method} ${p} = 404`, r.status === 404,
      String(r.status));
  }

  // Anonymous public catalog/play; Adult hidden everywhere.
  let r = await call('GET', '/v1/public/home');
  const homeTitles = JSON.stringify(r.data);
  ck('home anonymous, no Adult, no personalized/announcements',
    r.status === 200 && homeTitles.includes('Normal One')
    && !homeTitles.includes('Adult One')
    && !('personalized' in r.data) && !('announcements' in r.data)
    && !('adult_allowed' in r.data));
  ck('home hero excludes Adult slide',
    !(r.data.hero || []).some((t) => t.id === adult.id));
  r = await call('GET', '/v1/public/catalog?type=adult');
  ck('catalog type=adult rejected', r.status === 400, String(r.status));
  r = await call('GET', `/v1/public/title/${adult.sx_id}`);
  ck('Adult detail = 404', r.status === 404, String(r.status));
  r = await call('POST', `/v1/public/play/${adult.id}`, {});
  ck('Adult play = 404', r.status === 404, String(r.status));
  r = await call('POST', `/v1/public/play/${normal.id}`, {});
  ck('anonymous play works', r.status === 200
    && !!r.data.source, JSON.stringify(r.data).slice(0, 200));
  const viewCols = (await db.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name='views'`)).rows.map((x) => x.column_name);
  ck('views store no identity columns',
    !viewCols.includes('user_id') && !viewCols.includes('guest_key'));

  // Flagged own/licensed MP4 download is public; MKV/embed never.
  r = await call('GET', `/v1/public/title/${dl.sx_id}`);
  // v1.0.30: download backend OFF — detail serves none.
  ck('detail downloads: disabled, no comments_count',
    r.status === 200 && r.data.downloads.length === 0
    && r.data.download_disabled === true
    && !('comments_count' in r.data),
    JSON.stringify(r.data.downloads));
  r = await call('GET', `/v1/public/title/${normal.sx_id}`);
  ck('unflagged title has no downloads',
    r.status === 200 && r.data.downloads.length === 0);

  // Anonymous requests: search + submit + duplicate count.
  r = await call('GET', '/v1/public/request-search?q=Some+Film');
  ck('request-search anonymous', r.status === 200
    && Array.isArray(r.data.items), String(r.status));
  r = await call('POST', '/v1/public/requests',
    { title: 'Wanted Film', year: 2024, type: 'movie' });
  ck('request submit anonymous 201, no user_id',
    r.status === 201 && r.data.item.request_count === 1
    && !('user_id' in r.data.item), JSON.stringify(r.data).slice(0, 200));
  r = await call('POST', '/v1/public/requests',
    { title: 'Wanted Film', year: 2024, type: 'movie' });
  ck('duplicate request bumps count',
    r.status === 200 && r.data.already_requested === true
    && r.data.item.request_count === 2,
    JSON.stringify(r.data).slice(0, 200));

  // Presence anonymous.
  r = await call('POST', '/v1/public/presence',
    { session_id: 'tab-session-1', page: '/home' });
  ck('presence anonymous heartbeat', r.status === 200
    && !('guest' in r.data), JSON.stringify(r.data));

  // Site config carries no guest mode.
  r = await call('GET', '/v1/public/site-config');
  ck('site-config has no guest fields', r.status === 200
    && !('guest_enabled' in r.data) && !('guest' in r.data));

  // Admin auth + retained admin surfaces.
  r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('admin setup still works', r.status === 201, String(r.status));
  for (const p of ['/v1/admin/users', '/v1/admin/comments',
    '/v1/admin/premium-coin', '/v1/admin/announcements',
    '/v1/admin/ads', '/v1/admin/app']) {
    const rr = await call('GET', p, null, cookie);
    ck(`removed admin endpoint GET ${p} = 404`, rr.status === 404,
      String(rr.status));
  }
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard: online/plays/titles, no users/comments',
    r.status === 200 && r.data.stats.online_now >= 1
    && r.data.stats.total_titles >= 3
    && !('users' in r.data.stats)
    && !('comments' in (r.data.alert_counts || {})),
    JSON.stringify(r.data.stats));
  r = await call('GET', '/v1/admin/requests', null, cookie);
  ck('admin requests list anonymous request',
    r.status === 200 && r.data.items.some(
      (i) => i.title === 'Wanted Film' && i.request_count === 2
        && !i.requester_name),
    JSON.stringify(r.data.items).slice(0, 200));
  r = await call('POST', '/v1/admin/ip-bans',
    { action: 'ban', ip: '203.0.113.9', reason: 'test' }, cookie);
  ck('IP ban works from security', r.status === 200
    && r.data.banned === '203.0.113.9', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/ip-bans',
    { action: 'unban', ip: '203.0.113.9' }, cookie);
  ck('IP unban works', r.status === 200
    && r.data.unbanned === '203.0.113.9');
  r = await call('GET', '/v1/admin/security', null, cookie);
  ck('admin security loads', r.status === 200
    && Array.isArray(r.data.sessions), String(r.status));
  r = await call('POST', '/v1/admin/system/backup', {}, cookie);
  ck('backup created, counts carry no users',
    (r.status === 200 || r.status === 201)
    && !('users' in (r.data.counts || {}))
    && !('comments' in (r.data.counts || {})),
    JSON.stringify(r.data.counts));
  // Adult marking forces hero off through the admin API.
  r = await call('PUT', `/v1/admin/titles/${normal.id}`,
    { adult: true, hero: true }, cookie);
  ck('marking Adult forces hero off',
    r.status === 200 && r.data.item.adult === true
    && r.data.item.hero === false,
    JSON.stringify(r.data.item).slice(0, 200));
  await db.query('UPDATE titles SET adult=false WHERE id=$1',
    [normal.id]);

  // ---- migration on a simulated pre-v1.0.26 DB ----------------
  const db2 = new PGlite();
  await db2.exec(fresh.replace(/CREATE EXTENSION[^;]+;/, ''));
  await db2.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text, name text);
    CREATE TABLE profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id));
    CREATE TABLE user_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id));
    CREATE TABLE guest_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      guest_key text);
    CREATE TABLE comments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      body text);
    CREATE TABLE notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title text);
    CREATE TABLE premium_plans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      slug text);
    CREATE TABLE coin_wallets (user_id uuid PRIMARY KEY);
    CREATE TABLE announcements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title text);
    CREATE TABLE ad_placements (slug text PRIMARY KEY, name text);
    CREATE TABLE watch_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE my_list (title_id uuid);
    CREATE TABLE app_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    ALTER TABLE requests ADD COLUMN user_id uuid REFERENCES users(id);
    ALTER TABLE views ADD COLUMN user_id uuid;
    ALTER TABLE views ADD COLUMN guest_key text;
    ALTER TABLE presence_sessions ADD COLUMN user_id uuid;
    ALTER TABLE presence_sessions ADD COLUMN is_guest boolean DEFAULT true;
    ALTER TABLE passkeys ADD COLUMN user_id uuid;
    ALTER TABLE passkeys ALTER COLUMN admin_id DROP NOT NULL;
    ALTER TABLE moderation_records ADD COLUMN user_id uuid;
    ALTER TABLE moderation_records ADD COLUMN user_name text;
    ALTER TABLE moderation_records ADD COLUMN user_email text;
    ALTER TABLE rows ADD COLUMN is_personal boolean DEFAULT false;
    ALTER TABLE backups ADD COLUMN users_count int;
    INSERT INTO users (email,name) VALUES ('a@example.com','A');
    INSERT INTO requests (title,request_count) VALUES ('Keep Me',3);
    INSERT INTO moderation_records (kind,status,title)
      VALUES ('request','dismissed','Keep Record');
    INSERT INTO rows (slug,name,page,row_group,sort_order,min_titles)
      VALUES ('for-you','For You','home','personal',-3,1);
    INSERT INTO settings (key,value) VALUES
      ('coin','{}'),('premium','{}'),('ads','{}'),('app','{}'),
      ('guest','{"enabled":true}')
    ON CONFLICT (key) DO NOTHING;
    UPDATE settings SET value =
      '{"enabled":true,"website":true,"app":true,"who":"premium"}'::jsonb
      WHERE key='download';
  `);
  // moderation kind check in fresh is request-only; simulate old
  // comment record by relaxing then inserting.
  await db2.exec(`
    ALTER TABLE moderation_records
      DROP CONSTRAINT moderation_records_kind_check;
    INSERT INTO moderation_records (kind,status,title)
      VALUES ('comment','rejected','Drop Record');
  `);
  await db2.exec(mig);
  await db2.exec(mig); // idempotent
  const t2 = (await db2.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public'`)).rows.map((x) => x.table_name);
  ck('migration drops user tables, keeps catalog/requests',
    !t2.includes('users') && !t2.includes('profiles')
    && !t2.includes('comments') && !t2.includes('premium_plans')
    && !t2.includes('app_events') && t2.includes('titles')
    && t2.includes('requests') && t2.includes('admins'),
    t2.join(','));
  const kept = (await db2.query(
    `SELECT title,request_count FROM requests`)).rows;
  ck('migration keeps anonymous requests + count',
    kept.length === 1 && kept[0].title === 'Keep Me'
    && kept[0].request_count === 3, JSON.stringify(kept));
  const recs = (await db2.query(
    'SELECT kind,title FROM moderation_records')).rows;
  ck('migration keeps request records, drops comment records',
    recs.length === 1 && recs[0].kind === 'request',
    JSON.stringify(recs));
  const cols2 = (await db2.query(
    `SELECT table_name,column_name FROM information_schema.columns
     WHERE table_schema='public'`)).rows;
  ck('migration drops user columns from retained tables',
    !cols2.some((c) => c.column_name === 'user_id')
    && !cols2.some((c) => c.column_name === 'guest_key')
    && !cols2.some((c) => c.column_name === 'is_personal')
    && !cols2.some((c) => c.column_name === 'users_count'));
  const keys2 = (await db2.query(
    'SELECT key,value FROM settings')).rows;
  const dlSetting = keys2.find((k) => k.key === 'download');
  ck('migration deletes obsolete settings, download everyone',
    !keys2.some((k) => ['coin', 'premium', 'ads', 'app', 'guest']
      .includes(k.key))
    && dlSetting.value.gate === 'everyone'
    && dlSetting.value.enabled === true
    && !('app' in dlSetting.value) && !('who' in dlSetting.value),
    JSON.stringify(dlSetting));
  const rows2 = (await db2.query('SELECT slug FROM rows')).rows;
  ck('migration deletes personal rows',
    !rows2.some((x) => x.slug === 'for-you'));

  srv.close();
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
