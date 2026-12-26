// v1.0.29 preview-2 system pages: Dashboard / API Keys /
// Security / Backup / Auto Post / Media Server / Requests.
// Static page checks + template/provider unit checks.
// Run: node apps/api/tests/v129-preview2-system.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
let pass = 0, fail = 0;
const ck = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
};
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Dashboard: total/pending/failed/alerts + Recent 8 + Today Tasks
const dash = read('apps/admin/app/dashboard/page.jsx');
for (const kept of ['Total titles', 'Pending', 'Failed', 'Alerts',
  'Recent activity', 'Today Tasks', 'out.length >= 8',
  'Nothing pending today'])
  ck(`dashboard keeps ${kept}`, dash.includes(kept));
for (const gone of ['Online now', 'Plays today'])
  ck(`dashboard no ${gone}`, !dash.includes(gone));

// API Keys: masked + group filter + unlimited One/Two
const keys = read('apps/admin/app/api-keys/page.jsx');
for (const kept of ['Filter by group', 'groupsPresent',
  'safeMask', 'nextInstanceLabel', 'Add API'])
  ck(`api-keys keeps ${kept}`, keys.includes(kept));

// Security: dedicated links + Access & Protection + blocked hosts
const sec = read('apps/admin/features/system/security/SecurityPage.jsx');
for (const kept of ['Access & Protection', '/security/sessions',
  '/security/login-activity', '/security/sign-in-methods',
  '/security/audit-log', 'Blocked embed hosts',
  'Generate new codes'])
  ck(`security keeps ${kept}`, sec.includes(kept));
for (const gone of ['Password', 'Removed', 'Cloudflare Access'])
  ck(`security no fake ${gone}`, gone === 'Password'
    ? !sec.includes("'Password', 'Removed'") : !sec.includes(gone));
const secApi = read('apps/api/src/routes/admin/security.js');
ck('security api blocked_embed_hosts',
  secApi.includes('blocked_embed_hosts')
  && secApi.includes('loadEmbedAllowlist'));

// Backup: clean, only backup, keeps 4
const backup = read('apps/admin/app/system-backup/page.jsx');
ck('backup title Backup', backup.includes('title="Backup"'));
ck('backup keeps latest 4 label',
  backup.includes('keeps latest ${keepCopies ?? 4}'));
for (const gone of ['Remove test data', '>Services<', '>Activity<',
  'System / Backup'])
  ck(`backup no ${gone}`, !backup.includes(gone));

// Auto Post: Telegram/Facebook separate, exact template, Watch
const auto = read('apps/admin/app/auto-post/page.jsx');
for (const kept of ['Telegram log', 'Facebook log',
  'Watch on StreamX', 'telegram_series', 'Private alerts',
  "'{title} ({year})'"])
  ck(`auto-post keeps ${kept}`, auto.includes(kept));
for (const gone of ['Discord', 'One post, every channel',
  '#StreamX #NewRelease\'].join'])
  ck(`auto-post no ${gone}`, gone.startsWith('#')
    ? !auto.includes("telegram: ['🎬") : !auto.includes(gone));
const autoApi = read('apps/api/src/routes/admin/autoPost.js');
ck('auto-post api saves telegram_series template',
  autoApi.includes("'telegram_series', 'telegram_movie'"));

// Media Server: three sections only, no M3U add
const media = read('apps/admin/app/media-server/page.jsx');
for (const kept of ['Inbuilt Storage', 'Worker & Encoding',
  'Embed System', "ADD_TYPES = ['embed', 'bunny', 'oracle_r2']",
  'Oracle Worker · FFmpeg'])
  ck(`media keeps ${kept}`, media.includes(kept));
for (const gone of ["['overview'", "['delivery'", "['logs'",
  "['queue'", "['sources'",
  // v1.0.30 owner: Media Server = add/remove only; processing/
  // broken/uploads data lives in Library, cleanup in Backup.
  'Processing queue', 'Recent broken sources',
  'Uploads by destination', 'Orphaned R2 files', 'progress_pct'])
  ck(`media no tab ${gone}`, !media.includes(gone));

// Requests: dismiss removes, Record date/name/contact, Add prefilled
const req = read('apps/admin/app/requests/page.jsx');
for (const kept of ["action: 'dismiss'", 'RecordModal',
  '/add-content?${qs}', "qs.set('year'"])
  ck(`requests keeps ${kept}`, req.includes(kept));
const record = read('apps/admin/components/ui/RecordModal.jsx');
for (const kept of ['type="date"', 'Search name', 'Search contact',
  'r.contact'])
  ck(`record search ${kept}`, record.includes(kept));

// Unit: admin telegram default == API exact template lines
const apiTpl = read('apps/api/src/services/autopost/autoPost.js');
for (const line of ['{title} ({year})', '⏱️ {runtime}',
  '💿 {qualities}', '📺 NEW EPISODE'])
  ck(`exact template line ${line}`,
    auto.includes(line) && apiTpl.includes(line));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
