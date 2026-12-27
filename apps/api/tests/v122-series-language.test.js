// v1.0.22 series-source + language regressions (owner finding):
// watch source added to a series still showed Coming Soon /
// "no playable source" on Play, episode click loaded late;
// language multiple-select incl. Malayalam, genre/language/
// country auto-fill. Covers: save-episode-sources on an
// Upcoming series goes live, sources land per-episode in the
// sources table, bare Play plays the FIRST playable episode,
// stale episode status never blocks playback, edit re-submit
// never wipes episode sources, multiple languages save.
// Run: node apps/api/tests/v122-series-language.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://fake/fake';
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

  // ---- metadata + admin constants (pure) ----
  const meta = require(path.join(ROOT,
    'apps/api/src/services/catalog/metadata.js'));
  ck('languages: ml + names, multiple, deduped',
    JSON.stringify(meta.normalizeLanguages(
      ['ml', 'Malayalam', 'Hindi', 'Bengali', 'it']))
      === JSON.stringify(['Malayalam', 'Hindi', 'Bangla', 'Italian']));
  ck('genres: compound splits, locked genres preserved',
    JSON.stringify(meta.normalizeGenres(
      [{ name: 'Action & Adventure' }, { name: 'Sci-Fi & Fantasy' },
       'Mystery', 'History', 'Animation']))
      === JSON.stringify(['Action', 'Adventure', 'Science Fiction',
        'Fantasy', 'Mystery', 'History', 'Animation']));
  ck('country: CZ/Czechia -> Czech Republic, mixed case kept',
    meta.normalizeCountry('CZ') === 'Czech Republic'
    && meta.normalizeCountry('Czechia') === 'Czech Republic'
    && meta.normalizeCountry('Bosnia and Herzegovina')
      === 'Bosnia and Herzegovina');

  // Admin constants are ESM; load them through a tiny transform
  // so the real picker data/maps are tested, not a copy.
  const constSrc = fs.readFileSync(path.join(ROOT,
    'apps/admin/features/content/add-content/constants.js'), 'utf8')
    .replace(/^export (const|function)/gm, '$1')
    + '\nmodule.exports = { LANGS, mapLangs, mapGenres,'
    + ' normalizeCountry };';
  const constMod = { exports: {} };
  new Function('module', 'exports', constSrc)(
    constMod, constMod.exports);
  const C = constMod.exports;
  ck('admin LANGS: Malayalam + full list, multiple-select data',
    C.LANGS.includes('Malayalam') && C.LANGS.includes('Italian')
    && C.LANGS.length >= 60, `${C.LANGS.length}`);
  ck('admin mapLangs: codes/objects/string all map',
    JSON.stringify(C.mapLangs(['ml', { iso_639_1: 'hi' }]))
      === JSON.stringify(['Malayalam', 'Hindi'])
    && JSON.stringify(C.mapLangs('Malayalam, Hindi'))
      === JSON.stringify(['Malayalam', 'Hindi']));
  ck('admin mapGenres: compound splits both ways',
    JSON.stringify(C.mapGenres(['Action & Adventure',
      'Sci-Fi & Fantasy', 'Mystery']))
      === JSON.stringify(['Action', 'Adventure',
        'Science Fiction', 'Fantasy', 'Mystery']));
  ck('admin normalizeCountry: array/object/Intl shapes',
    C.normalizeCountry([{ iso_3166_1: 'IT', name: 'Italy' }]).country
      === 'Italy'
    && C.normalizeCountry('Czechia').country === 'Czech Republic'
    && C.normalizeCountry(['ml']).country === 'Other');
  const detailsSrc = fs.readFileSync(path.join(ROOT,
    'apps/admin/features/content/add-content/DetailsCard.jsx'),
    'utf8');
  const msSrc = fs.readFileSync(path.join(ROOT,
    'apps/admin/features/content/add-content/MultiSelect.jsx'),
    'utf8');
  ck('language + dub pickers are searchable multiple-select',
    detailsSrc.includes('value={dubs}')
    && detailsSrc.includes('value={langs}')
    && msSrc.includes('sxac-ms-search'));
  const titleViewSrc = fs.readFileSync(path.join(ROOT,
    'apps/web/features/title/TitleView.jsx'), 'utf8');
  ck('web Play picks first playable episode + busy guard',
    titleViewSrc.includes('firstPlayableEpisode(t)')
    && titleViewSrc.includes('playBusyRef')
    && titleViewSrc.includes('warmPlayerChunk'));

  // ---- API integration on PGlite ----
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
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
  const call = async (method, url, body, cookie = null) => {
    const r = await fetch(base + url, { method,
      headers: { 'content-type': 'application/json',
        origin: 'https://streamx-admin-testing.vercel.app',
        'x-forwarded-proto': 'https',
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

  try {
    let r = await call('POST', '/v1/auth/setup',
      { username: 'owner', password: 'owner-password-1' });
    const admin = cookieOf(r, 'sx_admin');
    ck('admin setup', r.status === 201 && !!admin, `${r.status}`);

    // Series sitting public as Upcoming/Coming Soon, no source.
    const series = (await db.query(
      `INSERT INTO titles (type,title,slug,status,release_date,
         languages,genres,country)
       VALUES ('series','Source Series','source-series','upcoming',
         '2020-01-01','["Malayalam","Hindi"]'::jsonb,
         '["Drama"]'::jsonb,'India') RETURNING id,sx_id`)).rows[0];
    const eps = {};
    for (const [s, e, air] of [[1, 1, '2020-01-01'],
        [1, 2, '2020-01-08'], [2, 1, '2099-01-01']]) {
      eps[`${s}:${e}`] = (await db.query(
        `INSERT INTO episodes (title_id,season,episode,name,air_date,status)
         VALUES ($1,$2,$3,$4,$5,'upcoming') RETURNING id`,
        [series.id, s, e, `Ep ${s}-${e}`, air])).rows[0].id;
    }

    // Season-modal save: links for aired eps, future ep too.
    r = await call('POST', '/v1/admin/titles', {
      action: 'save-episode-sources', id: series.id,
      sourceType: 'embed',
      episodes: [
        { season: 1, episode: 1, link: 'https://example.com/s1e1',
          status: 'ready', airDate: '2020-01-01' },
        { season: 1, episode: 2, link: 'https://example.com/s1e2',
          status: 'ready', airDate: '2020-01-08' },
        { season: 2, episode: 1, link: 'https://example.com/s2e1',
          status: 'ready', airDate: '2099-01-01' }],
    }, admin);
    ck('save-episode-sources: ready 2, coming soon 1, playable',
      r.status === 200 && r.json.ready === 2
      && r.json.coming_soon === 1 && r.json.playable === true
      && r.json.effective_status === 'ready',
      JSON.stringify(r.json).slice(0, 300));
    let rows = (await db.query(
      'SELECT status FROM titles WHERE id=$1', [series.id])).rows;
    ck('upcoming series goes live when source lands',
      rows[0].status === 'published', rows[0].status);
    rows = (await db.query(
      `SELECT episode_id,url,status FROM sources
       WHERE title_id=$1 ORDER BY url`, [series.id])).rows;
    ck('sources table: per-episode rows, future ep none',
      rows.length === 2
      && rows[0].episode_id === eps['1:1']
      && rows[1].episode_id === eps['1:2'],
      JSON.stringify(rows));
    rows = (await db.query(
      `SELECT season,episode,status FROM episodes
       WHERE title_id=$1 ORDER BY season,episode`, [series.id])).rows;
    ck('episode statuses ready/ready/upcoming',
      rows.map((x) => x.status).join(',')
        === 'ready,ready,upcoming', JSON.stringify(rows));

    // Public detail + Play.
    r = await call('GET', `/v1/public/title/${series.sx_id}`);
    ck('detail: playable, ready eps not Coming Soon',
      r.json.playable === true && r.json.has_source === true
      && r.json.episodes_ready === 2
      && r.json.episodes.filter((e) => e.ready)
        .every((e) => e.coming_soon === false
          && e.status === 'ready'),
      r.text.slice(0, 300));
    r = await call('POST', `/v1/public/play/${series.sx_id}`, {});
    ck('bare Play plays first playable episode S1E1',
      r.status === 200 && r.json.episode_id === eps['1:1']
      && r.json.source.url === 'https://example.com/s1e1'
      && r.json.sources.every((x) =>
        !x.episode_id || x.episode_id === eps['1:1']),
      r.text.slice(0, 300));
    r = await call('POST', `/v1/public/play/${series.sx_id}`,
      { episode_id: eps['1:2'] });
    ck('episode Play returns that episode source',
      r.status === 200
      && r.json.source.url === 'https://example.com/s1e2',
      r.text.slice(0, 200));
    r = await call('POST', `/v1/public/play/${series.sx_id}`,
      { episode_id: eps['2:1'] });
    ck('unaired episode still Coming Soon',
      r.status === 404 && r.json.code === 'coming_soon',
      `${r.status} ${r.text.slice(0, 150)}`);

    // Stale status='upcoming' must not block an aired episode
    // that has a source.
    await db.query(
      "UPDATE episodes SET status='upcoming' WHERE id=$1",
      [eps['1:2']]);
    r = await call('POST', `/v1/public/play/${series.sx_id}`,
      { episode_id: eps['1:2'] });
    ck('stale upcoming status does not block playback',
      r.status === 200
      && r.json.source.url === 'https://example.com/s1e2',
      `${r.status} ${r.text.slice(0, 150)}`);

    // Edit load carries episode links; a sourceless-looking
    // re-submit (old form shape) must not wipe sources.
    r = await call('GET', `/v1/admin/titles/${series.id}`, null, admin);
    ck('edit load: episode links filled from sources table',
      r.json.episodes.find((e) => e.episode === 1
        && e.season === 1)?.link === 'https://example.com/s1e1',
      JSON.stringify(r.json.episodes).slice(0, 300));
    r = await call('POST', '/v1/admin/titles', {
      id: series.id, type: 'Series', title: 'Source Series',
      publish: true, sourceType: 'none',
      releaseDate: '2020-01-01',
      languages: ['Malayalam', 'Hindi'],
      dubLanguages: ['Bangla', 'English'],
      genres: [{ name: 'Action & Adventure' }, 'Mystery', 'History'],
      country: 'CZ',
      episodes: [
        { season: 1, episode: 1, status: 'coming-soon', link: '' },
        { season: 1, episode: 2, status: 'coming-soon', link: '' }],
    }, admin);
    rows = (await db.query(
      'SELECT count(*)::int AS n FROM sources WHERE title_id=$1',
      [series.id])).rows;
    const titleRow = (await db.query(
      `SELECT status,languages,dub_languages,genres,country
       FROM titles WHERE id=$1`, [series.id])).rows[0];
    ck('edit re-submit never wipes episode sources',
      rows[0].n === 2 && titleRow.status === 'published',
      JSON.stringify({ rows, titleRow }));
    ck('multiple languages + dub saved together',
      JSON.stringify(titleRow.languages)
        === JSON.stringify(['Malayalam', 'Hindi'])
      && JSON.stringify(titleRow.dub_languages)
        === JSON.stringify(['Bangla', 'English']),
      JSON.stringify(titleRow));
    ck('genre auto-fill split+preserved, country CZ mapped',
      JSON.stringify(titleRow.genres) === JSON.stringify(
        ['Action', 'Adventure', 'Mystery', 'History'])
      && titleRow.country === 'Czech Republic',
      JSON.stringify(titleRow));
    r = await call('POST', `/v1/public/play/${series.sx_id}`, {});
    ck('still playable after edit re-submit',
      r.status === 200
      && r.json.source.url === 'https://example.com/s1e1',
      `${r.status} ${r.text.slice(0, 150)}`);

    // First playable skips a sourceless E1.
    const s2 = (await db.query(
      `INSERT INTO titles (type,title,slug,status,published_at,
         release_date)
       VALUES ('series','Skip Series','skip-series','published',
         now(),'2020-01-01') RETURNING id,sx_id`)).rows[0];
    const s2eps = [];
    for (const e of [1, 2, 3]) {
      s2eps.push((await db.query(
        `INSERT INTO episodes (title_id,season,episode,air_date,status)
         VALUES ($1,1,$2,'2020-01-01','no_source') RETURNING id`,
        [s2.id, e])).rows[0].id);
    }
    for (const [i, url] of [[1, 'https://example.com/skip-e2'],
        [2, 'https://example.com/skip-e3']]) {
      await db.query(
        `INSERT INTO sources (title_id,episode_id,kind,url,status)
         VALUES ($1,$2,'embed',$3,'ready')`, [s2.id, s2eps[i], url]);
    }
    r = await call('POST', `/v1/public/play/${s2.sx_id}`, {});
    ck('bare Play skips sourceless E1, plays E2',
      r.status === 200 && r.json.episode_id === s2eps[1]
      && r.json.source.url === 'https://example.com/skip-e2',
      r.text.slice(0, 250));

    // save-source with season/episode lands per-episode and
    // brings an Upcoming series live.
    const s3 = (await db.query(
      `INSERT INTO titles (type,title,slug,status,release_date)
       VALUES ('series','Fallback Series','fallback-series',
         'upcoming','2020-01-01') RETURNING id,sx_id`)).rows[0];
    r = await call('POST', '/v1/admin/titles', {
      action: 'save-source', id: s3.id, sourceType: 'embed',
      link: 'https://example.com/fallback-s1e1',
      season: 1, episode: 1 }, admin);
    rows = (await db.query(
      `SELECT s.episode_id,e.season,e.episode,e.status AS ep_status,
              t.status AS title_status
       FROM sources s
       JOIN episodes e ON e.id=s.episode_id
       JOIN titles t ON t.id=s.title_id
       WHERE s.title_id=$1`, [s3.id])).rows;
    ck('save-source season/episode: per-episode row + live',
      r.status === 200 && rows.length === 1
      && rows[0].season === 1 && rows[0].episode === 1
      && rows[0].ep_status === 'ready'
      && rows[0].title_status === 'published',
      JSON.stringify({ status: r.status, rows }));

    // PUT with a source also brings a Coming Soon title live.
    const s4 = (await db.query(
      `INSERT INTO titles (type,title,slug,status,release_date)
       VALUES ('movie','Put Movie','put-movie','upcoming',
         '2020-01-01') RETURNING id`)).rows[0];
    r = await call('PUT', `/v1/admin/titles/${s4.id}`, {
      sourceType: 'embed', link: 'https://example.com/put' }, admin);
    rows = (await db.query(
      'SELECT status FROM titles WHERE id=$1', [s4.id])).rows;
    ck('PUT source on upcoming title goes live',
      rows[0].status === 'published', JSON.stringify(rows));

    // Movie with several languages via codes/names.
    r = await call('POST', '/v1/admin/titles', {
      type: 'Movie', title: 'Multi Lang Movie', publish: true,
      releaseDate: '2020-01-01', sourceType: 'embed',
      link: 'https://example.com/multi',
      languages: ['ml', 'Hindi', 'Bengali'],
      dubLanguages: ['en', 'ml'],
      genres: ['Drama'], country: 'IN' }, admin);
    const movie = (await db.query(
      `SELECT languages,dub_languages,country FROM titles
       WHERE title='Multi Lang Movie'`)).rows[0];
    ck('movie multiple languages normalized + saved',
      JSON.stringify(movie.languages)
        === JSON.stringify(['Malayalam', 'Hindi', 'Bangla'])
      && JSON.stringify(movie.dub_languages)
        === JSON.stringify(['English', 'Malayalam'])
      && movie.country === 'India',
      JSON.stringify(movie));
  } catch (err) {
    fail++;
    console.log('FAIL exception', err.stack || err.message);
  } finally {
    server.close();
    await db.close().catch(() => {});
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
