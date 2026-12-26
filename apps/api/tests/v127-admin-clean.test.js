// v1.0.27 admin clean (owner 2026-12-25): Site/SEO has no
// sitemap/address management, Security pages are dedicated
// links each loading only its own API section, Dashboard recent
// activity is 7 rows (owner 2026-12-26, was 8), Rows page has
// no row/home preview or hero slide-order UI (API unchanged),
// Today's tasks come from the real counts
// pipeline with dedicated links, storage worker status is not
// duplicated. Public site untouched (one public sitemap.xml
// still builds itself).
// Run: node apps/api/tests/v127-admin-clean.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test';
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

  // ---- static: admin UI ---------------------------------------
  const site = read('apps/admin/app/site-seo/page.jsx');
  ck('site-seo: no sitemap card / addresses card / regenerate',
    !site.includes('Sitemap') && !site.includes('Addresses')
    && !site.includes('sitemap-movies') && !site.includes('Regenerate'));
  ck('site-seo: site/SEO/brand/docs stay',
    site.includes('Site name') && site.includes('Google Analytics')
    && site.includes('Brand') && site.includes('Terms & Conditions'));
  const siteApi = read('apps/api/src/routes/admin/siteSeo.js');
  ck('site-seo API: no sitemap payload / regenerate / addresses',
    !siteApi.includes('sitemapPayload')
    && !siteApi.includes('regenerateSitemap')
    && !siteApi.includes('domain.addresses'));
  for (const slug of ['sessions', 'login-activity',
      'sign-in-methods', 'audit-log'])
    ck(`security dedicated route /security/${slug}`,
      exists(`apps/admin/app/security/${slug}/page.jsx`));
  const sec = read('apps/admin/features/system/security/SecurityPage.jsx');
  ck('security tabs are dedicated links, section-only load',
    sec.includes("'/security/sessions'")
    && sec.includes("'/security/login-activity'")
    && sec.includes("'/security/sign-in-methods'")
    && sec.includes("'/security/audit-log'")
    && sec.includes('useResource(`security/${tab}`)')
    && sec.includes('prefetchResource'));
  ck('security: old ?tab= link redirects to dedicated page',
    sec.includes("params.get('tab')") && sec.includes('router.replace'));
  const dash = read('apps/admin/app/dashboard/page.jsx');
  ck('dashboard recent activity capped at 8 in UI + skeleton',
    dash.includes('out.length >= 8')
    && dash.includes('rows={8} label="Loading activity'));
  ck('dashboard worker: Not connected said once (badge only)',
    !dash.includes('`Not connected${'));
  const dashApi = read('apps/api/src/routes/admin/dashboard.js');
  ck('dashboard API activity capped at 7 + tasks pipeline',
    dashApi.includes('out.length >= 7')
    && !dashApi.includes('out.length >= 8')
    && dashApi.includes('todayTasks')
    && dashApi.includes("href: '/library/failed'")
    && dashApi.includes("href: '/library/broken'")
    && dashApi.includes("href: '/requests'"));
  const rowsPage = read('apps/admin/app/rows/page.jsx');
  ck('rows: no row/home preview or hero order UI',
    !rowsPage.includes('sx3-preview') && !rowsPage.includes('previewRows')
    && !rowsPage.includes('sx3-stage') && !rowsPage.includes('sx3-slots')
    && !rowsPage.includes('Hero slot') && !rowsPage.includes('manual slides')
    && !rowsPage.includes('Move up') && !rowsPage.includes('previewRows'));
  ck('rows: hero On/Off + row state + structure stay, API kept',
    rowsPage.includes('label="Hero"')
    && rowsPage.includes("action: 'hero'")
    && rowsPage.includes('slides: curSlots')
    && rowsPage.includes('Page structure')
    && read('apps/api/src/routes/admin/rows.js').includes("b.action === 'hero'"));
  ck('version 1.0.35 everywhere',
    ['package.json', 'apps/admin/package.json', 'apps/api/package.json',
     'apps/web/package.json', 'apps/worker/package.json']
      .every((p) => read(p).includes('"version": "1.0.35"')));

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
  await db.exec(read('db/fresh-database.sql')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  // One broken + one failed + one pending request + episode due
  // today (Dhaka) so every task kind fires.
  const mk = async (title, extra = {}) => (await db.query(
    `INSERT INTO titles (title,slug,type,release_date,status,
       published_at,processing_status)
     VALUES ($1,$2,'movie','2020-01-01',$3,$4,$5) RETURNING *`,
    [title, title.toLowerCase().replace(/\s+/g, '-'),
     extra.status || 'published',
     extra.status === 'draft' ? null : new Date().toISOString(),
     extra.processing || 'ready'])).rows[0];
  const broken = await mk('Broken One');
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/b','broken')`,
    [broken.id]);
  await mk('Failed One', { status: 'draft', processing: 'failed' });
  const series = await mk('Series One');
  await db.query(`INSERT INTO episodes
      (title_id,season,episode,air_date)
     VALUES ($1,1,2,(now() AT TIME ZONE 'Asia/Dhaka')::date)`,
    [series.id]);
  await db.query(`INSERT INTO requests (title,status)
    VALUES ('Wanted Film','pending')`);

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
    { username: 'owner127', password: 'Owner127!pass' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('admin setup', r.status === 201, String(r.status));

  // Site/SEO payload carries no sitemap/addresses.
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  ck('site-seo payload: no sitemap, no addresses',
    r.status === 200 && !('sitemap' in r.data)
    && !('addresses' in r.data) && !!r.data.site && !!r.data.seo,
    JSON.stringify(Object.keys(r.data || {})));
  r = await call('POST', '/v1/admin/site-seo',
    { action: 'regenerate-sitemap' }, cookie);
  ck('regenerate-sitemap action gone (400)', r.status === 400,
    String(r.status));
  r = await call('GET', '/v1/public/sitemap', null, false);
  ck('public one sitemap.xml still builds itself',
    r.status === 200 && !!r.data.parts['sitemap.xml']);

  // Security sections: each loads only its own data.
  const sections = {
    account: (d) => d.active_sessions >= 1
      && !('loginActivity' in d) && !('auditLog' in d),
    sessions: (d) => Array.isArray(d.sessions)
      && d.sessions.length >= 1 && !('auditLog' in d)
      && !('loginActivity' in d),
    login: (d) => Array.isArray(d.loginActivity)
      && !('sessions' in d) && !('auditLog' in d),
    methods: (d) => Array.isArray(d.passkeys)
      && d.recovery_remaining != null && !('sessions' in d),
    audit: (d) => Array.isArray(d.auditLog) && !('sessions' in d)
      && !('loginActivity' in d),
  };
  for (const [section, ok] of Object.entries(sections)) {
    r = await call('GET', `/v1/admin/security/${section}`, null, cookie);
    ck(`security section ${section}: own data only`,
      r.status === 200 && r.data.section === section && ok(r.data),
      JSON.stringify(Object.keys(r.data || {})));
  }
  r = await call('GET', '/v1/admin/security/nope', null, cookie);
  ck('unknown security section = 404', r.status === 404,
    String(r.status));
  r = await call('GET', '/v1/admin/security/recovery-codes', null, cookie);
  ck('recovery-codes route not shadowed by :section',
    r.status === 200, String(r.status));

  // Dashboard: activity <= 7, tasks from real counts.
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  const tasks = r.data.tasks || [];
  ck('dashboard activity <= 7 rows',
    r.status === 200 && (r.data.activity || []).length <= 7);
  ck('today tasks: failed/broken/requests/episode with links',
    tasks.some((t) => t.kind === 'processing_failed'
      && t.href === '/library/failed' && t.action)
    && tasks.some((t) => t.kind === 'broken_source'
      && t.href === '/library/broken')
    && tasks.some((t) => t.kind === 'requests'
      && t.href === '/requests')
    && tasks.some((t) => t.kind === 'episode_due'
      && /due today/.test(t.text)
      && t.href.startsWith('/add-content?edit=')),
    JSON.stringify(tasks));
  ck('today_tasks === tasks (one pipeline)',
    JSON.stringify(r.data.today_tasks) === JSON.stringify(tasks));

  srv.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
