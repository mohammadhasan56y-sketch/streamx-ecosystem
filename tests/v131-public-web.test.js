// v1.0.31 owner (public web only): mobile/PWA navigation accurate,
// skeletons match real layout (Trending Now never enters the hero),
// simple hero (genre/category, name, rating, year), no blur behind
// nav/search/request icons or the request popup, console fixes
// (valid CORP, no CORS sampling off TMDB, hydration-safe cache,
// form id/name/label), compact detail (small left list, streaming
// one side, simple overview, screenshot/cast slide, season
// dropdown), hero per section page but never Explore All/OTT,
// footer tidy, navy glass cards, portrait cards, New <=30d,
// detail full page, Play/Share.
// Run: node tests/v131-public-web.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

for (const p of ['package.json', 'apps/web/package.json',
  'apps/admin/package.json', 'apps/api/package.json',
  'apps/worker/package.json']) {
  check(`version 1.0.35 in ${p}`, read(p).includes('"version": "1.0.35"'));
}

const css = read('apps/web/app/globals.css');
const v131 = css.slice(css.indexOf('v1.0.31 owner'));
check('navy glass background, not plain black',
  v131.includes('--bg:#070d24') && v131.includes('rgba(38,78,190')
  && v131.includes('rgba(255,45,85'));
check('Trending Now row never enters hero (no -52px pull-up)',
  v131.includes('.rows{margin-top:16px}')
  && v131.includes('.rows{margin-top:14px}'));
check('no blur behind nav/search/request icons + request popup',
  v131.includes('.nav-links a,.nav-right .nav-icon,.nav-req,.nav-search-form,')
  && v131.includes('#bottomNav a,.overlay-pop,.detail-overlay{')
  && v131.includes('backdrop-filter:none'));
check('glass cards on navy tone with brand glow',
  v131.includes('.card{padding:6px 6px 9px;border-radius:15px')
  && v131.includes('rgba(52,82,160,.36)')
  && css.includes('.card .poster{aspect-ratio:2/3}'));
check('footer compact navy glass, mobile clears bottom bar once',
  v131.includes('.footer-shell{background:')
  && v131.includes('calc(92px + env(safe-area-inset-bottom,0px))')
  && v131.includes('body{padding-bottom:0}'));
check('skeleton geometry = real (glass card, track padding, hero meta)',
  v131.includes('.skl-card{padding:6px 6px 9px')
  && v131.includes('.skl-track{padding:16px var(--pad)}')
  && v131.includes('.skl-meta{'));

const hero = read('apps/web/components/catalog/Hero.jsx');
check('hero simple: genre/category + name + rating + year, no synopsis/why',
  !hero.includes('hero-syn') && !hero.includes('hero-why')
  && !hero.includes('truncateWords')
  && hero.includes('t.genres.slice(0, 2)')
  && hero.includes('t.rating.toFixed(1)') && hero.includes('{t.year}')
  && hero.includes('> Play</Link>') && hero.includes('More Info'));
check('hero tone sampled only from TMDB (no CORS/CORP console error)',
  hero.includes("host !== 'image.tmdb.org'"));
for (const [name, file] of [
  ['Home', 'apps/web/features/catalog/HomeView.jsx'],
  ['Movies', 'apps/web/features/catalog/MoviesView.jsx'],
  ['Series', 'apps/web/features/catalog/SeriesView.jsx'],
  ['Animation', 'apps/web/features/catalog/AnimationView.jsx'],
]) {
  check(`${name} keeps its own hero`, read(file).includes('<Hero items='));
}
const rowView = read('apps/web/features/catalog/RowView.jsx');
check('Explore All has NO hero (page + skeleton)',
  !rowView.includes('<Hero') && !rowView.includes('hero-zone')
  && !read('apps/web/app/rows/[slug]/loading.jsx').includes('Hero items'));
check('OTT explore page has NO hero',
  !read('apps/web/features/catalog/OttView.jsx').includes('<Hero'));
for (const f of ['MoviesView', 'SeriesView', 'AnimationView']) {
  check(`${f} skeleton is the serial grid, not rows`,
    read(`apps/web/features/catalog/${f}.jsx`)
      .includes('<CatalogSkeleton grid heading='));
}
const loading = read('apps/web/components/ui/Loading.jsx');
check('detail skeleton: permanent poster box + cast/shot tracks',
  loading.includes('detail-poster-box skl')
  && loading.includes('cast-track') && loading.includes('shot-track')
  && !loading.includes('skl-syn'));

const tv = read('apps/web/features/title/TitleView.jsx');
check('detail full page + Play + Share kept',
  tv.includes('detail detail-page') && tv.includes('navigator.share')
  && tv.includes("playBusy ? 'Loading…' : 'Play'"));
check('detail compact: streaming panel + small details list',
  tv.includes('detail-streaming') && tv.includes('ott-chip')
  && v131.includes('.info-cell{background:none;border:0'));
check('overview simple: clamped + Read more only when long',
  tv.includes('syn-more') && tv.includes('t.synopsis.length > 220')
  && v131.includes('-webkit-line-clamp:4'));
check('screenshots slide one visible + cast slide',
  tv.includes('shot-track') && tv.includes('cast-track')
  && v131.includes('.shot-track .shot{flex:0 0 min(460px,86%)'));
check('episodes: season dropdown box with arrow, one season only',
  tv.includes('id="seasonSelect" name="season"')
  && tv.includes('htmlFor="seasonSelect"')
  && tv.includes('season-box') && tv.includes('selSeason')
  && !tv.includes('seasons.map((season) => {\n                const eps'));
check('detail data shows: screenshots/cast/streaming from payload',
  tv.includes('t.screenshots.map') && tv.includes('c.photo')
  && tv.includes('<b>Platform</b>'));

/* Console: valid CORP, form id/name/label, hydration-safe cache. */
check('valid Cross-Origin-Resource-Policy header',
  read('apps/web/next.config.mjs')
    .includes("{ key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' }"));
const shell = read('apps/web/components/shell/Shell.jsx');
check('request form fields have id + name + label',
  ['id="reqTitle" name="title"', 'id="reqYear" name="year"',
   'id="reqOpinion" name="opinion"', 'id="reqContact" name="contact"',
   'htmlFor="reqTitle"', 'htmlFor="reqYear"']
    .every((x) => shell.includes(x)));
check('search fields have id + name + label (nav, search, help)',
  read('apps/web/components/shell/NavSearch.jsx')
    .includes('id="navSearchInput" name="q"')
  && read('apps/web/features/search/SearchView.jsx')
    .includes('id="searchInput" name="q"')
  && read('apps/web/features/legal/HelpView.jsx')
    .includes('id="helpSearchInput" name="help-q"'));
check('no cache read in useState initializer (hydration mismatch)',
  !/useState\(\s*\(\) => peekView/.test(
    read('apps/web/features/catalog/HomeView.jsx')
    + read('apps/web/features/catalog/OttView.jsx')
    + read('apps/web/features/catalog/use-catalog-section.js')
    + rowView)
  && !tv.includes("typeof window !== 'undefined' ? peekDetail")
  && !read('apps/web/features/search/SearchView.jsx')
    .includes('peekApiCacheStale(path);\n    const results = cached ? titlesOf(cached) : null;\n    return {'));
check('artwork loads no-referrer (hotlink/CORP-safe)',
  read('apps/web/components/catalog/Card.jsx')
    .includes('referrerPolicy="no-referrer"')
  && hero.includes('referrerPolicy="no-referrer"')
  && tv.includes('referrerPolicy="no-referrer"'));
check('mobile nav active follows detail routes',
  shell.includes('function navActive')
  && shell.includes("pathname.startsWith('/movie/')"));
check('PWA theme navy in manifest + viewport',
  read('apps/web/public/manifest.webmanifest').includes('#070d24')
  && read('apps/web/lib/seo/metadata.js').includes("themeColor: '#070d24'"));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
