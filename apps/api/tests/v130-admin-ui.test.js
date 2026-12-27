// v1.0.30 admin UI (owner 2026-12-26): Media Server = server
// add/remove only, Auto Post small API-Keys-size card, Backup
// storage cleanup (safe: referenced/backup files never
// deleted), Add Content precise art/Display/Rows grid,
// Download + Add Audio UI off (subtitle auto stays), one
// spacing rhythm across admin pages.
// Run: node apps/api/tests/v130-admin-ui.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
let pass = 0, fail = 0;
const ck = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
};
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ---- Media Server: only add/remove servers ----
const media = read('apps/admin/app/media-server/page.jsx');
for (const kept of ['Inbuilt Storage', 'Worker & Encoding',
  'Embed System', 'Bunny Stream', 'Cloudflare R2',
  'Oracle Worker · FFmpeg', 'Add provider', 'Remove',
  "ADD_TYPES = ['embed', 'bunny', 'oracle_r2']"])
  ck(`media keeps ${kept}`, media.includes(kept));
for (const gone of ['Uploads by destination', 'Orphaned R2 files',
  'Processing queue', 'Active uploads', 'Recent processing jobs',
  'Recent broken sources', 'Sources by kind', 'Embed hosts in catalog',
  'Provider checks', 'Embed allowlist', 'progress_pct',
  'broken-check/run', 'delete-orphan', '?tabs=1'])
  ck(`media no ${gone}`, !media.includes(gone));

// ---- Auto Post: small kcard like API Keys ----
const auto = read('apps/admin/app/auto-post/page.jsx');
ck('auto-post channel is kcard', auto.includes('className="kcard"'));
ck('auto-post channel width capped 320',
  auto.includes("flex: '0 1 320px'"));
ck('auto-post keeps telegram/facebook separate',
  auto.includes('Telegram log') && auto.includes('Facebook log')
  && auto.includes('Private alerts'));

// ---- Backup cleanup UI + API wiring ----
const backup = read('apps/admin/app/system-backup/page.jsx');
for (const kept of ['Storage cleanup', 'cleanup-scan',
  'cleanup-run', 'confirm: true', 'Clean selected',
  'Cache / temp files', 'Orphan R2 files', 'missing_files',
  'Library &gt; Broken'])
  ck(`backup cleanup ${kept}`, backup.includes(kept));
const system = read('apps/api/src/routes/admin/system.js');
ck('system cleanup actions + confirm gate',
  system.includes("'cleanup-scan'")
  && system.includes("'cleanup-run'")
  && system.includes('confirm_required'));

// ---- Cleanup safety unit checks ----
const cleanup = require('../src/services/cleanup');
const now = Date.now();
const old = new Date(now - 48 * 3600e3).toISOString();
const young = new Date(now - 10 * 60e3).toISOString();
const referenced = cleanup.buildReferenced([
  'https://media.example.com/videos/t1/movie.mp4',
  'backups/streamx-backup-2026.json',
  JSON.stringify([{ url: 'https://cdn.example.com/images/shot1.jpg' }]),
  'videos/t2/ep1.mp4',
]);
const cls = cleanup.classifyObjects([
  { key: 'videos/t1/movie.mp4', size: 100, lastModified: old },
  { key: 'videos/t2/ep1.mp4', size: 100, lastModified: old },
  { key: 'images/shot1.jpg', size: 10, lastModified: old },
  { key: 'backups/streamx-backup-2026.json', size: 10, lastModified: old },
  { key: 'backups/unreferenced-old.json', size: 10, lastModified: old },
  { key: 'cache/thumb-1.jpg', size: 5, lastModified: old },
  { key: 'tmp/partial.bin', size: 5, lastModified: young },
  { key: 'videos/gone/orphan.mp4', size: 50, lastModified: old },
  { key: 'videos/new/just-uploaded.mp4', size: 50, lastModified: young },
], referenced, now);
ck('referenced files kept', cls.referenced === 3,
  JSON.stringify(cls));
ck('backup objects protected even if unreferenced',
  cls.protected === 2);
ck('only old cache file eligible',
  cls.cache_files.length === 1
  && cls.cache_files[0].key === 'cache/thumb-1.jpg');
ck('only old orphan eligible, young kept',
  cls.orphan_files.length === 1
  && cls.orphan_files[0].key === 'videos/gone/orphan.mp4'
  && cls.recent === 2);
ck('missing known keys reported',
  cleanup.referencedKnownKeys(referenced)
    .has('videos/t1/movie.mp4'));

// runCleanup: deletes only eligible + selected categories,
// DB orphan/log rows only, errors surfaced.
(async () => {
  const deletedKeys = [];
  const q = async (sql) => {
    if (/^DELETE FROM uploads/.test(sql)) return { rowCount: 2 };
    if (/^DELETE FROM/.test(sql)) return { rowCount: 3 };
    if (/FROM uploads/.test(sql)) return { rows: [{ n: 2 }] };
    if (/audit_log/.test(sql) && /count/.test(sql))
      return { rows: [{ audit_log: 3, login_activity: 0,
        auto_post_log: 0, presence_sessions: 0 }] };
    if (/FROM sources/.test(sql))
      return { rows: [{ v: 'https://x.example/videos/t1/movie.mp4' }] };
    return { rows: [] };
  };
  const out = await cleanup.runCleanup({ q,
    listObjects: async () => ({ objects: [
      { key: 'videos/t1/movie.mp4', size: 100, lastModified: old },
      { key: 'videos/gone/orphan.mp4', size: 50, lastModified: old },
      { key: 'cache/a.jpg', size: 5, lastModified: old },
    ] }),
    deleteObject: async (key) => { deletedKeys.push(key);
      return { deleted: true }; },
    categories: ['orphan_files', 'orphan_upload_data', 'old_logs'],
    now });
  ck('run deletes only selected orphan file',
    deletedKeys.length === 1
    && deletedKeys[0] === 'videos/gone/orphan.mp4',
    JSON.stringify(deletedKeys));
  ck('run counts db deletes',
    out.deleted.orphan_upload_data === 2
    && out.deleted.old_logs === 12 && out.bytes_freed === 50);

  // listR2Objects parses XML + pagination, error = not scanned
  const { listR2Objects } = require('../src/services/media/r2Backup');
  const fields = { accountId: 'acc', accessKey: 'ak',
    secret: 'sk', bucket: 'streamx' };
  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    const body = calls === 1
      ? `<ListBucketResult><IsTruncated>true</IsTruncated>
         <NextContinuationToken>tok&amp;1</NextContinuationToken>
         <Contents><Key>videos/a&amp;b.mp4</Key><Size>12</Size>
         <LastModified>2026-12-20T00:00:00.000Z</LastModified></Contents>
         </ListBucketResult>`
      : `<ListBucketResult><IsTruncated>false</IsTruncated>
         <Contents><Key>cache/x.jpg</Key><Size>3</Size>
         <LastModified>2026-12-20T00:00:00.000Z</LastModified></Contents>
         </ListBucketResult>`;
    return { ok: true, status: 200, text: async () => body };
  };
  const listed = await listR2Objects(fields, fakeFetch);
  ck('listR2Objects paginates + unescapes',
    listed.objects.length === 2
    && listed.objects[0].key === 'videos/a&b.mp4'
    && listed.truncated === false);
  const noCfg = await listR2Objects({}, fakeFetch);
  ck('listR2Objects no config = error, not empty',
    !!noCfg.error && noCfg.objects.length === 0);

  // ---- Add Content grid + download/audio off ----
  const poster = read('apps/admin/features/content/add-content/PosterCard.jsx');
  ck('poster art grid classes',
    poster.includes('sxac-artgrid') && poster.includes('sxac-linkgrid'));
  const acCss = read('apps/admin/app/add-content/add-content.css');
  for (const kept of ['.sxac-art.poster{width:120px;aspect-ratio:2/3}',
    '.sxac-art.banner{width:100%;aspect-ratio:16/9}',
    '.sxac-displaygrid{display:grid;grid-template-columns:1fr 1fr',
    '.sxac-rows-create{display:grid'])
    ck(`add-content css ${kept.slice(0, 40)}`, acCss.includes(kept));
  const page = read('apps/admin/app/add-content/page.jsx');
  ck('display tick boxes in DetailsCard (v1.0.49, 2x2 grid gone)', read('apps/admin/features/content/add-content/DetailsCard.jsx').includes('sxac-tickbox'));
  ck('download default off (new + reset)',
    (page.match(/setDownloadMode\('off'\)|useState\('off'\)/g) || [])
      .length >= 2 && !page.includes("useState('auto')"));
  const mediaCard = read('apps/admin/features/content/add-content/MediaDownloadCard.jsx');
  ck('media card: subtitle auto, no download UI',
    mediaCard.includes('Subtitle') && mediaCard.includes('Auto ✓')
    && !mediaCard.includes('Download mode')
    && !mediaCard.includes('Manual link')
    && !mediaCard.includes('Select download qualities'));
  const tracks = read('apps/admin/features/content/add-content/TrackManagerCard.jsx');
  ck('track card: subtitles stay, no Add Audio UI',
    tracks.includes('Add Subtitle')
    && !tracks.includes('>Add Audio<')
    && !tracks.includes('Audio tracks {')
    && !tracks.includes('add-audio'));
  ck('preview phase removed (v1.0.42)',
    !read('apps/admin/app/add-content/page.jsx').includes('PreviewPhase'));

  // ---- broken count: ONE truth (Library titles, not sources) ----
  const mediaApi = read('apps/api/src/routes/admin/mediaProviders.js');
  ck('media api broken = BROKEN_WHERE titles',
    mediaApi.includes("require('../../services/catalog/catalogCounts')")
    && mediaApi.includes('broken_titles_total')
    && mediaApi.includes('broken_sources')
    && !mediaApi.includes("AND s.status='broken')::int AS broken\n"));
  const globals2 = read('apps/admin/app/globals.css');
  ck('sidebar foot no truncate',
    globals2.includes('.sidefoot-row{display:grid')
    && globals2.includes('overflow-wrap:anywhere'));
  ck('poster buttons bottom-aligned',
    acCss.includes('.sxac-artbtn{width:100%;justify-content:center;text-align:center;margin-top:auto}')
    && acCss.includes('.sxac-ms-btn{height:38px'));

  // ---- one spacing rhythm ----
  const globals = read('apps/admin/app/globals.css');
  ck('globals one rhythm block',
    globals.includes('v1.0.30 admin visual consistency')
    && globals.includes('.grid{gap:14px}')
    && globals.includes('.card{padding:18px}'));

  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
