// v1.0.29 owner: public detail is a full PAGE, not a popup.
// Banner + proportional title + Play/Share/Download, poster
// overlap, every Add Content field in a professional info grid,
// screenshots/episodes as grids, mobile full-cover.
// Run: node tests/v129-detail-page.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

/* No intercepted modal route, no modal slot in the layout:
   a card click is a real navigation to the canonical page. */
check('@modal intercepted detail routes deleted',
  !exists('apps/web/app/@modal'));
const layout = read('apps/web/app/layout.jsx');
check('root layout has no modal slot',
  !/modal/.test(layout) && layout.includes('{children}'));
check('canonical movie/series detail routes still exist',
  exists('apps/web/app/movie/[slug]/page.jsx')
  && exists('apps/web/app/series/[slug]/page.jsx'));

const tv = read('apps/web/features/title/TitleView.jsx');
check('TitleView: full page article, no overlay/dialog/scroll-lock/Escape-close',
  tv.includes('className="detail detail-page"')
  && !/detail-overlay|aria-modal|lockScroll|close-x|modal = false/.test(tv));
check('back button returns to previous page, direct visit goes home',
  tv.includes('detail-back') && tv.includes('router.back()')
  && tv.includes("router.push('/')"));
check('banner/backdrop + proportional title + Play over shade',
  tv.includes('detail-hero') && tv.includes('<h1>{t.title}</h1>')
  && tv.includes("playBusy ? 'Loading…' : 'Play'"));
check('Play: first playable episode, broken honest, upcoming no Play',
  tv.includes('firstPlayableEpisode(t)')
  && tv.includes('temporarily unavailable')
  && tv.includes('Remind Me — Coming Soon')
  && tv.includes("t.status === 'broken'"));
check('Share: Web Share API first, copy-link fallback + Copied feedback',
  tv.includes('navigator.share') && tv.includes('navigator.clipboard.writeText')
  // v1.0.35: Share is a text-less circle; copied feedback is the
  // lit circle + aria-label, not a 'Copied' text swap.
  && tv.includes("detail-share${copied ? ' copied' : ''}")
  && tv.includes("copied ? 'Share link copied' : 'Share'")
  && !tv.includes("setPopup('share')"));
check('Download option OFF (owner v1.0.30 supersedes v1.0.29)',
  !tv.includes('downloadLinks') && !tv.includes('> Download')
  && !tv.includes('data.downloads'));
check('info grid: platform/genres/language/audio/subtitles/type/release/runtime/quality/age/country/director/original/collection/category/ratings/episodes/SX ID',
  tv.includes('info-grid')
  && ['<b>Platform</b>', '<b>Genres</b>', '<b>Language</b>',
    '<b>Audio</b>', '<b>Subtitles</b>', '<b>Type</b>', '<b>Release</b>',
    '<b>Runtime</b>', '<b>Quality</b>', '<b>Age Rating</b>',
    '<b>Country</b>', '<b>Director</b>', '<b>Original Title</b>',
    '<b>Collection</b>', '<b>Category</b>', '<b>TMDB Rating</b>',
    '<b>IMDb Rating</b>', '<b>Episodes</b>', '<b>STREAMX ID</b>']
    .every((x) => tv.includes(x)));
check('cast slide + screenshots slide + episodes grid + related kept (v1.0.31 supersedes v1.0.30 grid)',
  tv.includes('cast-track') && tv.includes('shot-track')
  && tv.includes('ep-grid') && tv.includes('More Like This')
  && !tv.includes('scrollShots'));
check('poster overlap column, placeholder same box',
  tv.includes('detail-poster-col') && tv.includes('detail-poster-box'));

const css = read('apps/web/app/globals.css');
check('CSS: full-width page, banner height, capped proportional title',
  css.includes('.detail-page{width:100%')
  && css.includes('height:clamp(360px,58svh,560px)')
  && css.includes('font-size:clamp(30px,4.2vw,52px)'));
check('CSS: poster 2:3 overlap desktop + phone, info/shot grids',
  css.includes('grid-template-columns:210px minmax(0,1fr)')
  && css.includes('margin-top:-84px')
  && css.includes('.info-grid{display:grid')
  && css.includes('.shot-grid{display:grid')
  && css.includes('grid-template-columns:118px minmax(0,1fr)'));
check('CSS: mobile title wraps, bottom-nav/safe-area clearance',
  css.includes('font-size:clamp(26px,7.4vw,34px)')
  && css.includes('env(safe-area-inset-bottom,0px)')
  && css.includes('.detail-back{top:calc(74px'));

const loading = read('apps/web/components/ui/Loading.jsx');
check('detail skeleton = full page shape, no modal skeleton',
  loading.includes('detail detail-page')
  && !loading.includes('DetailModalSkeleton')
  && !read('apps/web/components/ui/index.js').includes('DetailModalSkeleton'));

/* Real normTitle logic: download MP4 rule + grid fields. */
const titleSrc = read('apps/web/lib/utils/title.js')
  .replace(/^import .*$/m, 'const itemsOf = (d, ks) => { for (const k of ks) if (Array.isArray(d?.[k])) return d[k]; return null; };')
  .replace(/^export /gm, '');
const T = new Function(`${titleSrc}\nreturn { normTitle };`)();
const past = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
const dl = T.normTitle({ id: 1, title: 'D', status: 'published',
  release_date: past, download_enabled: true,
  downloads: [
    { url: 'https://media.example.com/a.mp4?sig=1', quality: '1080p', size_label: '1.2 GB' },
    { url: 'https://media.example.com/b', format: 'mp4', quality: '720p' },
    { url: 'https://media.example.com/c.mkv', quality: '1080p' },
    { url: 'https://media.example.com/d.m3u8' },
    { url: 'https://embed.example.com/e.mp4', type: 'embed' },
    { url: 'https://embed.example.com/f', embed_url: 'https://embed.example.com/f' },
  ] });
check('downloads: only flagged manual/R2 MP4 kept (mkv/hls/embed dropped)',
  dl.downloadLinks.length === 2
  && dl.downloadLinks[0].label === '1080p'
  && dl.downloadLinks[0].size === '1.2 GB');
const unflagged = T.normTitle({ id: 2, title: 'U', status: 'published',
  release_date: past,
  downloads: [{ url: 'https://media.example.com/a.mp4' }] });
check('downloads: unflagged title shows no download option',
  unflagged.downloadLinks.length === 0);
const grid = T.normTitle({ id: 3, title: 'G', status: 'published',
  release_date: past, collections: ['Marvel Collection'],
  special_categories: ['bangla-dub'], tmdb_rating: 8.4,
  imdb_rating: 85, qualities: ['480p', '1080p'] });
check('grid fields: collections/category/TMDB+IMDb rating/qualities arrive',
  grid.collections[0] === 'Marvel Collection'
  && grid.specialCategories[0] === 'Bangla Dub'
  && grid.tmdbRating === 8.4 && grid.imdbRating === 8.5
  && grid.qualities.length === 2);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
