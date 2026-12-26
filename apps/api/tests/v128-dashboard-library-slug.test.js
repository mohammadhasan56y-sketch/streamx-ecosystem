// v1.0.28 (owner 2026-12-26): Dashboard shows ONLY total /
// pending / failed / alerts / recent (online-now, plays,
// catalog, storage/worker, health banner, today's tasks removed
// from the page; API payload kept for shell bell/nav). Library
// 3-dot: View/Edit/Copy link/Open/Publish/Retry/History/
// Archive/Delete all real per title state (menuActionsOf).
// Slug: one slugify rule web+admin+API, case/punctuation-
// insensitive slug lookup, SX ID wins over old slug, /s/
// unresolved = temporary redirect, query preserved on redirect.
// Run: node apps/api/tests/v128-dashboard-library-slug.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://u:p@localhost/db';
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

  // ---- static: dashboard slim ----------------------------------
  const dash = read('apps/admin/app/dashboard/page.jsx');
  for (const gone of ['Online now', 'Plays today', 'Catalog',
      'Storage &amp; worker', 'Website status',
      'healthOpen', 'Oracle worker', 'Cloudflare R2'])
    ck(`dashboard: no ${gone}`, !dash.includes(gone));
  for (const kept of ['Total titles', 'Pending', 'Failed',
      'Alerts', 'Recent activity', 'Today Tasks', 'out.length >= 8'])
    ck(`dashboard: keeps ${kept}`, dash.includes(kept));

  // ---- unit: library menu actions -------------------------------
  const lib = await import(path.join(ROOT,
    'apps/admin/features/content/library/library-tabs.js'));
  const ready = { title: 'Parasite', slug: 'parasite', sxId: 'SX1004',
    type: 'movie', status: 'published', db_status: 'published',
    has_source: true, sourceType: 'embed',
    sourceUrl: 'https://embed.example/x' };
  ck('menu ready: view/edit/copy/open/unpublish/history/archive/delete',
    JSON.stringify(lib.menuActionsOf(ready, 'all')) === JSON.stringify(
      ['view', 'edit', 'copy-link', 'open', 'unpublish', 'history',
       'archive', 'delete']),
    JSON.stringify(lib.menuActionsOf(ready, 'all')));
  const draft = { ...ready, status: 'draft', db_status: 'draft',
    has_source: false, sourceType: null, sourceUrl: null };
  ck('menu draft: no view/open (public URL would 404), publish offered',
    JSON.stringify(lib.menuActionsOf(draft, 'draft')) === JSON.stringify(
      ['edit', 'copy-link', 'publish', 'history', 'archive', 'delete']),
    JSON.stringify(lib.menuActionsOf(draft, 'draft')));
  const failed = { ...draft, status: 'failed',
    processing_status: 'failed' };
  ck('menu failed: publish-when-ready + retry',
    lib.menuActionsOf(failed, 'failed').includes('publish')
    && lib.menuActionsOf(failed, 'failed').includes('retry'));
  const processing = { ...draft, status: 'processing',
    processing_status: 'processing', publish_on_ready: true };
  ck('menu processing: no retry (API would reject), unpublish intent',
    !lib.menuActionsOf(processing, 'processing').includes('retry')
    && lib.menuActionsOf(processing, 'processing').includes('unpublish'));
  const archived = { ...draft, status: 'hidden', db_status: 'hidden' };
  ck('menu archived: unarchive, lives in Draft tab',
    lib.menuActionsOf(archived, 'draft').includes('unarchive')
    && lib.inTab(archived, 'draft')
    && lib.statusOf(archived) === 'hidden'
    && lib.matchesSearch(archived, 'archived'));
  ck('menu trash: history/restore/delete-forever only',
    JSON.stringify(lib.menuActionsOf(
      { ...ready, status: 'trash', db_status: 'trash' }, 'trash'))
    === JSON.stringify(['history', 'restore', 'delete-forever']));
  ck('copy link: canonical slug+SX, never empty',
    lib.copyLinkOf(ready).endsWith('/movie/parasite-sx1004')
    && lib.copyLinkOf({}) === null,
    String(lib.copyLinkOf(ready)));

  // ---- unit: slug canonical parity -------------------------------
  // title.js imports via the @/ alias (Next-only), so eval just
  // the two canonical functions out of the real file.
  const titleSrc = read('apps/web/lib/utils/title.js');
  const canonSrc = titleSrc.slice(titleSrc.indexOf('export function slugifyTitle'),
    titleSrc.indexOf('/* Brand display'));
  const web = new Function(`${canonSrc.replace(/export /g, '')}
    return { slugifyTitle, canonicalPathFor };`)();
  const { canonicalPath, sxFromKey } =
    require(path.join(ROOT, 'apps/api/src/services/catalog/links.js'));
  const legacy = { type: 'movie', slug: 'Parasite_2019 Special!',
    title: 'Parasite', sx_id: 'SX1004' };
  ck('web canonical slugifies like API (legacy slug)',
    web.canonicalPathFor(legacy) === canonicalPath(legacy),
    `${web.canonicalPathFor(legacy)} vs ${canonicalPath(legacy)}`);
  ck('web canonical: no slug -> title slug (not bare SX)',
    web.canonicalPathFor({ type: 'series', title: 'My Show',
      sx_id: 'SX1005' }) === '/series/my-show-sx1005');
  ck('web canonical: slug already ending in SX not doubled',
    web.canonicalPathFor({ type: 'movie', slug: 'parasite-sx1004',
      sx_id: 'SX1004' }) === '/movie/parasite-sx1004');
  ck('sxFromKey: bare/upper/slug forms',
    sxFromKey('SX1004') === 'SX1004' && sxFromKey('sx1004') === 'SX1004'
    && sxFromKey('old-name-sx1004') === 'SX1004'
    && sxFromKey('parasite') === null);
  const short = read('apps/web/app/s/[id]/page.jsx');
  ck('/s/: resolved permanent, unresolved temporary',
    short.includes('permanentRedirect(`${canonical}')
    && short.includes('redirect(`/movie/'));
  for (const r of ['movie/[slug]', 'series/[slug]', 'title/[id]'])
    ck(`redirect preserves query: ${r}`,
      read(`apps/web/app/${r}/page.jsx`).includes('URLSearchParams'));

  // ---- DB + API ---------------------------------------------------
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
  const mk = async (title, slug, extra = {}) => (await db.query(
    `INSERT INTO titles (title,slug,type,release_date,status,
       published_at,processing_status)
     VALUES ($1,$2,$3,'2020-01-01',$4,$5,$6) RETURNING *`,
    [title, slug, extra.type || 'movie', extra.status || 'published',
     extra.status === 'draft' ? null : new Date().toISOString(),
     extra.processing || 'ready'])).rows[0];
  const film = await mk('Parasite 2019', 'parasite-2019');
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/p','ready')`, [film.id]);
  const draftT = await mk('Draft Film', 'draft-film', { status: 'draft' });
  const failedT = await mk('Failed Film', 'failed-film',
    { status: 'draft', processing: 'failed' });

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
    { username: 'owner128', password: 'Owner128!pass' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('admin setup', r.status === 201, String(r.status));

  // Slug resolution variants (public title endpoint).
  const sx = film.sx_id;
  for (const [label, key] of [
      ['bare SX', sx], ['lower SX', sx.toLowerCase()],
      ['canonical slug+SX', `parasite-2019-${sx.toLowerCase()}`],
      ['old slug+SX (SX wins)', `totally-old-name-${sx.toLowerCase()}`],
      ['slug only', 'parasite-2019'],
      ['uppercase slug', 'Parasite-2019'],
      ['underscore slug', 'parasite_2019']]) {
    r = await call('GET', `/v1/public/title/${key}`, null, false);
    ck(`slug resolve: ${label}`,
      r.status === 200 && r.data.title.sx_id === sx
      && r.data.canonical_path
        === `/movie/parasite-2019-${sx.toLowerCase()}`,
      `${r.status} ${JSON.stringify(r.data?.canonical_path)}`);
  }
  r = await call('GET', '/v1/public/title/no-such-film-sx9999', null, false);
  ck('slug resolve: unknown SX = 404', r.status === 404, String(r.status));

  // Archive / Unarchive real round-trip + archived flag on list.
  r = await call('POST', '/v1/admin/titles',
    { action: 'archive', id: film.id }, cookie);
  ck('archive: ok + archived flag',
    r.status === 200 && r.data.archived === true
    && r.data.item.archived === true, JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/titles?tab=draft&per_page=100',
    null, cookie);
  const listed = (r.data.items || []).find((t) => t.id === film.id);
  ck('archived title listed in Draft with archived=true',
    !!listed && listed.archived === true && listed.db_status === 'hidden',
    JSON.stringify(listed && [listed.archived, listed.db_status]));
  r = await call('GET', `/v1/public/title/${sx}`, null, false);
  ck('archived title off public site (404)', r.status === 404,
    String(r.status));
  r = await call('POST', '/v1/admin/titles',
    { action: 'unarchive', id: film.id }, cookie);
  ck('unarchive: back to published (published_at kept)',
    r.status === 200 && r.data.archived === false
    && r.data.item.status === 'published', JSON.stringify(r.data?.item?.status));
  r = await call('POST', '/v1/admin/titles',
    { action: 'hide', id: film.id }, cookie);
  ck('legacy hide spelling still works', r.status === 200
    && r.data.archived === true);
  await call('POST', '/v1/admin/titles',
    { action: 'unhide', id: film.id }, cookie);

  // Publish: no-source draft stays draft with honest note;
  // with source it publishes. Unpublish returns to draft.
  r = await call('POST', '/v1/admin/titles',
    { action: 'publish', id: draftT.id }, cookie);
  ck('publish no-source: stays draft + status_note',
    r.status === 200 && r.data.item.effective_status !== 'ready'
    && !!r.data.status_note, JSON.stringify(r.data));
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'embed','https://embed.example/d','ready')`, [draftT.id]);
  r = await call('POST', '/v1/admin/titles',
    { action: 'publish', id: draftT.id }, cookie);
  ck('publish with source: ready',
    r.status === 200 && r.data.item.effective_status === 'ready',
    JSON.stringify(r.data?.item?.effective_status));
  r = await call('POST', '/v1/admin/titles',
    { action: 'unpublish', id: draftT.id }, cookie);
  ck('unpublish: back to draft',
    r.status === 200 && r.data.item.status === 'draft');

  // Retry failed -> processing; History for a Ready title.
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: failedT.id }, cookie);
  // v1.0.30: no upload/link recorded -> honest refusal,
  // never fake Processing (nothing exists to re-run).
  ck('retry failed without upload: honest refusal, stays Failed',
    r.status === 409 && r.data.code === 'nothing_to_retry',
    JSON.stringify(r.data));
  r = await call('GET', `/v1/admin/titles/${film.id}/logs`, null, cookie);
  ck('history (logs) works for Ready title with audit rows',
    r.status === 200 && Array.isArray(r.data.items)
    && r.data.items.some((i) => /archiv/i.test(i.message || '')),
    JSON.stringify(r.data?.items?.map((i) => i.message)));

  // Dashboard payload still carries total/pending/failed/alerts/recent.
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard API: total/pending/failed/alerts/activity present',
    r.status === 200 && r.data.stats.total_titles >= 3
    && r.data.needs_attention.pending_total != null
    && r.data.needs_attention.processing_failed != null
    && Array.isArray(r.data.alerts) && Array.isArray(r.data.activity),
    JSON.stringify(r.data?.needs_attention));

  srv.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
