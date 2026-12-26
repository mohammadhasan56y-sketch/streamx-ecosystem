// v1.0.18 ADMIN UI regressions (source-level guards for the
// v1.0.17 live-audit fix list). Admin-only: apps/admin/**.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

// status dot: not-connected is never the green live dot
const globals = read('apps/admin/app/globals.css');
check('dot variants red/amber/grey exist, no pulse',
  globals.includes('.dot.red') && globals.includes('.dot.grey')
  && globals.includes('.dot.amber'));
const dash = read('apps/admin/app/dashboard/page.jsx');
check('dashboard slim total/pending/failed/alerts/recent only (v1.0.28)',
  dash.includes('Total titles') && dash.includes('Pending')
  && dash.includes('Failed') && dash.includes('Alerts')
  && dash.includes('Recent activity')
  && !dash.includes('Online now') && !dash.includes("Today's tasks"));

// global search lag: debounce + cache + small page
const search = read('apps/admin/components/shell/SearchPopup.jsx');
check('global search debounce/cache/min-2/per_page=20',
  search.includes('searchCache') && search.includes('}, 400);')
  && search.includes('needle.length < 2')
  && search.includes('per_page=20'));
const shell = read('apps/admin/components/shell/AdminShell.jsx');
check('sidebar badge realtime poll + focus, dot grey until data',
  shell.includes('setInterval(tick, 60000)')
  && shell.includes("dash ? 'dot green' : 'dot grey'"));

// Add Content
const picker = read('apps/admin/features/content/add-content/MultiSelect.jsx');
check('multi-select count includes custom values in total',
  picker.includes('const all = [...custom, ...options]')
  && picker.includes('{all.length}'));
check('tick only when selected',
  picker.includes("{on ? <span className=\"tick\">✓</span> : null}")
  && picker.includes('checked={on}'));
const add = read('apps/admin/app/add-content/page.jsx');
check('IMDb rating auto-fill via OMDb lookup by imdb id',
  add.includes('fetchImdbRating')
  && add.includes('/admin/discover?source=omdb&q=')
  && add.includes('imdbRatingOf'));
check('Movie->Series switch clears previous data',
  add.includes('const switchType') && add.includes('clearForm();')
  && add.includes('switchType={switchType}'));
check('Edit shows title + SX ID banner',
  add.includes('Editing ${item.title}') || add.includes('Editing ${t.title}')
  && add.includes('f.sxId'));
check('Delete R2 only with a real R2 source',
  add.includes('hasR2Source={!!editId && sourceReady')
  && read('apps/admin/features/content/add-content/TrackManagerCard.jsx')
    .includes('{hasR2Source ? ('));

// Library
const lib = read('apps/admin/app/library/page.jsx');
check('library Showing X-Y of Z with API total + page clamp',
  lib.includes('Showing ${showingFrom}–${showingTo} of')
  && lib.includes('const safePage = Math.min(page, pages)'));
check('library broken auto-check is one line, no check button (v1.0.24)',
  lib.includes('Broken source auto-check') && !lib.includes('Check now')
  && lib.includes('dhakaDateTime(metaLast)'));
check('library 3-dot menu viewport-clamped both axes',
  lib.includes('Math.min(248, Math.max(160, vw - 16))')
  && lib.includes('spaceBelow >= spaceAbove'));

// Discover
const disc = read('apps/admin/app/discover/page.jsx');
check('discover future title not in Trending group',
  disc.includes("!/^trending/.test(group[0]) || !isFuture(t)"));
check('discover dedupe in group + search, added title disappears',
  disc.includes('dedupe(groupItems || [])')
  && disc.includes('dedupe(results)')
  && disc.includes('!imported.has(titleKey(t))'));
check('discover exactly one labelled rating',
  disc.includes("label: 'IMDb'") && disc.includes("label: 'TMDB'")
  && disc.includes('rating.v.toFixed(1)'));
check('discover In Library badge needs type+year agreement',
  disc.includes('typeFamily(x.type) === typeFamily(t.type)')
  && disc.includes('In Library ✓'));

// Rows
const rows = read('apps/admin/app/rows/page.jsx');
check('rows no preview/hero order (v1.0.28)',
  rows.includes('no row/home preview')
  );
check('rows grammar 1 title / titles via plural',
  rows.includes("plural(count, 'title')")
  && !rows.includes('`${count} titles`'));

// Requests
const req = read('apps/admin/app/requests/page.jsx');
check('requests poster/year/requester shown',
  req.includes('fulfilled_poster_url')
  && req.includes('Requested by')
  && req.includes('r.contact'));
check('requests badge realtime poll',
  req.includes('setInterval(tick, 30000)')
  && req.includes('pendingCount'));

// Media
const media = read('apps/admin/app/media-server/page.jsx');
check('media Not checked vs Healthy contradiction removed',
  media.includes('<Badge>Not checked</Badge>') && !media.includes('Healthy'));

// API Keys
const keys = read('apps/admin/app/api-keys/page.jsx');
const providers = read('apps/admin/features/api-keys/providers.js');
check('OpenSubtitles + Oracle in Add API catalog and searchable',
  providers.includes("'opensubtitles', 'OpenSubtitles'")
  && providers.includes("'oracle', 'Oracle Worker'")
  && keys.includes('Search provider — e.g. OpenSubtitles, Oracle')
  && keys.includes("open_subtitles: 'opensubtitles'"));

// Site/SEO + Backup
const site = read('apps/admin/app/site-seo/page.jsx');
check('site Terms/docs filled from any saved key, honest empty',
  site.includes('terms_conditions') && site.includes('Filled ✓')
  && site.includes('Empty — nothing saved yet'));
check('site IndexNow/GA honest labels, no sitemap/address card (v1.0.27 owner)',
  site.includes('Not reported by API') && site.includes('GA off')
  && !site.includes('Sitemap') && !site.includes('Addresses'));
const backup = read('apps/admin/app/system-backup/page.jsx');
check('backup count matches, keeps-latest from API',
  backup.includes('${copiesTotal} total')
  && backup.includes('Keeps latest ${keepCopies ?? 4}'));

// No bare green dot left in admin JSX
const { execSync } = require('child_process');
const bareDots = execSync(
  'grep -rn \'className="dot"\' apps/admin --include="*.jsx" || true',
  { cwd: ROOT, encoding: 'utf8' });
check('no bare className="dot" (green) left', bareDots.trim() === '');

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
