// Preview-2 Library (owner 2026-12-26): counts All Content /
// Published-Ready / Processing / Broken Source on top, dedicated
// tab links (All = published Ready only, type tabs separate,
// Draft / Processing / Failed / Broken / Missing / Upcoming /
// Trash), Processing Pause/Resume/Cancel/Retry/Logs + timeline,
// auto-retry 3x then Failed (reason in Logs), working embed
// Ready directly / broken embed straight to Broken, Trash
// select + Empty All Trash, search title/SX/TMDB/IMDb/provider/
// status, Edit inside the 3-dot menu.
// Run: node apps/api/tests/library-preview2.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:1/db';

(async () => {
  let pass = 0, fail = 0;
  const ck = (name, cond, extra = '') => {
    cond ? pass++ : fail++;
    console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
  };
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const page = read('apps/admin/app/library/page.jsx');
  const css = read('apps/admin/app/library/library.css');
  const titles = read('apps/api/src/routes/admin/titles.js');
  const bunny = read('apps/api/src/services/media/bunnyUploads.js');

  // ---- counts strip -------------------------------------------
  for (const label of ['All Content', 'Published / Ready',
      'Processing', 'Broken Source'])
    ck(`counts: ${label}`, page.includes(`label: '${label}'`));
  ck('counts: All Content = catalog total, not Ready',
    page.includes("num: counts.total")
    && !page.includes('num: counts.all ?? counts.ready'));
  ck('counts: no Draft/Failed count cards',
    !page.includes("label: 'Draft'") && !page.includes("label: 'Failed'"));
  ck('counts: 4-column strip', css.includes('repeat(4, minmax(0, 1fr))'));
  ck('pager totals: type tabs use library_* ready counts',
    page.includes("'library_movies'") && page.includes("'library_series'")
    && page.includes("'library_animation'"));

  // ---- unit: tabs / status / actions / timeline ---------------
  const lib = await import(path.join(ROOT,
    'apps/admin/features/content/library/library-tabs.js'));
  const ready = { title: 'Parasite', sxId: 'SX1004', type: 'movie',
    status: 'ready', db_status: 'published', has_source: true,
    sourceType: 'embed', sourceUrl: 'https://embed.example/x' };
  ck('all tab: ready only', lib.inTab(ready, 'all')
    && !lib.inTab({ ...ready, status: 'draft', has_source: false }, 'all'));
  ck('movies/series/animation separate ready pages',
    lib.inTab(ready, 'movies') && !lib.inTab(ready, 'series')
    && lib.inTab({ ...ready, type: 'animation_movie' }, 'animation'));
  const broken = { ...ready, status: 'broken', has_source: false,
    sourceStatus: 'broken' };
  ck('broken embed: out of All/Movies, straight to Broken',
    !lib.inTab(broken, 'all') && !lib.inTab(broken, 'movies')
    && lib.inTab(broken, 'broken'));
  const draft = { ...ready, status: 'draft', db_status: 'draft',
    has_source: false, sourceType: null, sourceUrl: null };
  ck('draft: content, no watch source',
    lib.inTab(draft, 'draft') && lib.statusOf(draft) === 'draft');
  const processing = { ...draft, status: 'processing',
    processing_status: 'processing', stage_label: 'Encoding',
    progress: 55 };
  ck('processing actions: Pause/Cancel/Logs (no dead Retry)',
    JSON.stringify(lib.processingActionsOf(processing))
      === JSON.stringify(['pause', 'cancel', 'logs']));
  const paused = { ...processing, stage_label: 'Paused', stage: 'paused' };
  ck('paused detected from API stage truth',
    lib.statusOf(paused) === 'paused' && lib.inTab(paused, 'processing'));
  ck('paused actions: Resume/Cancel/Logs',
    JSON.stringify(lib.processingActionsOf(paused))
      === JSON.stringify(['resume', 'cancel', 'logs']));
  const failed = { ...draft, status: 'failed',
    processing_status: 'failed' };
  ck('failed actions: Retry/Logs',
    JSON.stringify(lib.processingActionsOf(failed))
      === JSON.stringify(['retry', 'logs']));
  ck('draft actions: Edit only, no Logs (v1.0.42)',
    JSON.stringify(lib.processingActionsOf(draft))
      === JSON.stringify(['edit']));
  const tl = lib.timelineOf(processing);
  ck('timeline: Pending..Ready, Encoding current',
    tl.length === 5 && tl[0].state === 'done'
    && tl[3].label === 'Encoding' && tl[3].state === 'now'
    && tl[4].state === 'todo', JSON.stringify(tl));
  const tlf = lib.timelineOf(failed);
  ck('timeline failed: end reads Failed, no reason in row',
    tlf[4].label === 'Failed' && tlf[4].state === 'failed');
  ck('failed stage word is only Failed',
    lib.processingInfoOf({ ...failed,
      processing_note: 'Bunny exploded badly' }).stage === 'Failed');
  ck('edit inside 3-dot menu',
    lib.menuActionsOf(ready, 'all').includes('edit')
    && !page.includes('>Edit</button>\n                  {dotsButton'));
  ck('search: title/SX/TMDB/IMDb/provider/status',
    lib.matchesSearch({ ...ready, tmdb_id: 496243,
      imdb_id: 'tt6751668', source: 'VidCloud' }, 'parasite')
    && lib.matchesSearch(ready, 'SX1004')
    && lib.matchesSearch({ ...ready, tmdb_id: 496243 }, '496243')
    && lib.matchesSearch({ ...ready, imdb_id: 'tt6751668' }, 'tt6751668')
    && lib.matchesSearch({ ...ready, source: 'VidCloud' }, 'vidcloud')
    && lib.matchesSearch(broken, 'broken')
    && !lib.matchesSearch(ready, 'broken'));
  ck('dedicated tab links',
    lib.tabHref('processing') === '/library/processing'
    && lib.tabHref('trash') === '/library/trash'
    && lib.normalizeTabId('missing-episodes') === 'missing');

  // ---- API: trash bulk / replace-source / attempt -------------
  ck('api: empty-trash deletes trash rows only',
    titles.includes("b.action === 'empty-trash'")
    && titles.includes("DELETE FROM titles WHERE status='trash' RETURNING"));
  ck('api: delete-selected is trash-only + uuid-filtered',
    titles.includes("b.action === 'delete-selected'")
    && titles.includes('id = ANY($1::uuid[])')
    && titles.includes('isUuid(v)'));
  ck('ui: Empty All Trash + Delete selected + select all',
    page.includes('Empty All Trash') && page.includes('Delete selected')
    && page.includes('Select all') && page.includes('lib-trash-check'));
  ck('api: Library replace-source goes Ready directly',
    titles.includes('publishDraft: b.action === \'replace-source\'')
    && titles.includes('opts.publishDraft'));
  ck('api: list carries job attempt for auto-retry display',
    titles.includes('job.attempt AS job_attempt'));
  ck('api: manual retry resets auto-retry budget',
    titles.includes('attempt=CASE WHEN $3 THEN 1 ELSE attempt END'));

  // ---- auto-retry 3x then Failed -------------------------------
  const proc = require('../src/services/processing');
  ck('auto-retry: attempts 1-3 retry, 4th failure is Failed',
    proc.MAX_AUTO_RETRIES === 3
    && proc.autoRetryDecision(1).retry === true
    && proc.autoRetryDecision(1).nextAttempt === 2
    && proc.autoRetryDecision(3).retry === true
    && proc.autoRetryDecision(3).nextAttempt === 4
    && proc.autoRetryDecision(4).retry === false);
  // v1.0.48: transient failures auto-retry; Bunny 4xx (bad
  // link/key) fails immediately with reason, no Pending loop.
  ck('bunny: failure paths opt into auto-retry + schedule re-fetch',
    (bunny.match(/autoRetry: (true|retryable)/g) || []).length >= 3
    && bunny.includes('retryable = !(status >= 400 && status < 500)')
    && bunny.includes('scheduleAutoRetry')
    && bunny.includes('attempt: decision.nextAttempt'));

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
