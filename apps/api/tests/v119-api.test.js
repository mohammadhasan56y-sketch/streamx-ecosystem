// v1.0.19 API/DB regressions (owner fix list, API side):
// row primary ranking + catalog<120 multiple-row / >=120
// one-card, auth hash/session/rate-limit, honest 2FA disable,
// guest mode on/off, requests/comments dismiss=delete +
// record search, Telegram owner-exact movie/series templates,
// recovery code generate/view/sign-in, email-code honest 501,
// backup remove-test-data + activity limit, one sitemap, PWA
// manifest icons, edit watch-source save/connect, Discover
// OMDb default row, fresh DB + v1.0.19 migration twice.
// Run: node apps/api/tests/v119-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
delete process.env.ADMIN_EMAIL;
delete process.env.OMDB_API_KEY;

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };

  // ---- DB + HTTP ----
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  const migration = fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // idempotent: twice must not throw
  ck('fresh DB + v1.0.26 migration twice', true);
  const genreRows = (await db.query(
    `SELECT slug FROM rows WHERE slug IN
     ('thriller','fantasy','documentary','hindi-dub-animation',
      'adventure-animation','upcoming-animation')`)).rows;
  ck('accurate genre/animation rows seeded',
    genreRows.length === 6, JSON.stringify(genreRows));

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

  // ---- unit: crypto ----
  const cryptoUtil = require(path.join(ROOT,
    'apps/api/src/utils/crypto.js'));
  const h = cryptoUtil.hashPassword('correct horse battery');
  ck('password hash carries scrypt params',
    h.startsWith('scrypt$32768$8$1$'), h);
  ck('password verify ok/wrong',
    cryptoUtil.verifyPassword('correct horse battery', h)
    && !cryptoUtil.verifyPassword('wrong', h));
  const legacySalt = Buffer.from('0123456789abcdef');
  const legacyHash = require('crypto').scryptSync(
    'old-password', legacySalt, 64);
  const legacy = `scrypt$${legacySalt.toString('base64')}`
    + `$${legacyHash.toString('base64')}`;
  ck('legacy scrypt$salt$hash still verifies',
    cryptoUtil.verifyPassword('old-password', legacy));
  ck('tampered hash params rejected',
    !cryptoUtil.verifyPassword('x',
      'scrypt$999999999$8$1$AAAA$AAAA'));
  ck('encryption round-trip + works probe',
    cryptoUtil.encryptionKeyWorks()
    && cryptoUtil.decryptValue(
      cryptoUtil.encryptValue('secret-value')) === 'secret-value');
  ck('decrypt rejects malformed stored value',
    cryptoUtil.decryptValue('v1:short:short:short') === null);

  // ---- unit: row primary ranking ----
  const computed = require(path.join(ROOT,
    'apps/api/src/services/catalog/computedRows.js'));
  const hw = { id: 'hw', type: 'movie', country: 'United States',
    languages: ['English'], genres: ['Action', 'Drama'],
    dub_languages: [], ott_platforms: ['Netflix'] };
  ck('primary row = Hollywood for US Action title',
    computed.primaryRowSlug(hw) === 'hollywood');
  ck('affinity primary < genre1 < genre2 < OTT',
    computed.rowAffinity({ slug: 'hollywood', row_group: 'country' }, hw) === 0
    && computed.rowAffinity({ slug: 'action', row_group: 'genre' }, hw) === 2
    && computed.rowAffinity({ slug: 'drama', row_group: 'genre' }, hw) === 3
    && computed.rowAffinity({ slug: 'ott-platform', row_group: 'top' }, hw) === 5);
  ck('primary row = Korean Bangla Dub for dubbed Korean',
    computed.primaryRowSlug({ type: 'series',
      country: 'South Korea', languages: ['Korean'],
      genres: ['Romance'], dub_languages: ['Bangla'] })
      === 'korean-bangla-dub');
  const mkRow = (slug, group, titles) => ({ slug, name: slug,
    page: 'home', row_group: group, enabled: true,
    min_titles: 6, titles, count: titles.length,
    placed_ids: [] });
  // Small catalog: same card in multiple rows, primary first.
  const other = { id: 'it', type: 'movie', country: 'Italy',
    languages: ['Italian'], genres: ['Action'],
    dub_languages: [] };
  let entries = computed.dedupePageRows([
    mkRow('hollywood', 'country', [other, hw]),
    mkRow('action', 'genre', [hw, other]),
  ]);
  ck('catalog<120: card in multiple rows',
    entries[0].titles.length === 2
    && entries[1].titles.length === 2
    && entries[0].small_catalog === true);
  ck('primary title first in primary row, later elsewhere',
    entries[0].titles[0].id === 'hw'
    && entries[1].titles[0].id === 'it'
    && entries[1].titles[1].id === 'hw',
    JSON.stringify(entries.map((e) => e.titles.map((t) => t.id))));
  // Large catalog >=120: one card one row.
  const many = Array.from({ length: 130 }, (_, i) => ({
    id: `t${i}`, type: 'movie', country: 'United States',
    languages: ['English'], genres: ['Action'],
    dub_languages: [] }));
  entries = computed.dedupePageRows([
    mkRow('hollywood', 'country', many),
    mkRow('action', 'genre', many),
  ]);
  const seen = new Set(); let dup = false;
  for (const e of entries) for (const t of e.titles) {
    if (seen.has(t.id)) dup = true; seen.add(t.id);
  }
  ck('catalog>=120: one card one row, all placed',
    !dup && seen.size === 130
    && entries[0].small_catalog === false,
    `seen=${seen.size} dup=${dup}`);

  // ---- unit: Telegram templates ----
  const autoPost = require(path.join(ROOT,
    'apps/api/src/services/autopost/autoPost.js'));
  const movieText = autoPost.renderTemplate(
    autoPost.TELEGRAM_MOVIE_TEMPLATE, {
      title: 'Parasite', release_date: '2019-05-30',
      runtime_minutes: 132, age_rating: '16+',
      genres: ['Thriller', 'Drama'], languages: ['Korean'],
      dub_languages: ['Bangla'], qualities: ['1080p', '720p'],
      story: 'A summary that must never post' });
  ck('telegram movie exact design, no summary',
    movieText === ['Parasite (2019)', '━━━━━━━━━━━━━━━━',
      '⏱️ 2h 12m  •  🏷 16+', '🎭 Thriller, Drama',
      '🔊 Korean, Bangla', '💿 1080p • 720p'].join('\n'),
    movieText);
  const seriesText = autoPost.renderTemplate(
    autoPost.TELEGRAM_SERIES_TEMPLATE, {
      title: 'Show', year: 2026, age_rating: '13+',
      genres: ['Drama'], languages: ['Bangla'],
      qualities: ['1080p'] },
    { season: 1, episode_number: 9, season_episode_count: 9,
      ongoing: true });
  ck('telegram series exact design',
    seriesText === ['Show (2026)', '📺 NEW EPISODE',
      '━━━━━━━━━━━━━━━━', '🆕 S01 · E09',
      '📼 Season 1: 9 episodes streaming · ongoing',
      '🏷 13+', '🎭 Drama', '🔊 Bangla', '💿 1080p'].join('\n'),
    seriesText);
  ck('telegram missing data lines dropped',
    autoPost.renderTemplate(autoPost.TELEGRAM_MOVIE_TEMPLATE,
      { title: 'NoData' }) === 'NoData\n━━━━━━━━━━━━━━━━');
  ck('legacy summary template detected',
    autoPost.isLegacyTelegramTemplate(
      '🎬 {title} ({year})\n⭐ Rating: {rating}\n▶️ Watch now: {url}\n#StreamX'));

  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = {};
  const cookieHeader = () => Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`).join('; ');
  const call = async (method, url, body, useCookie = true) => {
    const r = await fetch(base + url, { method,
      headers: { 'content-type': 'application/json',
        ...(useCookie && cookieHeader() ? { cookie: cookieHeader() } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const setCookie = r.headers.get('set-cookie');
    if (setCookie) {
      const [pair] = setCookie.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) jar[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* xml etc */ }
    return { status: r.status, json, text,
      headers: r.headers };
  };
  try {
    let r = await call('GET', '/v1/auth/status', null, false);
    ck('auth status methods honest 2FA off',
      r.json.methods.password === 'on'
      && r.json.methods.passkey === 'off'
      && r.json.methods.face_id === 'off'
      && r.json.methods.totp === 'off'
      && r.json.methods.email_code === 'off',
      JSON.stringify(r.json.methods));
    r = await call('POST', '/v1/auth/setup',
      { username: 'owner', password: 'owner-password-1' }, false);
    ck('admin setup + session cookie', r.status === 201
      && !!jar.sx_admin, `${r.status}`);
    // recovery codes generate/view/sign-in
    r = await call('POST', '/v1/admin/security',
      { action: 'generate-recovery-codes' });
    const codes = r.json.recoveryCodes || [];
    ck('generate-recovery-codes returns recoveryCodes',
      codes.length === 8 && codes[0].includes('-'),
      JSON.stringify(r.json).slice(0, 200));
    r = await call('GET', '/v1/admin/security/recovery-codes');
    ck('recovery view = count only, no plaintext',
      r.json.remaining === 8 && r.json.codes === null
      && r.json.can_view_plaintext === false);
    r = await call('GET', '/v1/auth/status', null, false);
    ck('methods.recovery on while codes remain',
      r.json.methods.recovery === 'on');
    r = await call('POST', '/v1/auth/recovery-code',
      { code: codes[0].toLowerCase().replace(/-/g, ' ') }, false);
    ck('recovery code signs in once',
      r.status === 200 && r.json.recovery_remaining === 7,
      `${r.status} ${JSON.stringify(r.json)}`);
    r = await call('POST', '/v1/auth/recovery-code',
      { code: codes[0] }, false);
    ck('recovery code reuse rejected', r.status === 401);
    r = await call('POST', '/v1/auth/email-code',
      { email: 'owner@example.com' }, false);
    ck('email-code honest 501 when not connected',
      r.status === 501
      && r.json.code === 'email_code_not_connected');
    r = await call('GET', '/v1/admin/security');
    ck('security two_factor honestly disabled',
      r.json.two_factor.enabled === false
      && r.json.faceId === 'Not available'
      && r.json.encryption_key_works === true);

    // anonymous request dismiss=delete + records
    // requests/comments dismiss=delete + records
    const title = (await db.query(
      `INSERT INTO titles (type,title,slug,status)
       VALUES ('movie','Real Film','real-film','published')
       RETURNING id`)).rows[0];
    const reqRow = (await db.query(
      `INSERT INTO requests (title,status)
       VALUES ('Wanted Film','pending') RETURNING id`)).rows[0];
    r = await call('POST', '/v1/admin/requests',
      { action: 'dismiss', id: reqRow.id });
    ck('request dismiss deletes row',
      r.json.deleted === true
      && (await db.query('SELECT id FROM requests WHERE id=$1',
        [reqRow.id])).rows.length === 0);
    r = await call('GET',
      '/v1/admin/requests/records?q=Wanted');
    ck('request record search by text',
      r.json.records.length === 1
      && r.json.records[0].title === 'Wanted Film'
      && r.json.records[0].status === 'dismissed',
      JSON.stringify(r.json.records));
    const today = new Date().toLocaleDateString('en-CA',
      { timeZone: 'Asia/Dhaka' });
    r = await call('GET',
      `/v1/admin/requests/records?date=${today}&q=Wanted`);
    ck('request record search by date+text',
      r.json.records.length === 1);
    // remove-test-data + activity limit
    await db.query(
      `INSERT INTO titles (type,title,slug,status)
       VALUES ('movie','Test Movie','test-movie','draft')`);
    r = await call('POST', '/v1/admin/system',
      { action: 'remove-test-data',
        remove: { titles: true, requests: true }, confirm: true });
    ck('remove-test-data returns removed counts',
      r.json.removed.titles === 1
      && r.json.counts.titles === 1, JSON.stringify(r.json));
    ck('real title survives test-data removal',
      (await db.query(
        "SELECT id FROM titles WHERE slug='real-film'"))
        .rows.length === 1);
    r = await call('GET', '/v1/admin/system?activity_limit=5');
    ck('activity limit honoured',
      r.json.activity_limit === 5
      && r.json.activity.length <= 5
      && typeof r.json.activity_total === 'number');

    // edit watch source save/connect (nested shape)
    const provider = (await db.query(
      `INSERT INTO media_providers (name,type,template_url)
       VALUES ('EmbedCo','embed',
         'https://embed.example/movie/{tmdbId}') RETURNING id`))
      .rows[0];
    await db.query('UPDATE titles SET tmdb_id=555 WHERE id=$1',
      [title.id]);
    r = await call('POST', '/v1/admin/titles', {
      action: 'save-source', id: title.id,
      source: { provider_id: provider.id, type: 'embed' } });
    ck('save-source nested provider template connects',
      r.json.source_saved === true
      && r.json.item.url === 'https://embed.example/movie/555',
      JSON.stringify(r.json).slice(0, 300));
    const series = (await db.query(
      `INSERT INTO titles (type,title,slug,status,tmdb_id)
       VALUES ('series','Real Show','real-show','published',777)
       RETURNING id`)).rows[0];
    await db.query(
      `UPDATE media_providers SET config=$1::jsonb WHERE id=$2`,
      [JSON.stringify({ episodeTemplate:
        'https://embed.example/tv/{tmdbId}/{season}/{episode}' }),
       provider.id]);
    r = await call('POST', '/v1/admin/titles', {
      action: 'save-episode-sources', id: series.id,
      provider_id: provider.id,
      episodes: [{ season: 1, episode: 1 },
        // Allowlisted exact host (EmbedCo template host): a
        // link on any other host is now blocked server-side —
        // see media-embed-allowlist.test.js.
        { season: 1, episode: 2, url: 'https://embed.example/e2' },
        { season: 1, episode: 3, airDate: '2099-01-01' }] });
    ck('save-episode-sources template+alias+unaired',
      r.json.ready === 2 && r.json.coming_soon === 1
      && r.json.episodes[0].source_url
        === 'https://embed.example/tv/777/1/1'
      && r.json.episodes[2].source_url === null,
      JSON.stringify(r.json).slice(0, 400));

    // sitemap one + manifest icons
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://example.com/v','ready')`,
      [title.id]);
    r = await call('GET', '/v1/public/sitemap', null, false);
    ck('one sitemap only',
      Object.keys(r.json.parts || {}).length === 1
      && !!r.json.parts['sitemap.xml']
      && String(r.json.sitemap_url).endsWith('/sitemap.xml'),
      JSON.stringify(r.json.parts));
    r = await call('GET', '/v1/public/manifest.webmanifest',
      null, false);
    ck('manifest icons correct sizes/purpose',
      r.json.icons.some((i) => i.sizes === '192x192')
      && r.json.icons.some((i) => i.sizes === '512x512'
        && i.purpose === 'maskable')
      && r.json.icons.every((i) => i.src.startsWith(
        'https://streamx-web-testing.vercel.app/icons/')),
      JSON.stringify(r.json.icons));
    // login rate limit shape (wrong password stays generic)
    r = await call('POST', '/v1/auth/login',
      { username: 'nobody', password: 'whatever-123' }, false);
    ck('unknown admin login generic 401', r.status === 401);
  } finally {
    server.close();
  }
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
