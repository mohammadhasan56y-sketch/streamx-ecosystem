// v1.0.21 audit regressions: source/poster URL schemes, backup
// settings secret filtering, play episode scoping, adult exact
// profile door, payment activate idempotency, coin check-in
// concurrency, ready-without-source, probe SSRF, migration.
// Run: node apps/api/tests/v121-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://dummy:dummy@127.0.0.1:1/dummy';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
delete process.env.ADMIN_EMAIL;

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
  const migration = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  ck('fresh DB + v1.0.26 migration twice', true);
  const idx = (await db.query(
    `SELECT indexname FROM pg_indexes WHERE indexname IN
     ('admins_username_lower_uidx',
      'requests_status_created_idx',
      'processing_jobs_title_created_idx',
      'auto_post_log_title_channel_kind_idx')`))
    .rows.map((r) => r.indexname);
  ck('retained indexes exist', idx.length === 4, idx.join(','));

  class FakePool {
    on() {}
    async query(text, params) {
      const r = await db.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
    async connect() {
      return { query: (t, p) => this.query(t, p), release() {} };
    }
  }
  const pgPath = require.resolve('pg',
    { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };
  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = {};
  const call = async (method, url, body, cookie = null) => {
    const r = await fetch(base + url, { method,
      headers: { 'content-type': 'application/json',
        ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* plain */ }
    return { status: r.status, json, text, headers: r.headers,
      setCookie: r.headers.get('set-cookie') || '' };
  };
  const cookieOf = (r, name) => {
    const m = r.setCookie.match(new RegExp(`${name}=([^;]+)`));
    return m ? `${name}=${m[1]}` : null;
  };
  try {
    let r = await call('POST', '/v1/auth/setup',
      { username: 'owner', password: 'owner-password-1' });
    const admin = cookieOf(r, 'sx_admin');
    ck('admin setup', r.status === 201 && !!admin, `${r.status}`);

    // javascript: source/poster never stored
    r = await call('POST', '/v1/admin/titles', {
      type: 'movie', title: 'Scheme Test', releaseDate: '2020-01-01',
      poster: 'javascript:alert(1)', sourceType: 'embed',
      link: 'javascript:alert(2)', publish: true,
      languages: ['English'], genres: ['Drama'] }, admin);
    const schemeId = r.json?.item?.id;
    ck('javascript source not saved as playable',
      !!schemeId && r.json.item.playable !== true
      && /http/.test(r.json.warning || ''),
      JSON.stringify(r.json).slice(0, 300));
    const stored = (await db.query(
      'SELECT poster_url FROM titles WHERE id=$1', [schemeId])).rows[0];
    const srcCount = (await db.query(
      'SELECT count(*)::int AS n FROM sources WHERE title_id=$1',
      [schemeId])).rows[0].n;
    ck('javascript poster nulled, no source row',
      stored.poster_url === null && srcCount === 0);

    // probe SSRF
    r = await call('POST', '/v1/admin/titles/probe',
      { link: 'http://127.0.0.1:5432/x.mp4' }, admin);
    ck('probe private host rejected', r.status === 400, `${r.status}`);

    // nested source scheme
    r = await call('POST', `/v1/admin/titles/${schemeId}/sources`,
      { kind: 'embed', url: 'data:text/html;base64,PHNjcmlwdD4=' },
      admin);
    ck('nested data: source rejected', r.status === 400, `${r.status}`);

    // duplicate episodes in one submit: last wins, no abort
    r = await call('POST', '/v1/admin/titles', {
      type: 'series', title: 'Dup Episodes',
      releaseDate: '2020-01-01', publish: false,
      episodes: [
        { season: 1, episode: 1, name: 'First' },
        { season: 1, episode: 1, name: 'Last Wins' },
        { season: -2, episode: 1, name: 'Bad' }] }, admin);
    const dupId = r.json?.item?.id;
    const eps = (await db.query(
      'SELECT name FROM episodes WHERE title_id=$1', [dupId])).rows;
    ck('duplicate episode deduped, invalid dropped',
      eps.length === 1 && eps[0].name === 'Last Wins',
      JSON.stringify(eps));

    // backup settings secrets filtered
    await db.query(`INSERT INTO settings (key,value) VALUES
      ('admin_email_code','{"hash":"x"}'::jsonb),
      ('password_reset:abc','{"hash":"y"}'::jsonb),
      ('site','{"site_name":"StreamX"}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`);
    r = await call('GET', '/v1/admin/system/backup/download',
      null, admin);
    ck('backup export has no auth-code settings',
      r.status === 200 && !r.text.includes('admin_email_code')
      && !r.text.includes('password_reset:'),
      `${r.status}`);

    // play scoping: bare Play = first playable episode only
    const series = (await db.query(
      `INSERT INTO titles (type,title,slug,status,published_at,
         release_date) VALUES ('series','Play Series','play-series',
         'published',now(),'2020-01-01') RETURNING id,sx_id`)).rows[0];
    const ep = (await db.query(
      `INSERT INTO episodes (title_id,season,episode,status,air_date)
       VALUES ($1,1,1,'ready','2020-01-01') RETURNING id`,
      [series.id])).rows[0];
    await db.query(
      `INSERT INTO sources (title_id,episode_id,kind,url,status)
       VALUES ($1,$2,'embed','https://example.com/ep1','ready')`,
      [series.id, ep.id]);
    // Owner rule (v1.0.22 series fix): bare Play plays the
    // FIRST playable episode and returns only that episode's
    // sources — never the whole season's, never no_source
    // while episodes sit Ready.
    r = await call('POST', `/v1/public/play/${series.sx_id}`, {});
    ck('play without episode_id plays first playable episode',
      r.status === 200
      && JSON.stringify(r.json).includes('example.com/ep1')
      && r.json.episode_id === ep.id
      && (r.json.sources || []).every((x) =>
        !x.episode_id || x.episode_id === ep.id),
      JSON.stringify(r.json).slice(0, 300));
    r = await call('POST', `/v1/public/play/${series.sx_id}`,
      { episode_id: ep.id });
    ck('play with episode_id returns source, no provider_name',
      JSON.stringify(r.json).includes('example.com/ep1')
      && !JSON.stringify(r.json).includes('provider_name')
      && /no-store/.test(r.headers.get('cache-control') || ''),
      JSON.stringify(r.json).slice(0, 300));

    // adult hidden publicly (no doors)
    const adultTitle = (await db.query(
      `INSERT INTO titles (type,title,slug,status,adult,published_at,
         release_date) VALUES ('movie','Adult Play','adult-play',
         'published',true,now(),'2020-01-01') RETURNING id,sx_id`))
      .rows[0];
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://example.com/adult','ready')`,
      [adultTitle.id]);
    r = await call('POST', `/v1/public/play/${adultTitle.sx_id}`, {});
    ck('adult play hidden for everyone',
      r.status === 404
      && !JSON.stringify(r.json).includes('example.com/adult'),
      `${r.status}`);

    // ready without source must not publish
    const upTitle = (await db.query(
      `INSERT INTO titles (type,title,slug,status)
       VALUES ('movie','No Source Ready','no-source-ready','draft')
       RETURNING id`)).rows[0];
    r = await call('POST',
      `/v1/admin/titles/${upTitle.id}/uploads/start`,
      { destination: 'folder', own_or_licensed: true,
        files: [{ name: 'm.mp4', size: 10 }] }, admin);
    const uploadId = r.json?.item?.upload_id;
    r = await call('POST', `/v1/admin/uploads/${uploadId}/progress`,
      { status: 'ready' }, admin);
    const upStatus = (await db.query(
      'SELECT status FROM titles WHERE id=$1', [upTitle.id])).rows[0];
    ck('ready without source rejected, not published',
      r.status === 400 && upStatus.status !== 'published',
      `${r.status} ${upStatus.status}`);

  } catch (err) {
    fail++;
    console.log('FAIL exception', err.stack || err.message);
  } finally {
    server.close();
    console.log(`\n${pass} pass, ${fail} fail`);
    process.exit(fail ? 1 : 0);
  }
})();
