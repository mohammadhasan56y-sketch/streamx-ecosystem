'use strict';
// ONE count truth for Dashboard stats, Dashboard Catalog card,
// Library tab counts and Library tab filters (v1.0.25 partition).
//
// Library tabs are a partition of the catalog, not overlapping
// guesses:
//   all / movies / series / animation = published READY only
//     (READY_WHERE + type) — a draft/processing/failed/broken/
//     upcoming title never sits in All/Movies/Series/Animation.
//   draft = unpublished work: status draft/hidden, or published
//     with no source (eff 'no-source'); never processing/failed/
//     broken/upcoming/trash. Hidden lives here (it is unpublished
//     work, and would otherwise be in no tab at all).
//   processing = processing_status 'processing' OR status
//     'processing', unless failed/trash (failed wins a
//     contradictory row, so the two tabs never double-count).
//   failed = processing_status 'failed', not trash.
//   broken / upcoming exclude processing+failed (that title is
//     in its processing/failed tab, not two places).
//   missing = READY series with missing episodes, in All AND
//     Missing (the one deliberate overlap — live but
//     incomplete); broken/upcoming/draft series are never
//     double-counted here.
//   draft_processing (legacy combined tab) = draft OR
//     processing OR failed, exactly; its count is the sum.
// Dashboard catalog totals are separate keys and stay catalog
// totals: total = every non-trash title, movies/series/
// animation = non-trash by type. Library ready counts ride as
// all / library_movies / library_series / library_animation,
// published_ready = ready = all.
const { q } = require('../../repositories/db');
const { effSql, playableSql, brokenTitleSql, allSourcesBrokenSql,
  missingEpisodesSql } = require('./titleStatus');

const A = 'titles';
const EFF = effSql(A);
const PLAYABLE = playableSql(A);
// Broken = the ONE all-sources-broken truth public lists use
// (titleStatus.brokenTitleSql) — dashboard/library/public can
// never disagree on the broken count again.
const LATEST_BROKEN = allSourcesBrokenSql(A);
// Processing-or-failed in either column: the exclusion every
// other partition tab applies.
// COALESCE matters: processing_status is NULL for most titles,
// and NOT (NULL IN (...)) is NULL, not true — that would empty
// every tab that excludes processing/failed.
const PROC_OR_FAILED =
  `(COALESCE(${A}.processing_status IN ('processing','failed'),
      false)
    OR ${A}.status = 'processing')`;
const NOT_PROC_FAILED = `(NOT ${PROC_OR_FAILED})`;

const PROCESSING_WHERE = `(${A}.status <> 'trash'
  AND ${A}.processing_status IS DISTINCT FROM 'failed'
  AND (${A}.processing_status = 'processing'
    OR ${A}.status = 'processing'))`;
// Failed re-upload over a still-playable published title is
// Ready, not Failed (v1.0.42) — READY_WHERE below claims it.
const FAILED_WHERE = `(${A}.processing_status = 'failed'
  AND ${A}.status <> 'trash' AND ${EFF} <> 'ready')`;
// Broken = newest/all sources broken AND nothing playable to
// fall back on. A Ready title (older playable source) is NEVER
// broken, even if a newer source row is broken; a processing/
// failed title is in that tab instead.
const BROKEN_WHERE = `(${A}.status NOT IN ('trash','hidden')
  AND ${brokenTitleSql(A)} AND ${NOT_PROC_FAILED})`;
// Upcoming = the public Upcoming row set: status 'upcoming' OR
// published with a future release date, excluding processing/
// failed (a future title still uploading is Processing first).
// A stale 'upcoming' row whose release day already passed and
// whose every source is broken is Broken, not Upcoming — it
// must not sit in both tabs (badge/count/list disagreed).
// A future title with a broken source stays Upcoming:
// brokenTitleSql already excludes future releases.
const UPCOMING_WHERE = `(${A}.status <> 'trash'
  AND ${NOT_PROC_FAILED}
  AND NOT ${brokenTitleSql(A)}
  AND (${A}.status = 'upcoming'
    OR (${A}.status = 'published'
      AND ${A}.release_date > (now() AT TIME ZONE 'Asia/Dhaka')::date)))`;
const DRAFT_WHERE = `(${A}.status <> 'trash'
  AND ${NOT_PROC_FAILED}
  AND NOT ${BROKEN_WHERE}
  AND NOT ${UPCOMING_WHERE}
  AND (${A}.status IN ('draft','hidden')
    OR ${EFF} = 'no-source'))`;
// Legacy combined tab, kept for old links/clients: exactly the
// three partition tabs unioned (disjoint, so counts add up).
const DRAFT_PROCESSING_WHERE = `(${DRAFT_WHERE}
  OR ${PROCESSING_WHERE} OR ${FAILED_WHERE})`;
const NO_SOURCE_WHERE = `(${A}.status IN ('draft','published')
  AND NOT ${PLAYABLE} AND NOT ${LATEST_BROKEN}
  AND ${NOT_PROC_FAILED}
  AND NOT (${A}.release_date > (now() AT TIME ZONE 'Asia/Dhaka')::date))`;
// Ready = published + released + playable (eff 'ready'), and
// not mid-re-upload: processing/failed wins the tab even when
// an older source still plays.
const READY_WHERE = `(${EFF} = 'ready'
  AND COALESCE(${A}.processing_status,'') <> 'processing'
  AND ${A}.status <> 'processing')`;
// Missing = a READY (published, released, playable) series
// with aired episodes still missing a source — the one
// deliberate overlap (All + Missing). A broken/upcoming/
// draft series missing episodes lives in its own tab only;
// counting it here too made the Missing badge disagree with
// the client list (inTab missing = ready + missing flag).
const MISSING_WHERE = `(${READY_WHERE}
  AND ${missingEpisodesSql(A)})`;

const TYPE_WHERE = {
  movie: `lower(${A}.type)='movie'`,
  series: `lower(${A}.type)='series'`,
  animation: `lower(${A}.type) LIKE 'animation%'`,
};
// Dashboard catalog totals (non-trash, every status).
const CATALOG_WHERE = {
  total: `${A}.status <> 'trash'`,
  movies: `${TYPE_WHERE.movie} AND ${A}.status <> 'trash'`,
  series: `${TYPE_WHERE.series} AND ${A}.status <> 'trash'`,
  animation: `${TYPE_WHERE.animation} AND ${A}.status <> 'trash'`,
};

const TAB_WHERE = {
  all: READY_WHERE,
  movies: `(${READY_WHERE} AND ${TYPE_WHERE.movie})`,
  series: `(${READY_WHERE} AND ${TYPE_WHERE.series})`,
  animation: `(${READY_WHERE} AND ${TYPE_WHERE.animation})`,
  draft: DRAFT_WHERE,
  draft_processing: DRAFT_PROCESSING_WHERE,
  broken: BROKEN_WHERE,
  missing: MISSING_WHERE,
  missing_episodes: MISSING_WHERE,
  no_source: NO_SOURCE_WHERE,
  'no-source': NO_SOURCE_WHERE,
  ready: READY_WHERE,
  failed: FAILED_WHERE,
  processing: PROCESSING_WHERE,
  upcoming: UPCOMING_WHERE,
  trash: `${A}.status = 'trash'`,
};

async function catalogCounts() {
  // trash_expired reads titles.trashed_at (v1.0.13 migration). If
  // that SQL has not run yet, pg raises 42703 — retry with 0 so
  // Dashboard/Library counts still load instead of 500-ing.
  try {
    return shapeCounts(await countsQuery(true));
  } catch (err) {
    if (err.code !== '42703') throw err;
    return shapeCounts(await countsQuery(false));
  }
}

async function countsQuery(withTrashedAt) {
  const { rows } = await q(`SELECT
    count(*) FILTER (WHERE ${CATALOG_WHERE.total})::int AS total,
    count(*) FILTER (WHERE ${CATALOG_WHERE.movies})::int AS movies,
    count(*) FILTER (WHERE ${CATALOG_WHERE.series})::int AS series,
    count(*) FILTER (WHERE ${CATALOG_WHERE.animation})::int AS animation,
    count(*) FILTER (WHERE ${READY_WHERE})::int AS ready,
    count(*) FILTER (WHERE ${TAB_WHERE.movies})::int AS library_movies,
    count(*) FILTER (WHERE ${TAB_WHERE.series})::int AS library_series,
    count(*) FILTER (WHERE ${TAB_WHERE.animation})::int AS library_animation,
    count(*) FILTER (WHERE ${UPCOMING_WHERE})::int AS upcoming,
    count(*) FILTER (WHERE ${DRAFT_WHERE})::int AS draft,
    count(*) FILTER (WHERE ${DRAFT_PROCESSING_WHERE})::int AS draft_processing,
    count(*) FILTER (WHERE ${BROKEN_WHERE})::int AS broken,
    count(*) FILTER (WHERE ${NO_SOURCE_WHERE})::int AS no_source,
    count(*) FILTER (WHERE ${FAILED_WHERE})::int AS processing_failed,
    count(*) FILTER (WHERE ${PROCESSING_WHERE})::int AS processing,
    count(*) FILTER (WHERE ${MISSING_WHERE})::int AS missing,
    count(*) FILTER (WHERE ${TAB_WHERE.trash})::int AS trash,
    ${withTrashedAt ? `count(*) FILTER (WHERE status='trash'
      AND trashed_at IS NOT NULL
      AND trashed_at < now() - interval '30 days')::int`
      : '0'} AS trash_expired,
    -- ONE plays truth: Library per-title plays and Dashboard
    -- Total plays both count rows in views (all-time). Dashboard
    -- "plays today" is the same table, today only — the old
    -- 2-vs-23 contradiction was today vs all-time, unlabelled.
    (SELECT count(*) FROM views)::int AS total_plays,
    (SELECT count(*) FROM views
      WHERE (created_at AT TIME ZONE 'Asia/Dhaka')::date = (now() AT TIME ZONE 'Asia/Dhaka')::date)::int AS plays_today,
    (SELECT count(*) FROM views
      WHERE (created_at AT TIME ZONE 'Asia/Dhaka')::date = (now() AT TIME ZONE 'Asia/Dhaka')::date - 1)::int AS plays_yesterday
    FROM titles`);
  return rows[0];
}

function shapeCounts(c) {
  // total/movies/series/animation stay CATALOG totals (dashboard);
  // the Library All/Movies/Series/Animation tabs list READY only,
  // counted as all / library_* so a tab badge always equals its
  // list. draft is draft only (never draft+processing+failed —
  // that sum is draft_processing). published_ready = ready = all.
  return { ...c, all: c.ready, library_all: c.ready,
    draft: c.draft,
    published_ready: c.ready, publishedReady: c.ready,
    processing: c.processing, broken: c.broken,
    // ONE broken truth everywhere (owner visual audit
    // 37/17/36): broken = TITLES in Library → Broken.
    // Broken source ROWS are a different, larger number and
    // must never be served as a headline broken count.
    broken_titles: c.broken, broken_source: c.broken,
    broken_count: c.broken,
    missing_episodes: c.missing, failed: c.processing_failed,
    libraryMovies: c.library_movies,
    librarySeries: c.library_series,
    libraryAnimation: c.library_animation,
    totalPlays: c.total_plays, playsToday: c.plays_today };
}

module.exports = { catalogCounts, TAB_WHERE, CATALOG_WHERE,
  BROKEN_WHERE, DRAFT_WHERE, DRAFT_PROCESSING_WHERE,
  NO_SOURCE_WHERE, READY_WHERE, MISSING_WHERE,
  PROCESSING_WHERE, FAILED_WHERE, UPCOMING_WHERE };
