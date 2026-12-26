// v1.0.24 Library (API অংশ C):
//  1. GET /v1/admin/titles q search: title, SX ID, TMDB ID
//     (numeric = exact), IMDb ID, slug, source provider
//     name/kind/storage (+ Bunny/R2/Oracle/Embed/Direct/Remote
//     spellings, incl. still-processing job/upload), status
//     keyword (draft/processing/broken/ready/upcoming/trash/
//     failed/no source). Parameterised + LIKE-escaped.
//  2. counts: published_ready (=ready), processing, broken, all;
//     tab=processing lists exactly counts.processing.
//  3. List item processing detail: worker (Bunny/R2/Oracle/
//     Embed/—), stage_label, progress, last_upload_at,
//     import_kind.
//  4. Broken accurate time: last_checked_at from the broken
//     source itself, next_check_at present, broken_since null
//     while the column does not exist (never invented).
// Run: node apps/api/tests/v124-library.test.js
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

  let PGlite;
  try { ({ PGlite } = await import('@electric-sql/pglite')); }
  catch {
    const { createRequire } = require('module');
    const req = createRequire(process.env.PGLITE_PATH
      || '/tmp/pglite-test/package.json');
    ({ PGlite } = await import(req.resolve('@electric-sql/pglite')));
  }
  const db = new PGlite();
  await db.exec(fs.readFileSync(
    path.join(ROOT, 'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.23-api-db.sql'), 'utf8'));

  // ---- seed -------------------------------------------------
  const title = async (cols) => (await db.query(
    `INSERT INTO titles (${Object.keys(cols).join(',')})
     VALUES (${Object.keys(cols).map((_, i) => `$${i + 1}`).join(',')})
     RETURNING *`, Object.values(cols))).rows[0];
  const base = { type: 'movie', release_date: '2020-01-01' };
  const ready = await title({ ...base, title: 'Zebra Ready Film',
    slug: 'zebra-ready-film', status: 'published',
    tmdb_id: 555001, imdb_id: 'tt7654321' });
  const provider = (await db.query(
    `INSERT INTO media_providers (name,type,status)
     VALUES ('VidEmbed Pro','embed','ready') RETURNING *`)).rows[0];
  await db.query(`INSERT INTO sources
    (title_id,provider_id,kind,url,status,last_checked_at)
    VALUES ($1,$2,'embed','https://embed.example/z','ready',now())`,
    [ready.id, provider.id]);

  const draft = await title({ ...base, title: 'Quiet Draft',
    slug: 'quiet-draft', status: 'draft' });
  await title({ ...base, title: '100% Fun', slug: '100-fun',
    status: 'draft' });

  const bunny = await title({ ...base, title: 'Bunny Encoding One',
    slug: 'bunny-encoding-one', status: 'processing',
    processing_status: 'processing', processing_progress: 40,
    processing_note: 'Bunny transcoding',
    processing_updated_at: '2026-12-25T09:00:00Z' });
  const bunnyUp = (await db.query(`INSERT INTO uploads
    (title_id,kind,destination,provider,remote_url,status,
     progress_pct,updated_at)
    VALUES ($1,'video','bunny','bunny','https://files.example/b.mkv',
      'uploading',40,'2026-12-25T09:15:00Z') RETURNING *`,
    [bunny.id])).rows[0];
  await db.query(`INSERT INTO processing_jobs
    (title_id,upload_id,step,progress_pct,provider,updated_at)
    VALUES ($1,$2,'encoding',40,'bunny','2026-12-25T10:00:00Z')`,
    [bunny.id, bunnyUp.id]);
  await db.query(`INSERT INTO sources
    (title_id,kind,url,storage,status)
    VALUES ($1,'direct_upload',NULL,'bunny','processing')`,
    [bunny.id]);

  const oracle = await title({ ...base, title: 'Oracle Remote One',
    slug: 'oracle-remote-one', status: 'processing',
    processing_status: 'processing', processing_progress: 5,
    processing_note: 'Fetching remote file',
    processing_updated_at: '2026-12-25T09:30:00Z' });
  const oracleUp = (await db.query(`INSERT INTO uploads
    (title_id,kind,destination,provider,remote_url,status,progress_pct)
    VALUES ($1,'video','r2_oracle','r2_oracle',
      'https://files.example/o.mkv','pending',5) RETURNING *`,
    [oracle.id])).rows[0];
  await db.query(`INSERT INTO processing_jobs
    (title_id,upload_id,step,progress_pct,provider,updated_at)
    VALUES ($1,$2,'fetching',5,'r2_oracle','2026-12-25T09:45:00Z')`,
    [oracle.id, oracleUp.id]);

  const validating = await title({ ...base,
    title: 'Validating One', slug: 'validating-one',
    status: 'processing', processing_status: 'processing',
    processing_progress: 0,
    processing_note: 'Validating file…' });
  await db.query(`INSERT INTO processing_jobs
    (title_id,step,progress_pct) VALUES ($1,'queued',0)`,
    [validating.id]);
  await db.query(`INSERT INTO sources (title_id,kind,url,status)
    VALUES ($1,'direct_upload',NULL,'processing')`,
    [validating.id]);

  const failed = await title({ ...base, title: 'Failed Upload One',
    slug: 'failed-upload-one', status: 'draft',
    processing_status: 'failed', processing_progress: 30,
    processing_note: 'Remote link returned HTTP 404' });
  const failedUp = (await db.query(`INSERT INTO uploads
    (title_id,kind,destination,provider,remote_url,status,progress_pct)
    VALUES ($1,'video','r2_oracle','r2_oracle',
      'https://files.example/f.mkv','failed',30) RETURNING *`,
    [failed.id])).rows[0];
  await db.query(`INSERT INTO processing_jobs
    (title_id,upload_id,step,progress_pct,provider,error)
    VALUES ($1,$2,'failed',30,'r2_oracle','HTTP 404')`,
    [failed.id, failedUp.id]);

  const broken = await title({ ...base, title: 'Broken Link One',
    slug: 'broken-link-one', status: 'published' });
  await db.query(`INSERT INTO sources
    (title_id,kind,url,storage,status,broken_reason,last_checked_at,
     created_at)
    VALUES ($1,'remote_link','https://files.example/dead.mp4',
      'r2_oracle','broken','HTTP 404','2026-12-24T08:00:00Z',
      '2026-12-20T00:00:00Z')`, [broken.id]);
  // Newer unchecked placeholder must not lend its check time.
  await db.query(`INSERT INTO sources
    (title_id,kind,url,status,last_checked_at,created_at)
    VALUES ($1,'remote_link',NULL,'unchecked',
      '2026-12-25T12:00:00Z','2026-12-25T00:00:00Z')`, [broken.id]);

  const r2ready = await title({ ...base, title: 'R2 Stored Film',
    slug: 'r2-stored-film', status: 'published',
    processing_status: 'ready', processing_progress: 100 });
  await db.query(`INSERT INTO sources
    (title_id,kind,url,storage,status)
    VALUES ($1,'direct_upload','https://media.example/r2.mp4',
      'r2_oracle','ready')`, [r2ready.id]);
  await db.query(`INSERT INTO processing_jobs
    (title_id,step,progress_pct,provider)
    VALUES ($1,'done',100,'r2_oracle')`, [r2ready.id]);

  await title({ ...base, title: 'Future Upcoming Film',
    slug: 'future-upcoming-film', status: 'upcoming',
    release_date: '2099-01-01' });
  await title({ ...base, title: 'Trashed Film',
    slug: 'trashed-film', status: 'trash',
    trashed_at: new Date().toISOString() });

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

  const list = async (qs = '') => {
    const out = await call('GET',
      `/v1/admin/titles?per_page=100${qs}`, null, cookie);
    return out;
  };
  const titlesOf = (out) =>
    (out.data?.items || []).map((i) => i.title);
  const search = async (q) =>
    list(`&q=${encodeURIComponent(q)}`);

  // ---- counts + tabs ---------------------------------------
  r = await list();
  const counts = r.data?.counts || {};
  ck('counts: total=catalog, all=ready only, trash separate',
    counts.total === 10 && counts.all === 2
    && counts.draft === 2 && counts.failed === 1
    && counts.draft_processing === 6
    && counts.trash === 1, JSON.stringify(counts));
  ck('counts: published_ready alias = ready',
    counts.published_ready === counts.ready
    && counts.ready === 2, JSON.stringify(counts));
  ck('counts: processing + broken explicit',
    counts.processing === 3 && counts.broken === 1,
    JSON.stringify(counts));
  r = await list('&tab=processing');
  ck('tab=processing lists exactly counts.processing',
    r.data?.total === counts.processing
    && titlesOf(r).includes('Bunny Encoding One')
    && titlesOf(r).includes('Oracle Remote One'),
    JSON.stringify(titlesOf(r)));
  r = await list('&tab=ready');
  ck('tab=ready lists exactly published_ready',
    r.data?.total === counts.published_ready,
    JSON.stringify(titlesOf(r)));
  r = await list('&tab=broken');
  ck('tab=broken lists the broken title (badge truth)',
    r.data?.total === 1
    && r.data.items[0].status === 'broken',
    JSON.stringify(r.data?.items?.map((i) => [i.title, i.status])));

  // ---- q search: identity fields ----------------------------
  r = await search('zebra');
  ck('q title substring', titlesOf(r).join() === 'Zebra Ready Film',
    JSON.stringify(titlesOf(r)));
  r = await search(ready.sx_id);
  ck('q SX ID exact', titlesOf(r).includes('Zebra Ready Film'));
  r = await search(ready.sx_id.replace('SX', ''));
  ck('q SX bare number', titlesOf(r).includes('Zebra Ready Film'),
    JSON.stringify(titlesOf(r)));
  r = await search('555001');
  ck('q TMDB numeric exact',
    titlesOf(r).join() === 'Zebra Ready Film',
    JSON.stringify(titlesOf(r)));
  r = await search('55500');
  ck('q TMDB numeric is exact, not prefix',
    !titlesOf(r).includes('Zebra Ready Film'),
    JSON.stringify(titlesOf(r)));
  r = await search('999999999999999999');
  ck('q huge numeric does not 500', r.status === 200,
    JSON.stringify(r.data).slice(0, 200));
  r = await search('tt7654');
  ck('q IMDb prefix', titlesOf(r).includes('Zebra Ready Film'));
  r = await search('zebra-ready');
  ck('q slug prefix', titlesOf(r).includes('Zebra Ready Film'));

  // ---- q search: source provider/kind/storage ---------------
  r = await search('VidEmbed');
  ck('q provider name', titlesOf(r).join() === 'Zebra Ready Film',
    JSON.stringify(titlesOf(r)));
  r = await search('embed');
  ck('q kind embed', titlesOf(r).includes('Zebra Ready Film')
    && !titlesOf(r).includes('R2 Stored Film'),
    JSON.stringify(titlesOf(r)));
  r = await search('bunny');
  ck('q storage bunny (processing title)',
    titlesOf(r).includes('Bunny Encoding One'),
    JSON.stringify(titlesOf(r)));
  r = await search('oracle');
  ck('q oracle finds processing + r2_oracle sources',
    titlesOf(r).includes('Oracle Remote One')
    && titlesOf(r).includes('R2 Stored Film')
    && titlesOf(r).includes('Broken Link One'),
    JSON.stringify(titlesOf(r)));
  r = await search('r2');
  ck('q r2 finds r2_oracle titles',
    titlesOf(r).includes('R2 Stored Film'),
    JSON.stringify(titlesOf(r)));
  r = await search('direct');
  ck('q direct kind', titlesOf(r).includes('R2 Stored Film')
    && !titlesOf(r).includes('Zebra Ready Film'),
    JSON.stringify(titlesOf(r)));
  r = await search('remote_link');
  ck('q raw kind remote_link',
    titlesOf(r).includes('Broken Link One'),
    JSON.stringify(titlesOf(r)));

  // ---- q search: status keywords ----------------------------
  const kw = async (q) => titlesOf(await search(q));
  let got = await kw('draft');
  ck('q=draft: drafts only, no processing/failed/broken',
    got.includes('Quiet Draft') && got.includes('100% Fun')
    && !got.includes('Bunny Encoding One')
    && !got.includes('Failed Upload One')
    && !got.includes('Broken Link One'), JSON.stringify(got));
  got = await kw('processing');
  ck('q=processing', got.length === 3
    && got.includes('Oracle Remote One'), JSON.stringify(got));
  got = await kw('broken');
  ck('q=broken', got.join() === 'Broken Link One',
    JSON.stringify(got));
  got = await kw('ready');
  ck('q=ready', got.length === 2
    && got.includes('R2 Stored Film'), JSON.stringify(got));
  got = await kw('upcoming');
  ck('q=upcoming', got.join() === 'Future Upcoming Film',
    JSON.stringify(got));
  got = await kw('trash');
  ck('q=trash (default feed includes trash)',
    got.join() === 'Trashed Film', JSON.stringify(got));
  got = await kw('failed');
  ck('q=failed', got.join() === 'Failed Upload One',
    JSON.stringify(got));
  got = await kw('no source');
  ck('q=no source: draft/published without source only',
    got.includes('Quiet Draft')
    && !got.includes('Future Upcoming Film')
    && !got.includes('Broken Link One')
    && !got.includes('Zebra Ready Film'), JSON.stringify(got));

  // ---- q safety: LIKE escape + injection --------------------
  r = await search('100%');
  ck('q LIKE % escaped', titlesOf(r).join() === '100% Fun',
    JSON.stringify(titlesOf(r)));
  r = await search('%');
  ck('q bare % matches literal only, not everything',
    titlesOf(r).join() === '100% Fun',
    JSON.stringify(titlesOf(r)));
  r = await search("' OR 1=1 --");
  ck('q injection is parameterised (0 rows, 200)',
    r.status === 200 && r.data.total === 0,
    JSON.stringify(r.data).slice(0, 200));

  // ---- processing detail + broken times ---------------------
  r = await list();
  const byTitle = Object.fromEntries(
    r.data.items.map((i) => [i.title, i]));
  const b = byTitle['Bunny Encoding One'];
  ck('detail Bunny: worker/stage/progress/import/last_upload',
    b.worker === 'Bunny' && b.stage_label === 'Encoding'
    && b.progress === 40 && b.import_kind === 'remote'
    && b.last_upload_at === '2026-12-25T10:00:00.000Z',
    JSON.stringify({ w: b.worker, s: b.stage_label,
      p: b.progress, k: b.import_kind, t: b.last_upload_at }));
  const o = byTitle['Oracle Remote One'];
  ck('detail Oracle: worker/stage Remote import/progress',
    o.worker === 'Oracle' && o.stage_label === 'Remote import'
    && o.progress === 5 && o.import_kind === 'remote',
    JSON.stringify({ w: o.worker, s: o.stage_label,
      p: o.progress, k: o.import_kind }));
  const v = byTitle['Validating One'];
  ck('detail no storage: worker —, stage Validation',
    v.worker === '—' && v.stage_label === 'Validation'
    && v.import_kind === 'direct',
    JSON.stringify({ w: v.worker, s: v.stage_label,
      k: v.import_kind }));
  const f = byTitle['Failed Upload One'];
  ck('detail failed: worker Oracle, stage Failed, progress kept',
    f.worker === 'Oracle' && f.stage_label === 'Failed'
    && f.progress === 30 && f.import_kind === 'remote',
    JSON.stringify({ w: f.worker, s: f.stage_label,
      p: f.progress, k: f.import_kind }));
  const r2 = byTitle['R2 Stored Film'];
  ck('detail settled r2_oracle: worker R2, Ready, 100, direct',
    r2.worker === 'R2' && r2.stage_label === 'Ready'
    && r2.progress === 100 && r2.import_kind === 'direct',
    JSON.stringify({ w: r2.worker, s: r2.stage_label,
      p: r2.progress, k: r2.import_kind }));
  const em = byTitle['Zebra Ready Film'];
  ck('detail embed ready: worker Embed, Ready, import embed',
    em.worker === 'Embed' && em.stage_label === 'Ready'
    && em.import_kind === 'embed' && em.progress === 100,
    JSON.stringify({ w: em.worker, s: em.stage_label,
      k: em.import_kind, p: em.progress }));
  const d = byTitle['Quiet Draft'];
  ck('detail plain draft: worker —, no stage/import/progress',
    d.worker === '—' && d.stage_label === null
    && d.import_kind === null && d.progress === null
    && d.last_upload_at === null,
    JSON.stringify({ w: d.worker, s: d.stage_label,
      k: d.import_kind, p: d.progress, t: d.last_upload_at }));
  const br = byTitle['Broken Link One'];
  ck('broken: badge + reason from broken source',
    br.status === 'broken' && br.broken_reason === 'HTTP 404',
    JSON.stringify({ s: br.status, r: br.broken_reason }));
  ck('broken: last_checked_at is the broken source stamp',
    br.last_checked_at === '2026-12-24T08:00:00.000Z',
    JSON.stringify(br.last_checked_at));
  ck('broken: next_check_at present and after last check',
    !!br.next_check_at
    && new Date(br.next_check_at) > new Date(br.last_checked_at),
    JSON.stringify(br.next_check_at));
  ck('broken: broken_since null (no such column, not invented)',
    br.broken_since === null, JSON.stringify(br.broken_since));

  console.log(`\n${pass} pass, ${fail} fail`);
  srv.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
