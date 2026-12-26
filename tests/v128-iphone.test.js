// iPhone 16 Pro Max full-cover (admin+public), detail page
// poster/facts/OTT logo/screenshots, mobile 3-dot menu removed.
// Run: node tests/v128-iphone.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

const shell = read('apps/web/components/shell/Shell.jsx');
check('mobile 3-dot/hamburger menu removed from public shell',
  !/nav-burger|nav-panel|setPanel/.test(shell));
check('bottom nav carries every section incl OTT (5 pills)',
  ["['/', 'Home'", "['/movies', 'Movies'", "['/series', 'Series'",
   "['/animation', 'Animation'", "['/ott', 'OTT'"]
    .every((x) => shell.includes(x))
  && shell.includes('id="bottomNav"'));
check('search + request + telegram stay in top bar (nothing lost)',
  shell.includes('nav-search-link') && shell.includes('nav-req')
  && shell.includes('nav-icon tg'));

const webCss = read('apps/web/app/globals.css');
check('public full-cover: html bg, telegram visible mobile, detail page edge-to-edge',
  webCss.includes('html{background:var(--bg)}')
  && webCss.includes('#topNav .nav-icon.tg{display:grid}')
  && webCss.includes('.detail-page{width:100%')
  && webCss.includes('min-height:100dvh'));
check('detail poster real 2:3 overlapping banner, not floated stamp',
  webCss.includes('.detail-main{display:grid')
  && webCss.includes('width:210px;aspect-ratio:2/3')
  && webCss.includes('grid-template-columns:118px minmax(0,1fr)')
  && webCss.includes('float:none'));
check('screenshots kept as 16:9 grid (phone 2-col)',
  webCss.includes('.shot-grid{display:grid')
  && webCss.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));

const tv = read('apps/web/features/title/TitleView.jsx');
check('detail info grid: OTT logo chips + genres + language/dub + audio/subtitles',
  tv.includes('ott-chip') && tv.includes('ottStyle(name)')
  && tv.includes('<b>Genres</b>') && tv.includes('<b>Language</b>')
  && tv.includes('<b>Audio</b>') && tv.includes('<b>Subtitles</b>'));
check('detail info grid: type/release/runtime/quality/age/country/original/SX ID',
  tv.includes('<b>Type</b>') && tv.includes('<b>Country</b>')
  && tv.includes('Original Title') && tv.includes('STREAMX ID'));
check('screenshots section still rendered from payload',
  tv.includes('<h2>Screenshots</h2>')
  && tv.includes('t.screenshots.map'));
check('poster placeholder same box when no poster (no jump)',
  tv.includes('detail-poster-box'));

const ott = read('apps/web/lib/utils/ott.js');
const ottView = read('apps/web/features/catalog/OttView.jsx');
check('one shared OTT wordmark map (OTT page + detail page)',
  ott.includes('export function ottStyle')
  && ottView.includes("from '@/lib/utils/ott'")
  && !ottView.includes('const OTT_STYLE'));

const adminCss = read('apps/admin/app/globals.css');
const adminLayout = read('apps/admin/app/layout.jsx');
check('admin full-cover: html bg, drawer 100dvh + safe-area, viewport-fit',
  adminCss.includes('html{background:var(--bg)}')
  && adminCss.includes('height:100dvh;max-height:100dvh')
  && adminLayout.includes("viewportFit: 'cover'")
  && adminLayout.includes("statusBarStyle: 'black-translucent'"));
const webMeta = read('apps/web/lib/seo/metadata.js');
check('public viewport-fit cover + 16 Pro Max splash (440x956)',
  webMeta.includes("viewportFit: 'cover'")
  && webMeta.includes('device-width: 440px')
  && webMeta.includes('device-height: 956px'));

/* normTitle carries every detail field the page shows. */
const titleSrc = read('apps/web/lib/utils/title.js')
  .replace(/^import .*$/m, 'const itemsOf = (d, ks) => { for (const k of ks) if (Array.isArray(d?.[k])) return d[k]; return null; };')
  .replace(/^export /gm, '');
const T = new Function(`${titleSrc}\nreturn { normTitle };`)();
const t = T.normTitle({ id: 1, title: 'X', original_title: 'Orig X',
  status: 'published', release_date: '2020-01-01', runtime_min: 120,
  country: 'Bangladesh', languages: ['Bangla'], dub_languages: ['Hindi'],
  genres: ['Drama'], ott_platforms: [{ provider_name: 'Netflix' }],
  qualities: ['1080p'], age_rating: '13+', poster_url: '/p.jpg',
  screenshots: ['/s1.jpg', { file_path: '/s2.jpg' }] });
check('normTitle: genre/language/dub/OTT/country/original/screenshots all arrive',
  t.genres[0] === 'Drama' && t.languages[0] === 'Bangla'
  && t.dubLanguages[0] === 'Hindi' && t.ottPlatforms[0] === 'Netflix'
  && t.country === 'Bangladesh' && t.originalTitle === 'Orig X'
  && t.screenshots.length === 2 && !!t.poster);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
