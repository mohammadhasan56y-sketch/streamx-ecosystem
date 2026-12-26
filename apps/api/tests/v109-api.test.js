// v1.0.9 API regression: two Telegram bots (public/admin) real
// send + templates, Sentry/R2/GA/Facebook/Discord real checks,
// publish auto-post, unaired episodes, broken reason/next-check,
// counts one source, brand/GA site-config, sitemap freshness,
// real match_pct only, cast photos, My Account endpoints,
// profile switch/preferences/playback, devices, play diagnostics.
// No real keys — provider network is stubbed.
// Run: node apps/api/tests/v109-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';

const realFetch = fetch;
const sent = []; // {url, body}
let telegramSendFails = false;
const jsonRes = (status, body) => ({
  status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => JSON.stringify(body),
  headers: { get: () => 'application/json' },
});
global.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, opts);
  let body = null; try { body = opts?.body ? JSON.parse(opts.body) : null; } catch { body = null; }
  if (u.includes('api.telegram.org')) {
    if (u.includes('bad-token'))
      return jsonRes(401, { ok: false, description: 'Unauthorized' });
    if (u.includes('/getMe'))
      return jsonRes(200, { ok: true, result: { username: 'sxbot' } });
    if (u.includes('/getChat')) {
      if (u.includes('missing-channel'))
        return jsonRes(400, { ok: false, description: 'chat not found' });
      return jsonRes(200, { ok: true,
        result: { title: 'StreamX Channel', username: 'mystreamx' } });
    }
    sent.push({ url: u, body });
    if (telegramSendFails)
      return jsonRes(400, { ok: false, description: 'chat not found' });
    return jsonRes(200, { ok: true, result: { message_id: 1 } });
  }
  if (u.includes('graph.facebook.com')) {
    if (u.includes('/feed')) { sent.push({ url: u, body });
      return jsonRes(200, { id: '123_456' }); }
    return jsonRes(200, { id: '123', name: 'StreamX Page' });
  }
  if (u.includes('discord.com/api/webhooks')) {
    if (opts?.method === 'POST') { sent.push({ url: u, body });
      return jsonRes(204, {}); }
    return jsonRes(200, { id: '999', name: 'streamx-hook' });
  }
  if (u.includes('ingest.sentry.io')) {
    // v1.0.10: DSN check posts a client_report envelope to ingest.
    if (u.includes('badkey')) return jsonRes(401, {});
    return jsonRes(200, { id: 'evt1' });
  }
  if (u.includes('r2.cloudflarestorage.com')) {
    if (u.includes('/bad-bucket')) return jsonRes(403, {});
    return jsonRes(200, {});
  }
  if (u.includes('api.resend.com/domains'))
    return jsonRes(200, { data: [] });
  if (u.includes('api.resend.com/emails')) {
    sent.push({ url: u, body });
    return jsonRes(200, { id: 'email-1' });
  }
  if (u.includes('video.bunnycdn.com'))
    return jsonRes(200, { Id: 12345, Name: 'StreamX' });
  return jsonRes(404, {});
};

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const { PGlite } = await import('@electric-sql/pglite');

  // ---- migration on old schema, twice = idempotent
  const old = new PGlite();
  await old.exec(`
    CREATE TABLE titles (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
    CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}');
    CREATE TABLE auto_post_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title_id uuid, channel text NOT NULL
        CHECK (channel IN ('telegram','facebook','discord')),
      kind text NOT NULL DEFAULT 'new_title',
      status text NOT NULL, detail text,
      created_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO settings VALUES
      ('auto_post','{"templates":{"telegram":"","facebook":"my own\\ntemplate"}}'),
      ('site','{"site_name":"StreamX","faviconUrl":"https://x/f.png"}');`);
  const migration = fs.readFileSync(
    path.join(ROOT, 'db/migrations/v1.0.9-api-db.sql'), 'utf8');
  await old.exec(migration);
  await old.exec(migration);
  let rows = (await old.query(
    "SELECT value FROM settings WHERE key='auto_post'")).rows;
  ck('migration fills empty telegram template with newlines',
    rows[0].value.templates.telegram.includes('\n')
    && rows[0].value.templates.telegram.includes('{title}'));
  ck('migration keeps owner facebook template',
    rows[0].value.templates.facebook === 'my own\ntemplate');
  rows = (await old.query(
    "SELECT value FROM settings WHERE key='site'")).rows;
  ck('migration keeps brand, adds GA key',
    rows[0].value.faviconUrl === 'https://x/f.png'
    && 'googleAnalyticsId' in rows[0].value);
  await old.query(
    "INSERT INTO auto_post_log (channel,kind,status) VALUES ('telegram_admin','alert','sent')");
  ck('migration allows telegram_admin log channel', true);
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
    let d = null; try { d = await r.json(); } catch { /* 304 */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201);
  // ---- API keys: canonical names + real checks
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_public', botToken: 'good-token',
      channel: '@mystreamx' }, cookie);
  ck('telegram_public save ready + check note',
    r.data?.item?.provider === 'telegram_public'
    && r.data.item.status === 'ready'
    && /verified/.test(r.data.check?.note || ''),
    JSON.stringify(r.data));
  ck('fields{} non-secret only, token masked',
    r.data.item.fields.channel === '@mystreamx'
    && !JSON.stringify(r.data).includes('good-token'));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_admin', botToken: 'admin-token',
      chatId: '424242' }, cookie);
  ck('telegram_admin save ready (separate bot)',
    r.data?.item?.provider === 'telegram_admin'
    && r.data.item.status === 'ready', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'telegram_public', botToken: 'good-token',
      channel: 'missing-channel' }, cookie);
  ck('telegram unreachable channel = failed with reason',
    r.data?.item?.status === 'failed'
    && /cannot access/.test(r.data.check?.note || ''));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'sentry', dsn: 'not-a-dsn' }, cookie);
  ck('sentry bad DSN = failed', r.data?.item?.status === 'failed'
    && /not valid/.test(r.data.check?.note || ''));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'sentry',
      dsn: `https://${'a'.repeat(32)}@o123.ingest.sentry.io/456` },
    cookie);
  ck('sentry good DSN = ready', r.data?.item?.status === 'ready',
    JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'bad-bucket' }, cookie);
  ck('r2 rejected bucket = failed 403 reason',
    r.data?.item?.status === 'failed'
    && /403/.test(r.data.check?.note || ''));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'r2', accountId: 'acc', accessKey: 'ak', secret: 'sk',
      bucket: 'streamx', backupBucket: 'streamx-backup' }, cookie);
  ck('r2 good bucket = ready (HEAD check)',
    r.data?.item?.status === 'ready', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'google_analytics', measurementId: 'G-ABC123XYZ9' },
    cookie);
  ck('GA save ready canonical', r.data?.item?.provider
    === 'google_analytics' && r.data.item.status === 'ready');
  r = await call('GET', '/v1/public/site-config');
  ck('site-config GA from api-keys sync',
    r.data?.ga_measurement_id === 'G-ABC123XYZ9', JSON.stringify(r.data));
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'facebook', pageId: '123', accessToken: 'fb-token' },
    cookie);
  ck('facebook ready', r.data?.item?.status === 'ready');
  r = await call('POST', '/v1/admin/api-keys',
    { provider: 'discord',
      webhookUrl: 'https://discord.com/api/webhooks/999/abc' }, cookie);
  ck('discord ready', r.data?.item?.status === 'ready');
  r = await call('GET', '/v1/admin/api-keys', null, cookie);
  const providers = (r.data.catalog || []).map((p) => p.provider);
  ck('catalog canonical providers',
    ['cloudflare_stream', 'telegram_public', 'telegram_admin',
      'google_analytics'].every((p) => providers.includes(p)),
    providers.join(','));
  ck('api-keys bunny webhook info',
    /\/v1\/webhooks\/bunny$/.test(r.data.bunny_webhook?.webhook_url || ''));
  r = await call('GET', '/v1/admin/bunny/webhook-info', null, cookie);
  ck('bunny webhook-info endpoint',
    r.data?.path === '/v1/webhooks/bunny'
    && r.data.method === 'POST');
  r = await call('POST', '/v1/webhooks/bunny',
    { VideoGuid: 'unknown-guid', VideoLibraryId: 12345 });
  ck('bunny webhook receiver ignores unknown video',
    r.status === 200 && r.data.ignored === true);

  // ---- auto-post page + tests
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('auto-post telegram_public/admin separate',
    r.data.telegram_public.connected === true
    && r.data.telegram_public.handle === '@mystreamx'
    && r.data.telegram_admin.connected === true
    && r.data.telegram_admin.chatId === '••••4242' // v1.0.13: IDs masked, never plain
    && r.data.telegram_admin.target_set === true,
    JSON.stringify({ p: r.data.telegram_public,
      a: r.data.telegram_admin }));
  ck('templates default with newlines',
    r.data.templates.telegram.includes('\n')
    && r.data.templates.facebook.includes('\n')
    && r.data.templates.discord.includes('\n'));
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'template', channel: 'telegram',
      template: 'Line1 {title}\n\nLine2 {url}' }, cookie);
  r = await call('GET', '/v1/admin/auto-post', null, cookie);
  ck('template newline preserved',
    r.data.templates.telegram === 'Line1 {title}\n\nLine2 {url}');
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'test-post', channel: 'telegram' }, cookie);
  ck('test-post sent to public channel',
    r.status === 200 && sent.some((s) =>
      s.body?.chat_id === '@mystreamx'
      && s.body.text.includes('\n')), JSON.stringify(sent));
  sent.length = 0;
  r = await call('POST', '/v1/admin/auto-post',
    { action: 'test-alert', channel: 'telegram_admin' }, cookie);
  ck('test-alert sent to admin chat only',
    r.status === 200 && sent.length === 1
    && sent[0].body.chat_id === '424242', JSON.stringify(sent));
  // restore default-ish template for publish check
  await call('POST', '/v1/admin/auto-post',
    { action: 'template', channel: 'telegram',
      template: '🎬 {title}\nWatch: {url}' }, cookie);

  // ---- publish auto-post (and failure does not block)
  sent.length = 0;
  r = await call('POST', '/v1/admin/titles', {
    title: 'Alpha Movie', type: 'movie', publish: true, part: 2,
    collections: ['Alpha Collection'], genres: ['Action'],
    languages: ['Bangla'], qualities: ['1080p'], tmdbRating: 8.5,
    cast: [{ name: 'Star One', profile_path: '/star.jpg' }],
    sourceType: 'embed', link: 'https://embed.example/alpha',
    skip: { introStart: 10, introEnd: 40 },
  }, cookie);
  const alpha = r.data?.item;
  ck('publish alpha ready + part', r.status === 201
    && alpha.effective_status === 'ready' && alpha.part === 2,
    JSON.stringify(r.data));
  ck('publish auto-posted to telegram+facebook+discord',
    sent.some((s) => s.body?.chat_id === '@mystreamx'
      && s.body.text.includes('Alpha Movie')
      && s.body.text.includes('\n'))
    && sent.some((s) => s.url.includes('graph.facebook.com'))
    && sent.some((s) => s.url.includes('discord.com')),
    JSON.stringify(sent.map((s) => s.url)));
  telegramSendFails = true;
  r = await call('POST', '/v1/admin/titles', {
    title: 'Beta Movie', type: 'movie', publish: true,
    genres: ['Action'], sourceType: 'embed',
    link: 'https://embed.example/beta',
  }, cookie);
  telegramSendFails = false;
  ck('publish not blocked by telegram failure',
    r.status === 201 && r.data.item.effective_status === 'ready');
  rows = (await db.query(
    "SELECT status FROM auto_post_log WHERE channel='telegram' AND kind='new_title' ORDER BY created_at")).rows;
  ck('auto-post log sent+failed recorded',
    rows.some((x) => x.status === 'sent')
    && rows.some((x) => x.status === 'failed'), JSON.stringify(rows));

  // ---- series episodes: unaired coming soon
  r = await call('POST', '/v1/admin/titles', {
    title: 'Gamma Series', type: 'series', publish: true,
    genres: ['Action'], sourceType: 'embed',
    link: 'https://embed.example/gamma',
  }, cookie);
  const gamma = r.data.item;
  const future = new Date(Date.now() + 7 * 86400000)
    .toISOString().slice(0, 10);
  r = await call('POST', '/v1/admin/titles', {
    action: 'save-episode-sources', id: gamma.id, provider: '',
    sourceType: 'embed',
    episodes: [
      { season: 1, episode: 1, name: 'One',
        link: 'https://embed.example/g1', status: 'ready',
        airDate: '2020-01-01' },
      { season: 1, episode: 2, name: 'Two',
        link: 'https://embed.example/g2', status: 'ready',
        airDate: future },
    ] }, cookie);
  ck('save-episode-sources unaired coming-soon',
    r.data?.ready === 1 && r.data.coming_soon === 1
    && r.data.episodes[1].status === 'upcoming'
    && r.data.episodes[1].source_url === null, JSON.stringify(r.data));
  r = await call('GET', `/v1/admin/titles/${gamma.id}`, null, cookie);
  ck('title detail episode airDate + collections',
    r.data.episodes[1].airDate?.slice(0, 10) === future
    && Array.isArray(r.data.item.collections));
  const ep2 = r.data.episodes[1];
  r = await call('POST', `/v1/public/play/${gamma.id}`,
    { episode_id: ep2.id });
  ck('unaired episode play blocked coming_soon',
    r.status === 404 && r.data.code === 'coming_soon');

  // ---- library broken + counts one source
  await db.query(`UPDATE sources SET status='broken',
    broken_reason='HTTP 404', last_checked_at=now() - interval '1 hour'
    WHERE title_id=$1`, [alpha.id]);
  await call('POST', '/v1/admin/titles',
    { action: 'check-now', repeat: 'daily', auto_check: true }, cookie)
    .catch(() => null);
  // check-now may re-mark via stub 404; force broken truth again
  await db.query(`UPDATE sources SET status='broken',
    broken_reason='HTTP 404', last_checked_at=now() - interval '1 hour'
    WHERE title_id=$1`, [alpha.id]);
  await db.query(`UPDATE settings SET value =
    value || jsonb_build_object('last_check',
      to_jsonb((now() - interval '1 hour')::text))
    WHERE key='broken_check'`);
  r = await call('GET', '/v1/admin/titles?per_page=100', null, cookie);
  const alphaRow = r.data.items.find((t) => t.id === alpha.id);
  ck('library brokenReason/lastChecked/nextCheck/plays/part',
    alphaRow.brokenReason === 'HTTP 404'
    && !!alphaRow.lastChecked && !!alphaRow.nextCheck
    && alphaRow.plays !== undefined && alphaRow.part === 2
    && 'tmdbId' in alphaRow && 'imdbId' in alphaRow,
    JSON.stringify(alphaRow));
  ck('brokenCheck last+next', !!r.data.brokenCheck.last
    && !!r.data.brokenCheck.next);
  ck('library no-store cache header',
    /no-store/.test(r.headers.get('cache-control') || ''));
  const libCounts = r.data.counts;
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard counts = library counts (one source)',
    r.data.counts.total === libCounts.total
    && r.data.counts.broken === libCounts.broken
    && r.data.catalog.total === libCounts.total,
    JSON.stringify({ d: r.data.counts, l: libCounts }));
  ck('dashboard no-store',
    /no-store/.test(r.headers.get('cache-control') || ''));

  // restore sources for public checks (check-now stub marked
  // embed.example links broken)
  await db.query(`UPDATE sources SET status='unchecked',
    broken_reason=NULL`);

  // ---- brand + analytics + sitemap
  r = await call('POST', '/v1/admin/site-seo', { action: 'brand',
    brand: { faviconUrl: 'https://x/favicon.png',
      logoUrl: 'https://x/logo.png',
      watermarkUrl: 'https://x/wm.png' } }, cookie);
  ck('brand save', r.data?.brand?.faviconUrl
    === 'https://x/favicon.png');
  r = await call('POST', '/v1/admin/site-seo',
    { action: 'analytics', googleAnalyticsId: 'G-NEWID12345' }, cookie);
  ck('analytics save + GA instance sync',
    r.data?.googleAnalyticsId === 'G-NEWID12345'
    && r.data.instance?.status === 'ready', JSON.stringify(r.data));
  r = await call('GET', '/v1/admin/site-seo', null, cookie);
  ck('site-seo brand+GA read back',
    r.data.brand.logoUrl === 'https://x/logo.png'
    && r.data.googleAnalyticsId === 'G-NEWID12345'
    && !('sitemap' in r.data)); // v1.0.27: no admin sitemap
  r = await call('GET', '/v1/public/site-config');
  ck('site-config brand+GA public',
    r.data.brand.watermarkUrl === 'https://x/wm.png'
    && r.data.ga_measurement_id === 'G-NEWID12345');
  r = await call('GET', '/v1/public/sitemap');
  ck('sitemap fresh 60s + urls',
    /max-age=60/.test(r.headers.get('cache-control') || '')
    && r.data.urls.length >= 3 && !!r.headers.get('etag'),
    JSON.stringify(r.data));
  const etag = r.headers.get('etag');
  const r304 = await realFetch(`${base}/v1/public/sitemap`,
    { headers: { 'if-none-match': etag } });
  ck('sitemap etag 304', r304.status === 304);

  // ---- public catalog/detail
  r = await call('GET', '/v1/public/catalog?type=movie');
  const alphaPub = r.data.titles.find((t) => t.id === alpha.id);
  ck('catalog rating present, no match_pct (no profiles)',
    alphaPub.rating === 8.5 && !('match_pct' in alphaPub),
    JSON.stringify(alphaPub));
  r = await call('GET', `/v1/public/title/${alpha.sx_id}`);
  ck('detail cast photo_url/profile_path',
    r.data.cast[0].photo_url
      === 'https://image.tmdb.org/t/p/w185/star.jpg'
    && r.data.cast[0].profile_path === r.data.cast[0].photo_url,
    JSON.stringify(r.data.cast));
  // ---- play diagnostics
  r = await call('POST', `/v1/public/play/${alpha.id}`, {});
  ck('play source format/cors/intro_end_sec',
    r.data.source.format === 'embed'
    && /iframe/.test(r.data.source.cors_hint)
    && r.data.intro_end_sec === 40
    && r.data.source.intro_end_sec === 40, JSON.stringify(r.data.source));

  // ---- rows animation + system honesty
  await db.query(`INSERT INTO rows (slug,name,page,row_group,sort_order)
    VALUES ('anim-action','Animation Action','animation','genre',1)
    ON CONFLICT (slug) DO NOTHING`);
  r = await call('GET', '/v1/admin/rows', null, cookie);
  ck('rows all pages incl animation + titles type',
    r.data.items.some((x) => x.page === 'animation')
    && r.data.titles.every((t) => 'type' in t));
  r = await call('GET', '/v1/admin/system', null, cookie);
  ck('system r2_connected true + destination + sentry reason fields',
    r.data.r2_connected === true
    && r.data.backupDestination === 'r2'
    && r.data.sentry_connected === true
    && r.data.services.every((s) => 'status' in s),
    JSON.stringify({ r2: r.data.r2_connected,
      dest: r.data.backupDestination }));

  srv.close(); await db.close();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
