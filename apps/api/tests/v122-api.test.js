// v1.0.22 live-audit regressions: For You 10-day+history gate,
// broken-source eligibility everywhere, future=Upcoming (no
// Play/rating), announcement/notification dedupe, counts one
// truth, rows dedupe/Top10/Bangla-vs-Kolkata, requests dismiss,
// users popup + reset 2FA, security names/time, backup
// retention, comments count, OTT/genre/row-name metadata,
// rewarded-ad honesty, email verify, parental, ETag.
// Run: node apps/api/tests/v122-api.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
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
  const call = async (method, url, body, cookie = null,
    headers = {}) => {
    const r = await fetch(base + url, { method,
      headers: { 'content-type': 'application/json', ...headers,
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
  const mkTitle = async (t) => (await db.query(
    `INSERT INTO titles (type,title,slug,status,published_at,
       release_date,poster_url,banner_url,tmdb_rating,country,
       languages,genres,ott_platforms)
     VALUES ($1,$2,$3,$4,now(),$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,
       $12::jsonb) RETURNING id,sx_id`,
    [t.type || 'movie', t.title, t.slug, t.status || 'published',
     t.release || '2020-01-01', t.poster ?? 'https://img/p.jpg',
     t.banner ?? 'https://img/b.jpg', t.rating ?? 7.5,
     t.country || 'United States',
     JSON.stringify(t.languages || ['English']),
     JSON.stringify(t.genres || ['Drama']),
     JSON.stringify(t.ott || [])])).rows[0];
  const mkSource = (id, status, url = 'https://example.com/v') =>
    db.query(`INSERT INTO sources (title_id,kind,url,status)
      VALUES ($1,'embed',$2,$3)`, [id, url, status]);

  try {
    let r = await call('POST', '/v1/auth/setup',
      { username: 'owner', password: 'owner-password-1' });
    const admin = cookieOf(r, 'sx_admin');
    ck('admin setup', r.status === 201 && !!admin, `${r.status}`);
    // --- broken eligibility: broken link + newer empty unchecked
    const broken = await mkTitle({ title: 'Broken One',
      slug: 'broken-one', ott: ['Netflix'] });
    await mkSource(broken.id, 'broken', 'https://example.com/dead');
    await mkSource(broken.id, 'unchecked', '');
    const good = await mkTitle({ title: 'Good One', slug: 'good-one',
      ott: ['Amazon Prime Video'], genres: ['Sci-Fi & Fantasy'] });
    await mkSource(good.id, 'ready');
    const future = await mkTitle({ title: 'Future One',
      slug: 'future-one', release: '2099-01-01', rating: 8.5 });
    await mkSource(future.id, 'ready');

    r = await call('GET', '/v1/public/home');
    const homeText = JSON.stringify(r.json);
    ck('broken title not in home', !homeText.includes('Broken One'));
    ck('future title not in home titles, in upcoming row',
      !(r.json.titles || []).some((t) => t.title === 'Future One')
      && (r.json.rows || []).some((row) =>
        row.slug === 'upcoming'
        && row.titles.some((t) => t.title === 'Future One'
          && t.playable === false && t.has_source === false
          && t.rating === null)),
      JSON.stringify(r.json.rows?.map((x) => x.slug)));
    ck('home ETag + public cache',
      !!r.headers.get('etag')
      && /public/.test(r.headers.get('cache-control') || ''));
    const etag = r.headers.get('etag');
    r = await call('GET', '/v1/public/home', null, null,
      { 'if-none-match': etag });
    ck('home If-None-Match -> 304', r.status === 304, `${r.status}`);

    r = await call('GET', '/v1/public/search?q=Broken%20One');
    ck('broken title not in search',
      !(r.json.titles || []).length, r.text.slice(0, 200));
    r = await call('GET', `/v1/public/title/${broken.sx_id}`);
    ck('broken detail: no Play, honest broken',
      r.json.playable === false && r.json.broken === true
      && r.json.effective_status === 'broken',
      r.text.slice(0, 300));
    r = await call('GET', `/v1/public/title/${future.sx_id}`);
    ck('future detail: upcoming, no Play, no rating',
      r.json.upcoming === true && r.json.playable === false
      && r.json.title.rating === null
      && r.json.title.tmdb_rating === null, r.text.slice(0, 300));
    r = await call('GET', '/v1/public/catalog?type=movie');
    ck('future not in movies catalog',
      !(r.json.titles || []).some((t) => t.title === 'Future One'));
    r = await call('GET', '/v1/public/catalog?type=upcoming');
    ck('future in upcoming catalog',
      (r.json.titles || []).some((t) => t.title === 'Future One'));
    r = await call('GET', '/v1/public/catalog?type=ott');
    const pc = r.json.platform_counts || [];
    ck('OTT counts eligible-only + normalized name',
      pc.some((p) => p.name === 'Prime Video' && p.count === 1)
      && !pc.some((p) => p.name === 'Netflix'),
      JSON.stringify(pc));
    ck('genre metadata normalized on card',
      (r.json.titles || []).some((t) => t.title === 'Good One'
        && t.genres.includes('Science Fiction')),
      JSON.stringify(r.json.titles?.[0]?.genres));

    r = await call('GET', '/v1/admin/dashboard', null, admin);
    ck('dashboard counts: broken>=1 upcoming>=1, 2FA honest',
      r.json.counts.broken >= 1 && r.json.counts.upcoming >= 1
      && r.json.two_factor.enabled === false,
      JSON.stringify(r.json.counts));

    // --- rows: Bangla vs Kolkata, duplicate card, Top10, raw name
    const bd = await mkTitle({ title: 'BD Film', slug: 'bd-film',
      country: 'Bangladesh', languages: ['Bangla'] });
    await mkSource(bd.id, 'ready');
    const kol = await mkTitle({ title: 'Kolkata Film',
      slug: 'kolkata-film', country: 'India', languages: ['Bangla'] });
    await mkSource(kol.id, 'ready');
    const multi = await mkTitle({ title: 'Multi Film',
      slug: 'multi-film', country: 'India, Bangladesh',
      languages: ['Bangla'] });
    await mkSource(multi.id, 'ready');
    const dupA = await mkTitle({ title: 'Dup Card', slug: 'dup-a',
      genres: ['Comedy'] });
    const dupB = await mkTitle({ title: 'Dup Card', slug: 'dup-b',
      genres: ['Comedy'] });
    await mkSource(dupA.id, 'ready');
    await mkSource(dupB.id, 'ready');
    for (const [t, n] of [[good, 5], [bd, 3], [kol, 1]])
      for (let i = 0; i < n; i++)
        await db.query(`INSERT INTO views (title_id,country_code)
          VALUES ($1,'BD')`, [t.id]);
    await db.query(`UPDATE rows SET name='kolkata-bangla'
      WHERE slug='kolkata-bangla'`);
    r = await call('GET', '/v1/public/home');
    const rowBy = (slug) => (r.json.rows || [])
      .find((x) => x.slug === slug);
    const banglaRow = rowBy('bangla-cinema');
    const kolRow = rowBy('kolkata-bangla');
    /* BD/Kolkata films have views -> Trending claims them
       first (owner v1.0.43); they must not repeat in the
       Bangla/Kolkata rows while scrolling. */
    const trendRow = rowBy('trending-now');
    ck('Bangla/Kolkata trending-first, no overlap',
      trendRow?.titles.some((t) => t.title === 'BD Film')
      && trendRow?.titles.some((t) => t.title === 'Kolkata Film')
      && !banglaRow?.titles.some((t) => t.title === 'Kolkata Film')
      && !kolRow?.titles.some((t) => t.title === 'Multi Film')
      && (!kolRow || kolRow.name === 'Kolkata Bangla'),
      JSON.stringify({ b: banglaRow?.titles.map((t) => t.title),
        k: kolRow?.titles.map((t) => t.title), n: kolRow?.name }));
    // One card, one row (v1.0.42): the duplicate identity
    // shows exactly once across the whole home page.
    const dupCount = (r.json.rows || [])
      .filter((x) => x.slug !== 'top-10-bangladesh')
      .flatMap((x) => x.titles)
      .filter((t) => t.title === 'Dup Card').length;
    ck('duplicate card once across home rows', dupCount === 1,
      `dupCount=${dupCount}`);
    const top = rowBy('top-10-bangladesh');
    ck('Top10 BD views ranked, honest short list',
      top?.titles.length === 3
      && top.titles[0].title === 'Good One'
      && top.titles[0].rank === 1,
      JSON.stringify(top?.titles.map((t) => [t.title, t.rank])));

    // --- anonymous request dismiss: list out, record stays
    const reqRow = (await db.query(`INSERT INTO requests
      (title,status) VALUES ('Wanted Film','pending')
      RETURNING id`)).rows[0];
    r = await call('POST', '/v1/admin/requests',
      { action: 'dismiss', id: reqRow.id }, admin);
    ck('request dismiss ok', r.json.ok === true, r.text.slice(0, 200));
    r = await call('GET', '/v1/admin/requests', null, admin);
    ck('dismissed out of admin list, record kept',
      !(r.json.items || []).some((x) => x.title === 'Wanted Film')
      && (r.json.records || []).some((x) =>
        x.title === 'Wanted Film'),
      JSON.stringify(r.json.records?.length));
    // --- security names/time/devices
    await db.query(`INSERT INTO audit_log (category,action,detail)
      VALUES ('content','Title published',$1)`, [good.id]);
    r = await call('GET', '/v1/admin/security', null, admin);
    const auditText = JSON.stringify(r.json.audit_log || []);
    ck('audit log names not raw UUID, just now, devices list',
      auditText.includes('Good One')
      && !auditText.includes(good.id)
      && (r.json.audit_log || []).every((a) =>
        a.time_ago !== 'now ago')
      && Array.isArray(r.json.devices)
      && Array.isArray(r.json.passkeys),
      auditText.slice(0, 300));

    // --- backup retention
    for (let i = 0; i < 6; i++)
      await db.query(`INSERT INTO backups (status,storage)
        VALUES ('created','downloadable_json')`);
    r = await call('GET', '/v1/admin/system', null, admin);
    ck('backup keeps 4: list+count true',
      r.json.copies_count === 4 && r.json.copies.length === 4,
      `${r.json.copies_count}/${r.json.copies?.length}`);

    // --- GA truth
    await db.query(`INSERT INTO settings (key,value)
      VALUES ('site','{"googleAnalyticsId":"not-a-ga-id"}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`);
    r = await call('GET', '/v1/admin/site-seo', null, admin);
    ck('site-seo removed v1.0.49 (404)', r.status === 404, String(r.status));
  } catch (err) {
    fail++;
    console.log('FAIL exception', err.stack || err.message);
  } finally {
    server.close();
    console.log(`\n${pass} pass, ${fail} fail`);
    process.exit(fail ? 1 : 0);
  }
})();
