// Row allocation regression (live audit: Home showed only
// For You / New / Trending / OTT with 67 titles; country /
// genre / dub rows read 0 in admin Rows and were absent on
// Home). Proves with fixture titles + real SQL (PGlite):
//  1. Hollywood/Bollywood/Korean/Turkish/Bangla/Pakistani,
//     genre and dub rows fill from metadata, no placements.
//  2. Legacy multi-row placements (every title placed in
//     Trending + OTT, or only in its country row) must not
//     starve the other rows — placements bias distribution,
//     they never claim the whole catalog.
//  3. Legacy metadata shapes (country code, scalar jsonb
//     language/dub, object genres, comma-joined genre,
//     jsonb null languages) still count as eligible instead
//     of erroring the whole row query into a silent 0.
//  4. Any catalog size: one card, one row (v1.0.42), same
//     card in multiple rows, primary category first (v1.0.19
//     owner rule, mirrors web); animation titles never in
//     Home rows, Animation rows fill with animation only.
// Run: node apps/api/tests/rows-allocation.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';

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
  // Fresh schema already seeds every row (v1.0.15 animation
  // rows included); v1.0.26 migration is a no-op on it.
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/migrations/v1.0.26-api-db.sql'), 'utf8'));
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
  const computed = require(path.join(ROOT,
    'apps/api/src/services/catalog/computedRows.js'));
  const dbq = async (sql, params) =>
    (await db.query(sql, params)).rows;

  let seq = 0;
  const addTitle = async ({ type = 'movie', country, languages,
    genres, dub = [], ott = [], raw = null }) => {
    seq += 1;
    const slug = `fixture-${seq}`;
    const j = (v) => (raw && raw[v] !== undefined
      ? raw[v] : JSON.stringify(
        { languages, genres, dub, ott }[v] ?? []));
    const { rows } = await db.query(
      `INSERT INTO titles (type,title,slug,country,languages,
         genres,dub_languages,ott_platforms,status,published_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,
         $8::jsonb,'published',now()) RETURNING id`,
      [type, `Fixture ${seq}`, slug, country,
        j('languages'), j('genres'), j('dub'), j('ott')]);
    await db.query(
      `INSERT INTO sources (title_id,kind,url,status)
       VALUES ($1,'embed','https://example.com/v','ready')`,
      [rows[0].id]);
    return rows[0].id;
  };
  const group = async (n, spec) => {
    const ids = [];
    for (let i = 0; i < n; i++) ids.push(await addTitle(spec));
    return ids;
  };
  const hollywood = await group(8, { country: 'United States',
    languages: ['English'], genres: ['Action'], ott: ['Netflix'] });
  await group(8, { country: 'India', languages: ['Hindi'],
    genres: ['Drama'], ott: ['Prime Video'] });
  await group(6, { country: 'South Korea',
    languages: ['Korean'], genres: ['Romance'] });
  await group(4, { country: 'South Korea',
    languages: ['Korean'], genres: ['Drama'], dub: ['Bangla'] });
  await group(6, { country: 'Bangladesh',
    languages: ['Bangla'], genres: ['Comedy'] });
  await group(4, { type: 'series', country: 'Bangladesh',
    languages: ['Bangla'], genres: ['Drama'] });
  await group(4, { type: 'series', country: 'Turkey',
    languages: ['Turkish'], genres: ['Drama'] });
  await group(4, { type: 'series', country: 'Pakistan',
    languages: ['Urdu'], genres: ['Drama'] });
  await group(4, { country: 'United States',
    languages: ['English'], genres: ['Action'], dub: ['Hindi'] });
  // Legacy metadata shapes (pre-normalization saves).
  await addTitle({ country: 'US', raw: {
    languages: '"English"', genres: '[{"name":"Action"}]',
    dub: '[]', ott: '["Netflix"]' } });
  await addTitle({ country: 'KR', raw: {
    languages: '["ko"]', genres: '["Romance, Drama"]',
    dub: '"Bangla"', ott: '[]' } });
  await addTitle({ country: 'India', raw: {
    languages: 'null', genres: '[{"name":"Comedy"}]',
    dub: '[]', ott: '[]' } });
  const animMovies = await group(6, { type: 'animation_movie',
    country: 'Japan', languages: ['Japanese'],
    genres: ['Family'] });
  await group(2, { type: 'animation_movie', country: 'Japan',
    languages: ['Japanese'], genres: ['Family'], dub: ['Bangla'] });
  await group(3, { type: 'animation_series', country: 'Japan',
    languages: ['Japanese'], genres: ['Action'] });
  // BD views so Trending / Top 10 have a real basis.
  for (const [i, id] of hollywood.entries())
    for (let v = 0; v < 12 - i; v++)
      await db.query(
        `INSERT INTO views (title_id,country_code)
         VALUES ($1,'BD')`, [id]);

  const defsFor = (page) => dbq(
    `SELECT id,slug,name,page,row_group,sort_order,min_titles,
            enabled FROM rows
     WHERE page=$1 AND enabled=true
     ORDER BY sort_order`, [page]);
  const homeRows = async () => {
    const built = await computed.buildPageRows(
      await defsFor('home'), { limit: 50 });
    return new Map(built.map((r) => [r.slug, r]));
  };
  /* Genre rows are NOT must-fill under owner v1.0.43 priority:
     a title shows in its first-priority row only (Trending >
     Bangla/Bollywood/industry/dub > genre), so a genre row
     whose titles all sit in priority rows honestly hides
     until more titles arrive. Explore All still lists them. */
  const MUST_FILL = ['trending-now',
    'ott-platform', 'hollywood', 'bollywood', 'korean',
    'turkish', 'bangla-cinema', 'bangla-natok',
    'pakistani-drama', 'korean-bangla-dub', 'hindi-dub'];
  const checkHome = (label, rows) => {
    console.log(`  [${label}] ` + MUST_FILL.map(
      (s) => `${s}=${rows.get(s)?.count ?? 0}`).join(' '));
    for (const slug of MUST_FILL)
      ck(`${label}: ${slug} fills`, (rows.get(slug)?.count || 0) > 0,
        `count=${rows.get(slug)?.count} `
        + `assigned=${rows.get(slug)?.assigned_count}`);
    const seen = new Map();
    let dup = null;
    for (const r of rows.values()) {
      // Exempt showcase rows: New + Top 10 rank row neither
      // claim nor lose titles (client contract in
      // catalog-data.js / HomeView buildTop10).
      if (r.slug === 'top-10-bangladesh') continue;
      for (const t of r.titles) {
        if (seen.has(t.id)) dup = `${t.title} in `
          + `${seen.get(t.id)} + ${r.slug}`;
        seen.set(t.id, r.slug);
      }
    }
    // One card, one row at any catalog size (owner v1.0.42):
    // no title repeats across home rows (Top 10 exempt above).
    const anyRow = [...rows.values()][0];
    ck(`${label}: one card one row, no repeat`,
      !dup && anyRow.small_catalog === false,
      `dup=${dup} catalog=${anyRow.catalog_size}`);
    const animInHome = [...rows.values()].some((r) =>
      r.titles.some((t) => String(t.type).startsWith('animation')));
    ck(`${label}: animation isolation on Home`, !animInHome);
  };

  // 1. No placements at all: metadata alone fills the rows.
  let rows = await homeRows();
  checkHome('no placements', rows);
  ck('legacy shapes eligible: hollywood assigned >= 13',
    rows.get('hollywood').assigned_count >= 13,
    `assigned=${rows.get('hollywood').assigned_count}`);
  ck('legacy shapes eligible: korean-bangla-dub assigned >= 5',
    rows.get('korean-bangla-dub').assigned_count >= 5,
    `assigned=${rows.get('korean-bangla-dub').assigned_count}`);
  ck('legacy shapes eligible: bollywood assigned >= 9',
    rows.get('bollywood').assigned_count >= 9,
    `assigned=${rows.get('bollywood').assigned_count}`);
  ck('legacy shapes eligible: action assigned >= 13',
    rows.get('action').assigned_count >= 13,
    `assigned=${rows.get('action').assigned_count}`);

  // 2. Legacy placements: every home title placed in
  // Trending + OTT (the live starvation shape).
  const homeIds = (await dbq(
    `SELECT id FROM titles WHERE type IN ('movie','series')`))
    .map((r) => r.id);
  for (const slug of ['trending-now', 'ott-platform'])
    for (const id of homeIds)
      await db.query(
        `INSERT INTO title_rows (title_id,row_id)
         SELECT $1,id FROM rows WHERE slug=$2
         ON CONFLICT DO NOTHING`, [id, slug]);
  rows = await homeRows();
  checkHome('trending+ott placements', rows);

  // 3. Single-placement shape: titles placed only in their
  // country row must not empty genre/OTT/Trending.
  await db.query('DELETE FROM title_rows');
  for (const id of hollywood)
    await db.query(
      `INSERT INTO title_rows (title_id,row_id)
       SELECT $1,id FROM rows WHERE slug='hollywood'
       ON CONFLICT DO NOTHING`, [id]);
  rows = await homeRows();
  checkHome('country-only placements', rows);

  // 4. Animation page: animation only, rows fill.
  const animBuilt = await computed.buildPageRows(
    await defsFor('animation'), { limit: 50 });
  const anim = new Map(animBuilt.map((r) => [r.slug, r]));
  for (const slug of ['animation-movies',
    'animation-series', 'bangla-dub-animation'])
    ck(`animation: ${slug} fills`, (anim.get(slug)?.count || 0) > 0,
      `count=${anim.get(slug)?.count}`);
  ck('animation: no home titles leak in',
    animBuilt.every((r) => r.titles.every(
      (t) => String(t.type).startsWith('animation'))));
  ck('animation: movie ids present',
    anim.get('animation-movies').titles
      .some((t) => animMovies.includes(t.id)));

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
