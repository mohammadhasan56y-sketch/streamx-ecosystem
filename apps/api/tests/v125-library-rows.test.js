// v1.0.25: Library partition (All=published ready only,
// Draft/Processing/Failed/Broken/Missing/Upcoming/Trash own
// tabs), Logs endpoint (masked), Retry failed->processing,
// New on StreamX/New Animation row removed everywhere,
// auto row detect (API autoRowRefs + admin detectAutoRows),
// every admin page full-cover shell.
// Run: node apps/api/tests/v125-library-rows.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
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

  // ---- static: full-cover shell + no New row in UI lists ----
  const shell = read('apps/admin/components/shell/AdminShell.jsx');
  ck('AdminShell: every page content-wide by default',
    /content content-wide/.test(shell));
  for (const p of ['apps/admin/app/rows/page.jsx',
    'apps/admin/features/content/add-content/constants.js',
    'apps/web/features/catalog/catalog-data.js']) {
    const src = read(p);
    ck(`${p}: no New row def`,
      !/'New on StreamX'|'New Animation'|title: animationOnly \? 'New/.test(src));
  }
  const libPage = read('apps/admin/app/library/page.jsx');
  ck('Library: Logs button + popup, Edit only in menu',
    libPage.includes('Logs') && libPage.includes('/logs')
    && !/btn sm" onClick=\{\(\) => editTitle\(t\)\}>Edit/.test(libPage));

  // ---- admin detectAutoRows + library-tabs inTab ------------
  const constants = await import(path.join(ROOT,
    'apps/admin/features/content/add-content/constants.js'));
  const detect = constants.detectAutoRows;
  let rows = detect({ type: 'Movie', country: 'India',
    original: 'Bangla', langs: ['Bangla'], genres: ['Drama'],
    ott: ['Netflix'], dubs: [], rating: 9 });
  ck('detect: Kolkata Bangla + OTT + Drama, no Hollywood/New',
    rows.includes('Kolkata Bangla') && rows.includes('OTT Platform')
    && rows.includes('Drama') && !rows.includes('Hollywood')
    && !rows.some((r) => /New on/.test(r)), rows.join(','));
  rows = detect({ type: 'Series', country: 'South Korea',
    original: 'Korean', langs: ['Korean'], genres: ['Action'],
    ott: [], dubs: ['Bangla', 'Hindi'] });
  ck('detect: Korean Bangla Dub + Hindi Dub',
    rows.includes('Korean Bangla Dub') && rows.includes('Hindi Dub')
    && !rows.includes('Korean'), rows.join(','));
  rows = detect({ type: 'Movie', country: 'India',
    original: 'Hindi', langs: ['Hindi'], genres: ['Comedy'],
    ott: [], dubs: ['Hindi'] });
  ck('detect: Bollywood, original Hindi is not Hindi Dub',
    rows.includes('Bollywood') && !rows.includes('Hindi Dub'),
    rows.join(','));
  const tabs = await import(path.join(ROOT,
    'apps/admin/features/content/library/library-tabs.js'));
  const ready = { type: 'movie', status: 'ready', has_source: true };
  const draft = { type: 'movie', status: 'draft' };
  const proc = { type: 'movie', status: 'processing',
    processing_status: 'processing' };
  const failed = { type: 'movie', status: 'draft',
    processing_status: 'failed' };
  ck('inTab: All ready only; draft/processing/failed own tabs',
    tabs.inTab(ready, 'all') && !tabs.inTab(draft, 'all')
    && !tabs.inTab(proc, 'all') && !tabs.inTab(failed, 'all')
    && tabs.inTab(draft, 'draft') && !tabs.inTab(proc, 'draft')
    && tabs.inTab(proc, 'processing') && !tabs.inTab(failed, 'processing')
    && tabs.inTab(failed, 'failed'));
  ck('tabs list has Draft/Processing/Failed separate',
    ['draft', 'processing', 'failed'].every((id) =>
      tabs.TABS.some(([t]) => t === id)));

  // ---- API autoRowRefs (pg mocked first: rowAssignment
  // loads the DB module, which must never see a real pg) ----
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
  const { autoRowRefs } = require(path.join(ROOT,
    'apps/api/src/services/catalog/rowAssignment.js'));
  rows = autoRowRefs({ type: 'movie', country: 'United States',
    original_language: 'English', languages: ['English'],
    genres: ['Action'], ott_platforms: ['Netflix'],
    dub_languages: ['Bangla'] });
  ck('autoRowRefs: Hollywood Bangla Dub, no New',
    rows.includes('Hollywood Bangla Dub')
    && !rows.some((r) => /New on|New Animation/.test(r)),
    rows.join(','));

  // ---- DB + API ----------------------------------------------
  let PGlite;
  try { ({ PGlite } = await import('@electric-sql/pglite')); }
  catch {
    const { createRequire } = require('module');
    const req = createRequire(process.env.PGLITE_PATH
      || '/tmp/pglite-test/package.json');
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
  }
  const db = new PGlite(); dbRef = db;
  await db.exec(read('db/fresh-database.sql')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  await db.exec(read('db/migrations/v1.0.23-api-db.sql'));
  // Simulate a live DB that still has the removed rows, then
  // the v1.0.25 migration must delete them (idempotent).
  await db.exec(`INSERT INTO rows (slug,name,page,row_group,sort_order)
    VALUES ('new-on-streamx','New on StreamX','home','top',1),
           ('new-animation','New Animation','animation','top',1)
    ON CONFLICT (slug) DO NOTHING`);
  const mig = read('db/migrations/v1.0.25-api-db.sql');
  await db.exec(mig); await db.exec(mig);
  let n = (await db.query(`SELECT count(*)::int AS n FROM rows
    WHERE slug LIKE '%new-on-streamx' OR slug='new-animation'`)).rows[0].n;
  ck('migration removes New rows, idempotent', n === 0, String(n));

  const title = async (cols) => (await db.query(
    `INSERT INTO titles (${Object.keys(cols).join(',')})
     VALUES (${Object.keys(cols).map((_, i) => `$${i + 1}`).join(',')})
     RETURNING *`, Object.values(cols))).rows[0];
  const base = { type: 'movie', release_date: '2020-01-01' };
  const readyT = await title({ ...base, title: 'Ready One',
    slug: 'ready-one', status: 'published' });
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/r','ready')`, [readyT.id]);
  await title({ ...base, title: 'Draft One', slug: 'draft-one',
    status: 'draft' });
  await title({ ...base, title: 'Processing One',
    slug: 'processing-one', status: 'processing',
    processing_status: 'processing', processing_progress: 40 });
  const failedT = await title({ ...base, title: 'Failed One',
    slug: 'failed-one', status: 'draft',
    processing_status: 'failed', processing_progress: 30,
    processing_note: 'Remote link https://secret.example/x.mkv HTTP 404' });
  const up = (await db.query(`INSERT INTO uploads
    (title_id,kind,destination,provider,remote_url,status,progress_pct)
    VALUES ($1,'video','bunny','bunny',
      'https://secret.example/x.mkv','failed',30) RETURNING *`,
    [failedT.id])).rows[0];
  await db.query(`INSERT INTO processing_jobs
    (title_id,upload_id,step,progress_pct,provider,error)
    VALUES ($1,$2,'failed',30,'bunny',
      'fetch https://secret.example/x.mkv failed')`,
    [failedT.id, up.id]);
  await title({ ...base, title: 'Upcoming One', slug: 'upcoming-one',
    status: 'upcoming', release_date: '2099-01-01' });
  await title({ ...base, title: 'Trash One', slug: 'trash-one',
    status: 'trash' });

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
  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);
  const list = async (tab) => (await call('GET',
    `/v1/admin/titles?tab=${tab}&per_page=100`, null, cookie)).data;
  const names = (d) => (d.items || []).map((i) => i.title);

  let d = await list('all');
  ck('tab=all published ready only',
    names(d).join() === 'Ready One' && d.counts.all === 1
    && d.counts.total === 5, JSON.stringify(names(d)));
  d = await list('draft');
  ck('tab=draft only draft', names(d).join() === 'Draft One',
    JSON.stringify(names(d)));
  d = await list('processing');
  ck('tab=processing only processing',
    names(d).join() === 'Processing One', JSON.stringify(names(d)));
  d = await list('failed');
  ck('tab=failed only failed', names(d).join() === 'Failed One',
    JSON.stringify(names(d)));
  d = await list('upcoming');
  ck('tab=upcoming only upcoming', names(d).join() === 'Upcoming One');
  d = await list('trash');
  ck('tab=trash only trash', names(d).join() === 'Trash One');
  ck('counts draft/processing/failed separate',
    d.counts.draft === 1 && d.counts.processing === 1
    && d.counts.failed === 1 && d.counts.draft_processing === 3,
    JSON.stringify(d.counts));

  // Logs: SX id, masked URL, newest first, 404 honest.
  r = await call('GET', `/v1/admin/titles/${failedT.sx_id}/logs`,
    null, cookie);
  const logText = JSON.stringify(r.data || {});
  ck('logs by SX id, URL masked, has stage/error',
    r.status === 200 && (r.data.items || []).length > 0
    && !logText.includes('secret.example')
    && /Failed|failed/.test(logText), logText.slice(0, 300));
  r = await call('GET', '/v1/admin/titles/SX999999/logs', null, cookie);
  ck('logs unknown title 404', r.status === 404, String(r.status));

  // Retry (v1.0.30): Bunny is not connected in this seed, so
  // retry must refuse honestly and the title stays Failed —
  // the old fake flip to Processing is gone.
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: failedT.id }, cookie);
  const after = (await db.query(
    'SELECT status,processing_status FROM titles WHERE id=$1',
    [failedT.id])).rows[0];
  const job = (await db.query(
    `SELECT step,error FROM processing_jobs WHERE title_id=$1
     ORDER BY created_at DESC LIMIT 1`, [failedT.id])).rows[0];
  ck('retry failed (Bunny not connected): honest refusal',
    r.status === 409 && after.processing_status === 'failed'
    && job.step === 'failed',
    JSON.stringify({ status: r.status, after, job }));
  d = await list('failed');
  ck('after refused retry still in Failed tab',
    names(d).includes('Failed One'), JSON.stringify(names(d)));
  d = await list('processing');
  ck('after refused retry not in Processing tab',
    !names(d).includes('Failed One'), JSON.stringify(names(d)));

  r = await call('GET', '/v1/admin/rows?page=home', null, cookie);
  ck('admin rows: no New row',
    !(r.data.items || []).some((x) => /new-on-streamx/.test(x.slug)));
  r = await call('GET', '/v1/public/home');
  ck('public home: no New row',
    !(r.data.rows || []).some((x) => /new-on-streamx/.test(x.slug || '')));

  console.log(`\n${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
