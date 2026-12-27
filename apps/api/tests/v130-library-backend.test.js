// v1.0.30 Library state + backend connection (owner 2026-12-26):
//  - tab partition: All = published Ready only; Draft /
//    Processing / Failed / Broken / Missing / Upcoming / Trash
//    each hold exactly their own titles (counts == lists ==
//    client inTab), incl. future+broken = Upcoming (not Broken)
//    and Missing = Ready series only (the one overlap).
//  - Processing actions are real: Retry re-runs the actual
//    upload (Bunny re-fetch / Oracle re-queue) or honestly
//    refuses when nothing can re-run; Pause only where a worker
//    can really pause; Cancel lands Failed and a late Bunny
//    finish cannot resurrect it; Trash titles reject actions.
//  - Remote link flow: link -> queued job -> Oracle worker
//    CLAIMS it (x-worker-token) -> progress reports -> Ready
//    source on the title -> public play serves it. No worker =
//    honest pending, never fake fetching/Ready.
//  - Broken check: fast, never touches processing sources or
//    trash, timeout = unknown (not false Broken), HEAD 404
//    falls back to GET, auto-run when the schedule is due.
//  - Embed providers + upload destinations (Bunny/R2/new
//    server) are listed for Add Content.
//  - Download + audio-track backend OFF (honest disabled);
//    subtitle auto-attach still works.
// Run: node apps/api/tests/v130-library-backend.test.js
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

  const mk = async (title, slug, o = {}) => (await db.query(
    `INSERT INTO titles (title,slug,type,release_date,status,
       published_at,processing_status,processing_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [title, slug, o.type || 'movie', o.release || '2020-01-01',
     o.status || 'published',
     o.status && o.status !== 'published' ? null
       : new Date().toISOString(),
     o.processing || null, o.note || null])).rows[0];
  const src = (t, url, status = 'ready', o = {}) => db.query(
    `INSERT INTO sources (title_id,kind,url,status,storage,episode_id)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [t.id, o.kind || 'embed', url, status, o.storage || null,
     o.episode_id || null]);

  // ---- partition seeds -----------------------------------------
  const readyM = await mk('Ready Movie', 'ready-movie');
  await src(readyM, 'https://vidcloud.example/ready');
  const readyS = await mk('Ready Series', 'ready-series',
    { type: 'series' });
  await src(readyS, 'https://embed.example/series');
  const ep1 = (await db.query(
    `INSERT INTO episodes (title_id,season,episode,status,air_date)
     VALUES ($1,1,1,'ready','2020-01-02') RETURNING *`,
    [readyS.id])).rows[0];
  // Missing: ready series, ep2 aired no_source, title-level
  // source covers it -> NOT missing. Separate series without
  // title-level source but ep1 source -> ready + missing ep2.
  const missS = await mk('Missing Series', 'missing-series',
    { type: 'series' });
  const me1 = (await db.query(
    `INSERT INTO episodes (title_id,season,episode,status,air_date)
     VALUES ($1,1,1,'ready','2020-01-02') RETURNING *`,
    [missS.id])).rows[0];
  await db.query(
    `INSERT INTO episodes (title_id,season,episode,status,air_date)
     VALUES ($1,1,2,'no_source','2020-01-09')`, [missS.id]);
  await src(missS, 'https://embed.example/me1', 'ready',
    { episode_id: me1.id });
  // Broken series also missing an episode: Broken only, the
  // Missing count must not double-count it.
  const brokenS = await mk('Broken Series', 'broken-series',
    { type: 'series' });
  await db.query(
    `INSERT INTO episodes (title_id,season,episode,status,air_date)
     VALUES ($1,1,1,'no_source','2020-01-02')`, [brokenS.id]);
  await src(brokenS, 'https://embed.example/dead', 'broken');
  const draftT = await mk('Draft Film', 'draft-film',
    { status: 'draft' });
  const procT = await mk('Processing Film', 'processing-film',
    { status: 'processing', processing: 'processing' });
  const failedT = await mk('Failed Film', 'failed-film',
    { status: 'draft', processing: 'failed', note: 'boom' });
  const brokenT = await mk('Broken Film', 'broken-film');
  await src(brokenT, 'https://embed.example/gone', 'broken');
  // Future + broken source = Upcoming, never Broken.
  const futureBroken = await mk('Future Broken', 'future-broken',
    { release: '2099-01-01' });
  await src(futureBroken, 'https://embed.example/future', 'broken');
  // status upcoming, release past, broken source = Broken only.
  const staleUpcoming = await mk('Stale Upcoming', 'stale-upcoming',
    { status: 'upcoming' });
  await src(staleUpcoming, 'https://embed.example/stale', 'broken');
  const upcomingT = await mk('Upcoming Film', 'upcoming-film',
    { status: 'upcoming', release: '2099-06-01' });
  const trashT = await mk('Trash Film', 'trash-film',
    { status: 'trash', processing: 'failed' });
  const animT = await mk('Ready Animation', 'ready-animation',
    { type: 'animation_movie' });
  await src(animT, 'https://embed.example/anim');

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const srv = app.listen(0);
  const baseUrl = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json',
    origin: 'https://streamx-admin-testing.vercel.app',
    'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie, extraH = {}) => {
    const r = await fetch(baseUrl + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}), ...extraH },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* empty */ }
    return { status: r.status, data: d, headers: r.headers };
  };
  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner130', password: 'Owner130!pass' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('admin setup', r.status === 201, String(r.status));

  const tabIds = async (tab) => {
    const out = await call('GET',
      `/v1/admin/titles?tab=${tab}&per_page=100`, null, cookie);
    return { ids: (out.data.items || []).map((t) => t.id),
      items: out.data.items || [], counts: out.data.counts,
      total: out.data.total };
  };
  const lib = await import(path.join(ROOT,
    'apps/admin/features/content/library/library-tabs.js'));

  // Counts == list == client partition for every tab.
  const tabs = ['all', 'movies', 'series', 'animation', 'draft',
    'processing', 'failed', 'broken', 'missing', 'upcoming',
    'trash'];
  const feed = await call('GET', '/v1/admin/titles?per_page=100',
    null, cookie);
  for (const tab of tabs) {
    const { ids, counts, total } = await tabIds(tab);
    const countKey = tab === 'movies' ? 'library_movies'
      : tab === 'series' ? 'library_series'
      : tab === 'animation' ? 'library_animation' : tab;
    ck(`tab ${tab}: count == list total`,
      counts[countKey] === total && total === ids.length,
      `count=${counts[countKey]} total=${total} list=${ids.length}`);
    const clientIds = (feed.data.items || [])
      .filter((t) => lib.inTab(t, tab)).map((t) => t.id).sort();
    ck(`tab ${tab}: client inTab == API list`,
      JSON.stringify(clientIds) === JSON.stringify([...ids].sort()),
      `client=${clientIds.length} api=${ids.length}`);
  }
  const all = await tabIds('all');
  ck('all: only published Ready (movie+series+animation)',
    all.ids.includes(readyM.id) && all.ids.includes(missS.id)
    && all.ids.includes(animT.id)
    && !all.ids.includes(draftT.id) && !all.ids.includes(procT.id)
    && !all.ids.includes(failedT.id)
    && !all.ids.includes(brokenT.id)
    && !all.ids.includes(upcomingT.id)
    && !all.ids.includes(trashT.id), JSON.stringify(all.ids));
  // Broken source ROWS deliberately outnumber broken TITLES
  // (visual audit 37/17/36): a second broken row on a broken
  // title, an old broken row on a Ready title, a broken row
  // in Trash. Every headline broken count must still be the
  // Library -> Broken TITLE count.
  await src(brokenT, 'https://embed.example/gone2', 'broken');
  await src(readyM, 'https://embed.example/old-dead', 'broken');
  const brokenTab = await tabIds('broken');
  ck('broken: broken movie+series+stale-upcoming, not future',
    brokenTab.ids.includes(brokenT.id)
    && brokenTab.ids.includes(brokenS.id)
    && brokenTab.ids.includes(staleUpcoming.id)
    && !brokenTab.ids.includes(futureBroken.id));
  const upcomingTab = await tabIds('upcoming');
  ck('upcoming: future titles only, stale-upcoming is Broken',
    upcomingTab.ids.includes(upcomingT.id)
    && upcomingTab.ids.includes(futureBroken.id)
    && !upcomingTab.ids.includes(staleUpcoming.id));
  const missingTab = await tabIds('missing');
  ck('missing: Ready series with missing ep only (overlap All)',
    missingTab.ids.includes(missS.id)
    && !missingTab.ids.includes(brokenS.id)
    && !missingTab.ids.includes(readyS.id));
  const fbItem = (feed.data.items || [])
    .find((t) => t.id === futureBroken.id);
  ck('future+broken badge is upcoming, not broken',
    fbItem && fbItem.status === 'upcoming'
    && fbItem.sourceStatus !== 'broken',
    JSON.stringify(fbItem && [fbItem.status, fbItem.sourceStatus]));

  // ---- processing actions accuracy ----------------------------
  // Failed with NO upload/job: nothing can re-run -> honest 409,
  // title stays Failed (never fake Processing).
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: failedT.id }, cookie);
  ck('retry with nothing to re-run: honest refusal, stays Failed',
    r.status === 409 && /nothing|no upload|choose|again/i
      .test(r.data.error || ''),
    `${r.status} ${JSON.stringify(r.data)}`);
  let row = (await db.query('SELECT * FROM titles WHERE id=$1',
    [failedT.id])).rows[0];
  ck('refused retry did not flip title to Processing',
    row.processing_status === 'failed' && row.status === 'draft');

  // Trash title rejects processing actions.
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: trashT.id }, cookie);
  ck('retry on Trash title rejected', r.status >= 400,
    String(r.status));

  // Oracle remote upload: queued honestly (pending), worker
  // claims it with the token, reports progress + Ready source,
  // then public play serves that source by title id.
  const remoteT = await mk('Remote Film', 'remote-film',
    { status: 'draft' });
  r = await call('POST',
    `/v1/admin/titles/${remoteT.id}/uploads/remote`,
    { url: 'https://files.example/movie.mkv',
      destination: 'r2_oracle', publish: true }, cookie);
  ck('remote link: queued pending (no fake fetching)',
    r.status === 202 && r.data.item.stage === 'pending'
    && /oracle|worker|queue/i.test(r.data.item.note || ''),
    `${r.status} ${JSON.stringify(r.data?.item)}`);
  const uploadId = r.data.item.upload_id;
  row = (await db.query('SELECT * FROM titles WHERE id=$1',
    [remoteT.id])).rows[0];
  ck('remote link: title Processing, not published/playable',
    row.status === 'processing'
    && row.processing_status === 'processing');
  r = await call('POST', `/v1/public/play/${remoteT.id}`, {}, false);
  ck('remote link: not playable before Ready', r.status === 404);

  // Worker token: save an Oracle instance with a workerToken.
  const { encryptValue } = require(path.join(ROOT,
    'apps/api/src/utils/crypto.js'));
  await db.query(
    `INSERT INTO api_keys (provider,label,fields_encrypted,status)
     VALUES ('oracle','Oracle One',$1,'ready')`,
    [JSON.stringify({
      workerUrl: encryptValue('https://worker.example'),
      workerToken: encryptValue('worker-secret-130') })]);
  r = await call('POST', '/v1/admin/worker/jobs/claim', {}, false,
    { 'x-worker-token': 'wrong-token' });
  ck('worker claim: wrong token rejected', r.status === 401,
    String(r.status));
  r = await call('POST', '/v1/admin/worker/jobs/claim', {}, false,
    { 'x-worker-token': 'worker-secret-130' });
  ck('worker claim: gets the queued remote job by movie id',
    r.status === 200 && r.data.job
    && r.data.job.upload_id === uploadId
    && r.data.job.title_id === remoteT.id
    && r.data.job.sx_id === remoteT.sx_id
    && r.data.job.remote_url === 'https://files.example/movie.mkv'
    && String(r.data.job.output_prefix || '')
      .includes(remoteT.sx_id),
    `${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', '/v1/admin/worker/jobs/claim', {}, false,
    { 'x-worker-token': 'worker-secret-130' });
  ck('worker claim: second claim gets nothing (already claimed)',
    r.status === 200 && !r.data.job, JSON.stringify(r.data));
  // Progress + Ready report from the worker.
  r = await call('POST', `/v1/admin/uploads/${uploadId}/progress`,
    { stage: 'downloading', download_progress_pct: 40 }, false,
    { 'x-worker-token': 'worker-secret-130' });
  ck('worker progress report accepted', r.status === 200
    && r.data.item.stage === 'downloading', String(r.status));
  r = await call('POST', `/v1/admin/uploads/${uploadId}/progress`,
    { stage: 'ready',
      source_url: `https://media.example/videos/${remoteT.sx_id}/index.m3u8` },
    false, { 'x-worker-token': 'worker-secret-130' });
  ck('worker Ready report accepted', r.status === 200
    && r.data.item.stage === 'ready', String(r.status));
  row = (await db.query('SELECT * FROM titles WHERE id=$1',
    [remoteT.id])).rows[0];
  ck('remote Ready + publish intent = Published',
    row.status === 'published' && row.processing_status === 'ready');
  r = await call('POST', `/v1/public/play/${remoteT.id}`, {}, false);
  ck('public play serves the R2/Oracle source directly',
    r.status === 200
    && r.data.source.stream_url
      === `https://media.example/videos/${remoteT.sx_id}/index.m3u8`,
    `${r.status} ${JSON.stringify(r.data?.source)}`);

  // Pause: queued Oracle job pauses (worker cannot claim it),
  // Resume re-queues, Cancel -> Failed, Retry re-queues for real.
  const pauseT = await mk('Pause Film', 'pause-film',
    { status: 'draft' });
  r = await call('POST', `/v1/admin/titles/${pauseT.id}/uploads/remote`,
    { url: 'https://files.example/pause.mkv',
      destination: 'r2_oracle' }, cookie);
  const pauseUpload = r.data.item.upload_id;
  r = await call('POST', '/v1/admin/titles',
    { action: 'pause', id: pauseT.id }, cookie);
  ck('pause queued Oracle job ok', r.status === 200
    && r.data.stage === 'paused', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/worker/jobs/claim', {}, false,
    { 'x-worker-token': 'worker-secret-130' });
  ck('paused job is not claimable', !r.data.job);
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: pauseT.id }, cookie);
  ck('resume (retry on paused) re-queues', r.status === 200
    && r.data.item.processing_status === 'processing');
  r = await call('POST', '/v1/admin/titles',
    { action: 'cancel', id: pauseT.id }, cookie);
  ck('cancel lands in Failed', r.status === 200
    && r.data.item.processing_status === 'failed');
  const failedTab = await tabIds('failed');
  ck('cancelled title is in Failed tab',
    failedTab.ids.includes(pauseT.id));
  r = await call('POST', '/v1/admin/titles',
    { action: 'retry', id: pauseT.id }, cookie);
  ck('retry cancelled Oracle upload re-queues for the worker',
    r.status === 200
    && r.data.item.processing_status === 'processing',
    `${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', '/v1/admin/worker/jobs/claim', {}, false,
    { 'x-worker-token': 'worker-secret-130' });
  ck('retried job is claimable again',
    r.data.job && r.data.job.upload_id === pauseUpload,
    JSON.stringify(r.data));
  // Worker failure report -> Failed with reason (no auto-retry
  // fake: Oracle re-run is the manual Retry above).
  r = await call('POST', `/v1/admin/uploads/${pauseUpload}/progress`,
    { stage: 'failed', error: 'download 404 from origin' }, false,
    { 'x-worker-token': 'worker-secret-130' });
  row = (await db.query('SELECT * FROM titles WHERE id=$1',
    [pauseT.id])).rows[0];
  ck('worker failure -> Failed + reason in note/logs',
    row.processing_status === 'failed'
    && /404/.test(row.processing_note || ''));

  // ---- broken check -------------------------------------------
  const { checkSourceUrl } = require(path.join(ROOT,
    'apps/api/src/routes/admin/titles.js'));
  const origFetch = global.fetch;
  let head404ThenGet = 0;
  global.fetch = async (url, opts = {}) => {
    if (String(url).includes('head404')) {
      head404ThenGet += 1;
      return { ok: opts.method === 'GET',
        status: opts.method === 'GET' ? 200 : 404,
        headers: { get: () => null } };
    }
    if (String(url).includes('slow')) {
      const e = new Error('The operation was aborted due to timeout');
      e.name = 'TimeoutError'; throw e;
    }
    if (String(url).includes('dead')) return { ok: false,
      status: 404, headers: { get: () => null } };
    return { ok: true, status: 200, headers: { get: () => null } };
  };
  try {
    let out = await checkSourceUrl('https://embed.example/head404');
    ck('broken check: HEAD 404 falls back to GET (not false Broken)',
      out.status === 'ready' && head404ThenGet >= 2,
      JSON.stringify(out));
    out = await checkSourceUrl('https://embed.example/slow');
    ck('broken check: timeout = unknown, never false Broken',
      out.status === 'unknown', JSON.stringify(out));
    out = await checkSourceUrl('https://embed.example/dead');
    ck('broken check: real 404 = broken with reason',
      out.status === 'broken' && /404/.test(out.reason || ''));
  } finally { global.fetch = origFetch; }
  // check-now must not touch processing sources / trash titles.
  const procSrcT = await mk('Proc Source Film', 'proc-source-film',
    { status: 'processing', processing: 'processing' });
  const ps = await src(procSrcT, 'https://embed.example/inflight',
    'processing', { kind: 'remote_link', storage: 'r2_oracle' });
  await src(trashT, 'https://embed.example/trashdead', 'ready');
  r = await call('POST', '/v1/admin/titles',
    { action: 'check-now' }, cookie);
  const psRow = (await db.query('SELECT * FROM sources WHERE id=$1',
    [ps.rows[0].id])).rows[0];
  ck('check-now leaves processing source status alone',
    psRow.status === 'processing', psRow.status);

  // ---- embed + destinations for Add Content --------------------
  await db.query(
    `INSERT INTO media_providers (name,type,template_url,status)
     VALUES ('VidCloud','embed','https://vidcloud.example/embed/{tmdb_id}','ready'),
            ('My New Server','upload_storage',NULL,'unchecked')`);
  r = await call('GET', '/v1/admin/media-providers', null, cookie);
  ck('media-providers: embed provider listed for Add Content',
    (r.data.embed_providers || []).some((p) => p.name === 'VidCloud')
    && (r.data.items || []).some((p) => p.name === 'VidCloud'),
    JSON.stringify(r.data.embed_providers));
  ck('media-providers: destinations incl. new server + Oracle',
    Array.isArray(r.data.destinations)
    && r.data.destinations.some((d) => d.label === 'My New Server')
    && r.data.destinations.some((d) => /oracle/i.test(d.label || d.kind || ''))
    && r.data.destinations.some((d) => /bunny/i.test(d.label || d.kind || ''))
    && r.data.destinations.some((d) => /r2/i.test(d.label || d.kind || '')),
    JSON.stringify(r.data.destinations));

  // ---- ONE broken count everywhere ----------------------------
  {
    const libBroken = (await tabIds('broken')).counts.broken;
    const dash = await call('GET', '/v1/admin/dashboard',
      null, cookie);
    ck('broken count: dashboard == Library tab',
      dash.data.needs_attention.broken_source === libBroken
      && dash.data.attention.broken === libBroken
      && dash.data.alert_counts.broken_source === libBroken
      && dash.data.counts.broken === libBroken,
      `lib=${libBroken} dash=${JSON.stringify([
        dash.data.needs_attention?.broken_source,
        dash.data.attention?.broken,
        dash.data.alert_counts?.broken_source,
        dash.data.counts?.broken])}`);
    const presence = await call('GET', '/v1/admin/presence',
      null, cookie);
    ck('broken count: presence/bell == Library tab',
      presence.data.broken_source === libBroken
      && presence.data.alert_counts.broken_source === libBroken
      && presence.data.counts.broken === libBroken,
      `lib=${libBroken} presence=${JSON.stringify([
        presence.data.broken_source,
        presence.data.alert_counts?.broken_source,
        presence.data.counts?.broken])}`);
    const alerts = await call('GET', '/v1/admin/dashboard',
      null, cookie);
    ck('broken count: dashboard alerts == Library tab',
      alerts.data.alert_counts.broken_source === libBroken);
    const media = await call('GET',
      '/v1/admin/media-providers?tabs=1', null, cookie);
    const m = media.data.media || {};
    ck('broken count: media server == Library tab',
      media.data.broken_count === libBroken
      && m.broken === libBroken
      && m.broken_titles_total === libBroken,
      `lib=${libBroken} media=${JSON.stringify([
        media.data.broken_count, m.broken,
        m.broken_titles_total])}`);
    const listTitleIds = (m.broken_sources || [])
      .map((x) => x.title_id);
    ck('media broken list: one row per broken title',
      new Set(listTitleIds).size === listTitleIds.length
      && listTitleIds.length === Math.min(20, libBroken),
      JSON.stringify(listTitleIds));
    const hostBroken = (m.embed_hosts || [])
      .reduce((sum, h) => sum + (h.broken || 0), 0);
    ck('media embed hosts: broken titles sum == Library tab',
      hostBroken === libBroken,
      `hosts=${hostBroken} lib=${libBroken}`);
    const scBroken = (m.source_counts || [])
      .reduce((sum, x) => sum + (x.broken || 0), 0);
    ck('media source counts: broken titles sum == Library tab',
      scBroken === libBroken,
      `source_counts=${scBroken} lib=${libBroken} `
      + JSON.stringify(m.source_counts));
  }

  // ---- download + audio OFF, subtitle auto ON ------------------
  r = await call('POST', `/v1/admin/titles/${readyM.id}/downloads`,
    { downloads: [{ quality: '720p',
      url: 'https://files.example/r720.mp4' }] }, cookie);
  ck('download endpoint disabled honestly',
    r.status === 501 && r.data.code === 'download_disabled',
    `${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', '/v1/admin/titles',
    { action: 'add-audio', id: readyM.id,
      link: 'https://files.example/bn.m4a', language: 'Bangla' },
    cookie);
  ck('add-audio disabled honestly',
    r.status === 501 && r.data.code === 'audio_disabled',
    `${r.status} ${JSON.stringify(r.data)}`);
  // Public detail never serves downloads, even with rows+flags.
  await db.query(
    `UPDATE titles SET download_enabled=true, own_or_licensed=true
     WHERE id=$1`, [readyM.id]);
  await db.query(
    `INSERT INTO download_links (title_id,quality,url,format)
     VALUES ($1,'720p','https://files.example/r720.mp4','mp4')`,
    [readyM.id]);
  await db.query(
    `INSERT INTO settings (key,value) VALUES ('download',$1)
     ON CONFLICT (key) DO UPDATE SET value=$1`,
    [JSON.stringify({ enabled: true, website: true })]);
  r = await call('GET', `/v1/public/title/${readyM.sx_id}`, null, false);
  ck('public detail: downloads off (empty, disabled flag)',
    r.status === 200 && r.data.downloads.length === 0
    && r.data.download_enabled === false,
    JSON.stringify(r.data.downloads));
  // Play serves subtitles, never audio tracks.
  await db.query(
    `INSERT INTO tracks (title_id,kind,language,url)
     VALUES ($1,'audio','Bangla','https://files.example/bn.m4a'),
            ($1,'subtitle','Bangla','https://files.example/bn.srt')`,
    [readyM.id]);
  // check-now above really probed the example hosts (DNS
  // fails there) — restore the working-embed truth for Play.
  await db.query(
    `UPDATE sources SET status='ready', broken_reason=NULL
     WHERE title_id=$1`, [readyM.id]);
  r = await call('POST', `/v1/public/play/${readyM.id}`, {}, false);
  ck('play: subtitle track served, audio track not served',
    r.status === 200
    && r.data.tracks.some((t) => t.kind === 'subtitle')
    && !r.data.tracks.some((t) => t.kind === 'audio'),
    `${r.status} ${JSON.stringify(r.data)}`);
  // Subtitle auto-attach still works; downloads in the same
  // payload are skipped with a warning, not saved.
  r = await call('POST', `/v1/admin/titles/${readyS.id}/auto-attach`,
    { downloads: [{ quality: '1080p',
        url: 'https://files.example/s1080.mp4' }],
      subtitles: [{ language: 'Bangla',
        url: 'https://files.example/s-bn.srt' }] }, cookie);
  ck('auto-attach: subtitle attaches, download skipped+warned',
    r.status === 200 && r.data.subtitles.length === 1
    && r.data.downloads.length === 0
    && (r.data.warnings || []).some((w) => /download/i.test(w)),
    JSON.stringify(r.data));

  // ---- trash bulk ----------------------------------------------
  const trash2 = await mk('Trash Two', 'trash-two',
    { status: 'trash' });
  r = await call('POST', '/v1/admin/titles',
    { action: 'delete-selected', ids: [trash2.id, readyM.id] },
    cookie);
  ck('delete-selected: trash only, live title untouched',
    r.status === 200 && r.data.deleted === 1
    && (await db.query('SELECT 1 FROM titles WHERE id=$1',
      [readyM.id])).rows.length === 1);
  r = await call('POST', '/v1/admin/titles',
    { action: 'empty-trash' }, cookie);
  const trashTab = await tabIds('trash');
  ck('empty-trash: Trash tab empty, count 0',
    r.status === 200 && trashTab.total === 0
    && trashTab.counts.trash === 0);

  // Automatic broken check: saved schedule due -> a Library
  // load kicks the batch in the background (last_check moves).
  await db.query(
    `INSERT INTO settings (key,value) VALUES ('broken_check',$1)
     ON CONFLICT (key) DO UPDATE SET value=$1`,
    [JSON.stringify({ repeat: 'daily', auto_check: true,
      last_check: new Date(Date.now() - 25 * 3600000).toISOString() })]);
  require(path.join(ROOT,
    'apps/api/src/repositories/settings.js'))
    .invalidateSetting('broken_check');
  await call('GET', '/v1/admin/titles?tab=all&per_page=5',
    null, cookie);
  let autoMoved = false;
  for (let i = 0; i < 20 && !autoMoved; i += 1) {
    await new Promise((res) => setTimeout(res, 500));
    const v = (await db.query(
      "SELECT value FROM settings WHERE key='broken_check'"))
      .rows[0]?.value;
    autoMoved = v && Date.now() - new Date(v.last_check) < 60000;
  }
  ck('automatic broken check runs when schedule is due',
    autoMoved);

  srv.close();
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
