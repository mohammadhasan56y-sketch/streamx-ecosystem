// Embed allowlist (exact host, server-side) + Media Server tabs.
// - Embed sources save/play only from allowlisted exact hosts
//   (configured Embed provider template/base host or
//   EMBED_ALLOWED_HOSTS); subdomain/look-alike/http/private/
//   own-host/credential/port/IP embeds are rejected on every
//   save path and filtered at public playback.
// - Iframe sandbox policy is server-decided, no popups/forms.
// - Media Server tabs (Overview/Sources/Storage/Queue/Jobs/
//   Delivery/Security/Logs) render existing data only
//   (GET /admin/media-providers?tabs=1 aggregates).
// Run: node apps/api/tests/media-embed-allowlist.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.NODE_ENV = 'production';
delete process.env.EMBED_ALLOWED_HOSTS;
delete process.env.ADMIN_EMAIL;

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

  // ---- static: tabs + sandbox in UI ---------------------------
  const page = read('apps/admin/app/media-server/page.jsx');
  for (const label of ['Inbuilt Storage', 'Worker & Encoding',
      'Embed System'])
    ck(`media tab ${label}`, page.includes(`'${label}'`));
  // v1.0.30 owner: Media Server = add/remove only, so the page
  // no longer loads ?tabs=1 catalog data (API payload itself is
  // still covered below for other consumers).
  ck('media tabs use ?tab= links, no ?tabs=1 data on page',
    page.includes('useUrlTab') && !page.includes("'?tabs=1'"));
  const player = read('apps/web/components/player/Player.jsx');
  ck('player sandbox from server policy, exact-host checked',
    player.includes('sandbox={embedSandbox}')
      && player.includes('source?.embed_host')
      && !player.includes('allow-forms')
      && !player.includes('allow-popups'));
  for (const f of ['apps/web/features/title/TitleView.jsx',
      'apps/admin/features/content/add-content/PosterCard.jsx',
      'apps/admin/features/content/add-content/PreviewPhase.jsx',
      'apps/admin/features/content/add-content/MediaDownloadCard.jsx'])
    ck(`trailer iframe sandboxed: ${path.basename(f)}`,
      read(f).includes('sandbox="allow-scripts allow-same-origin allow-presentation"'));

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
  // ---- unit: validateEmbedUrl exact-host rules ----------------
  const { validateEmbedUrl, providerEmbedHosts, EMBED_SANDBOX } =
    require(path.join(ROOT,
      'apps/api/src/services/media/embedAllowlist.js'));
  const allow = { configured: true,
    hosts: new Set(['embed.example']) };
  ck('exact host allowed',
    validateEmbedUrl('https://embed.example/movie/1', allow).ok);
  ck('case + trailing dot still exact host',
    validateEmbedUrl('https://EMBED.example./movie/1', allow).ok);
  ck('subdomain does NOT match allowlisted host',
    !validateEmbedUrl('https://sub.embed.example/movie/1', allow).ok);
  ck('look-alike suffix host blocked',
    !validateEmbedUrl('https://embed.example.evil.example/x', allow).ok);
  ck('http embed blocked',
    validateEmbedUrl('http://embed.example/x', allow).code
      === 'embed_https_required');
  ck('credential URL blocked',
    !validateEmbedUrl('https://user:pass@embed.example/x', allow).ok);
  ck('non-standard port blocked',
    !validateEmbedUrl('https://embed.example:8443/x', allow).ok);
  ck('private host blocked',
    !validateEmbedUrl('https://127.0.0.1/x',
      { configured: false, hosts: new Set() }).ok);
  ck('raw IP host blocked when not allowlisted',
    !validateEmbedUrl('https://93.184.216.34/x',
      { configured: false, hosts: new Set() }).ok);
  ck('own web host blocked',
    validateEmbedUrl(
      'https://streamx-web-testing.vercel.app/x',
      { configured: false, hosts: new Set() }).code
      === 'embed_own_host');
  ck('own-host subdomain blocked',
    !validateEmbedUrl(
      'https://evil.streamx-web-testing.vercel.app/x',
      { configured: false, hosts: new Set() }).ok);
  const unconfigured = validateEmbedUrl(
    'https://anything.example/x',
    { configured: false, hosts: new Set() });
  ck('unconfigured allowlist: https public passes, flagged',
    unconfigured.ok && unconfigured.allowlist_configured === false
      && unconfigured.allowed === false);
  ck('sandbox has no popups/forms/top-navigation',
    EMBED_SANDBOX === 'allow-scripts allow-same-origin allow-presentation');
  ck('provider hosts: embed template host only',
    JSON.stringify(providerEmbedHosts({ type: 'embed',
      template_url: 'https://embed.example/movie/{tmdb}',
      config: { episodeTemplate:
        'https://embed.example/tv/{tmdb}/{season}/{episode}' } }))
      === JSON.stringify(['embed.example']));
  ck('provider hosts: storage provider contributes none',
    providerEmbedHosts({ type: 'upload_storage',
      config: { cdn: 'https://cdn.example' } }).length === 0);

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  // Provider save-time probe must not hit the real network:
  // embed.example answers 200, everything else passes through.
  const realFetch = global.fetch;
  global.fetch = (url, opts) => (String(url).includes('embed.example')
    ? Promise.resolve(new Response('ok', { status: 200 }))
    : realFetch(url, opts));
  const call = async (method, url, body, cookie = null) => {
    const r = await realFetch(base + url, { method,
      headers: { 'content-type': 'application/json',
        ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* plain */ }
    return { status: r.status, json, text,
      setCookie: r.headers.get('set-cookie') || '' };
  };
  const cookieOf = (r, name) => {
    const m = r.setCookie.match(new RegExp(`${name}=([^;]+)`));
    return m ? `${name}=${m[1]}` : null;
  };
  const mkMovie = (title, link) => call('POST', '/v1/admin/titles', {
    type: 'movie', title, releaseDate: '2020-01-01',
    sourceType: 'embed', link, publish: true,
    languages: ['English'], genres: ['Drama'] }, admin);
  let admin = null;
  try {
    let r = await call('POST', '/v1/auth/setup',
      { username: 'owner', password: 'owner-password-1' });
    admin = cookieOf(r, 'sx_admin');
    ck('admin setup', r.status === 201 && !!admin, `${r.status}`);

    // Allowlist not configured yet: https embed saves, flagged.
    r = await mkMovie('Embed First', 'https://embed.example/embed/1');
    const firstId = r.json?.item?.id;
    ck('embed saves before allowlist configured, flagged',
      !!firstId && r.json.item.playable === true
        && r.json.embed?.allowlist_configured === false
        && r.json.embed?.host === 'embed.example',
      JSON.stringify(r.json).slice(0, 300));
    r = await call('POST', `/v1/public/play/${firstId}`, {});
    ck('play returns exact embed_host + safe sandbox',
      r.status === 200
        && r.json.source.embed_host === 'embed.example'
        && r.json.source.sandbox === EMBED_SANDBOX,
      JSON.stringify(r.json).slice(0, 300));

    // Unsafe embed provider templates cannot poison allowlist.
    for (const [name, tpl] of [
        ['own host', 'https://streamx-web-testing.vercel.app/{tmdb}'],
        ['http', 'http://embed.example/{tmdb}'],
        ['private', 'https://127.0.0.1/{tmdb}']]) {
      r = await call('POST', '/v1/admin/media-providers',
        { action: 'create', type: 'embed', name: `Bad ${name}`,
          movieTemplate: tpl }, admin);
      ck(`embed provider template rejected: ${name}`,
        r.status === 400, `${r.status} ${r.text.slice(0, 160)}`);
    }

    // Configure the Embed provider -> exact-host enforcement ON.
    r = await call('POST', '/v1/admin/media-providers',
      { action: 'create', type: 'embed', name: 'MyEmbed',
        movieTemplate: 'https://embed.example/movie/{tmdb}',
        episodeTemplate:
          'https://embed.example/tv/{tmdb}/{season}/{episode}' },
      admin);
    ck('embed provider created (allowlist ON)',
      r.status === 201, `${r.status} ${r.text.slice(0, 200)}`);

    r = await mkMovie('Embed Allowed', 'https://embed.example/embed/2');
    ck('allowlisted exact host saves + playable',
      r.json?.item?.playable === true
        && r.json.embed?.allowed === true,
      JSON.stringify(r.json).slice(0, 300));

    for (const [name, link] of [
        ['other host', 'https://evil.example/embed/3'],
        ['subdomain', 'https://sub.embed.example/embed/3'],
        ['http', 'http://embed.example/embed/3'],
        ['own host', 'https://streamx-web-testing.vercel.app/x']]) {
      r = await mkMovie(`Embed Blocked ${name}`, link);
      const n = (await db.query(
        'SELECT count(*)::int AS n FROM sources WHERE title_id=$1',
        [r.json?.item?.id])).rows[0].n;
      ck(`embed save blocked: ${name}`,
        r.json?.item?.playable !== true && n === 0
          && /not allowlisted|https|StreamX host/
            .test(r.json?.warning || ''),
        JSON.stringify(r.json).slice(0, 300));
    }

    // Nested source CRUD enforces too.
    r = await call('POST', `/v1/admin/titles/${firstId}/sources`,
      { kind: 'embed', url: 'https://evil.example/x' }, admin);
    ck('nested embed other host rejected 400',
      r.status === 400 && /not allowlisted/.test(r.json?.error || ''),
      `${r.status} ${r.text.slice(0, 200)}`);
    r = await call('POST', `/v1/admin/titles/${firstId}/sources`,
      { kind: 'embed', url: 'https://embed.example/embed/extra' },
      admin);
    ck('nested embed allowlisted host saved', r.status === 201,
      `${r.status}`);

    // Episode sources: evil link dropped with warning, good saves.
    r = await call('POST', '/v1/admin/titles', {
      type: 'series', title: 'Embed Series',
      releaseDate: '2020-01-01', publish: false,
      languages: ['English'], genres: ['Drama'],
      episodes: [{ season: 1, episode: 1 },
        { season: 1, episode: 2 }] }, admin);
    const seriesId = r.json?.item?.id;
    r = await call('POST', '/v1/admin/titles', {
      action: 'save-episode-sources', id: seriesId,
      episodes: [
        { season: 1, episode: 1, link: 'https://evil.example/e1' },
        { season: 1, episode: 2,
          link: 'https://embed.example/tv/9/1/2' }] }, admin);
    ck('episode evil link dropped + warning, good link ready',
      r.json?.ready === 1
        && (r.json.warnings || []).some(w =>
          /not allowlisted/.test(w)),
      JSON.stringify(r.json).slice(0, 400));

    // Auto-source template override to evil host generates none.
    r = await call('POST',
      `/v1/admin/titles/${seriesId}/episodes/auto-source`,
      { template: 'https://evil.example/tv/9/{season}/{episode}' },
      admin);
    ck('auto-source evil template generates 0, reason given',
      r.json?.generated === 0
        && (r.json.skipped || []).some(s =>
          /not allowlisted/.test(s.reason)),
      JSON.stringify(r.json).slice(0, 400));

    // Legacy stored row on a non-allowlisted host: play filters.
    const legacy = (await db.query(
      `INSERT INTO titles (title,slug,type,release_date,status,
         published_at) VALUES ('Legacy Embed','legacy-embed',
         'movie','2020-01-01','published',now()) RETURNING id`))
      .rows[0];
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://legacy.example/x','ready')`,
      [legacy.id]);
    r = await call('POST', `/v1/public/play/${legacy.id}`, {});
    ck('legacy non-allowlisted embed blocked at play',
      r.status === 404 && r.json?.code === 'no_source',
      `${r.status} ${r.text.slice(0, 200)}`);
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://embed.example/embed/legacy','ready')`,
      [legacy.id]);
    r = await call('POST', `/v1/public/play/${legacy.id}`, {});
    ck('play returns only allowlisted source of the two',
      r.status === 200 && r.json.sources.length === 1
        && r.json.source.embed_host === 'embed.example',
      JSON.stringify(r.json).slice(0, 300));

    // Seed queue/job/upload rows for tabs data.
    await db.query(
      `INSERT INTO processing_jobs (title_id,step,progress_pct,
         queue_position,provider) VALUES ($1,'encoding',40,1,'bunny')`,
      [firstId]);
    await db.query(
      `INSERT INTO processing_jobs (title_id,step,progress_pct,error)
       VALUES ($1,'failed',10,'encode failed')`, [firstId]);
    await db.query(
      `INSERT INTO uploads (title_id,file_name,destination,provider,
         status,stage,progress_pct)
       VALUES ($1,'movie.mkv','bunny','bunny','uploading',
         'processing',55)`, [firstId]);

    r = await call('GET', '/v1/admin/media-providers?tabs=1',
      null, admin);
    const m = r.json?.media || {};
    ck('tabs payload: source counts real',
      Array.isArray(m.source_counts) && m.source_counts.length > 0
        && m.source_counts.some(c => c.kind === 'embed'));
    ck('tabs payload: embed hosts annotated allowed/blocked',
      (m.embed_hosts || []).some(h => h.host === 'embed.example'
          && h.allowed === true)
        && (m.embed_hosts || []).some(h =>
          h.host === 'legacy.example' && h.blocked_at_play === true),
      JSON.stringify(m.embed_hosts));
    ck('tabs payload: queue has active job only',
      (m.queue || []).length === 1
        && m.queue[0].step === 'encoding'
        && m.queue[0].title === 'Embed First');
    ck('tabs payload: jobs include failed history',
      (m.jobs || []).some(j => j.step === 'failed'
        && /encode failed/.test(j.error || '')));
    ck('tabs payload: uploads active + counts',
      (m.uploads_active || []).length === 1
        && (m.upload_counts || []).some(u => u.destination === 'bunny'));
    ck('tabs payload: delivery + logs + allowlist truth',
      typeof m.delivery?.views_7d === 'number'
        && Array.isArray(m.logs) && m.logs.length > 0
        && m.embed_allowlist?.configured === true
        && m.embed_allowlist.hosts.some(h =>
          h.host === 'embed.example' && h.via === 'MyEmbed')
        && m.embed_allowlist.blocked_sources >= 1
        && m.embed_allowlist.sandbox === EMBED_SANDBOX,
      JSON.stringify(m.embed_allowlist));
    r = await call('GET', '/v1/admin/media-providers', null, admin);
    ck('providers payload without ?tabs=1 stays light',
      r.status === 200 && r.json.media === undefined
        && Array.isArray(r.json.items));
  } catch (err) {
    fail++;
    console.log('FAIL exception', err && err.stack || err);
  } finally {
    global.fetch = realFetch;
    server.close();
    await db.close().catch(() => {});
  }
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
