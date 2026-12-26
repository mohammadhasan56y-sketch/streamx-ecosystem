// v1.0.30 owner (public web): portrait poster grid everywhere
// (Netflix landscape row card + hover-expand removed), detail
// page as a professional grid (banner in place, poster correct
// size, left small Streaming panel, right movie info, Play +
// Share, screenshots, cast photo grid, genre/language/OTT logo,
// every Add Content field), download option OFF, animation only
// on the Animation page, hero on every section page, rows keep
// the existing system detection.
// Run: node tests/v130-public-web.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

const card = read('apps/web/components/catalog/Card.jsx');
const row = read('apps/web/components/catalog/Row.jsx');
const grid = read('apps/web/components/catalog/TitleGrid.jsx');
const rowView = read('apps/web/features/catalog/RowView.jsx');
const css = read('apps/web/app/globals.css');
check('Card: portrait poster only, no landscape/expandable/wide/portal',
  !/land-card|createPortal|hoverBox|p-title|landscape =|expandable/.test(card)
  && card.includes('const portSrc = t.poster || t.backdrop')
  && card.includes('width={342} height={513}')
  && card.includes('className="card-meta"'));
check('Row/TitleGrid/Explore: plain portrait cards + portrait skeleton',
  !/landscape|expandable|land-card|genre-grid/.test(row + grid + rowView)
  && row.includes('className="card">')
  && grid.includes('className="grid"'));
check('CSS: no landscape/hover-expand geometry left, poster 2:3 pinned',
  !/land-card|genre-grid|hover-card|hover-art|hover-body|wide-card/.test(css)
  && css.includes('.card .poster{aspect-ratio:2/3}')
  && css.includes('.card .card-meta{display:flex}')
  && !css.includes('.rows .skl-poster{aspect-ratio:16/9}'));

const tv = read('apps/web/features/title/TitleView.jsx');
check('Detail: banner in place + meta + Play + Share over shade',
  tv.includes('detail-hero') && tv.includes('detail-hero-meta')
  && tv.includes("playBusy ? 'Loading…' : 'Play'")
  && tv.includes('navigator.share'));
check('Detail grid: left poster + small Streaming panel (OTT logo/quality/audio/subtitles)',
  tv.includes('detail-poster-col') && tv.includes('detail-streaming')
  && tv.includes('<h2>Streaming</h2>')
  && tv.includes('className="ott-chip"')
  && tv.includes('<b>Platform</b>') && tv.includes('<b>Quality</b>')
  && tv.includes('<b>Audio</b>') && tv.includes('<b>Subtitles</b>'));
check('Detail grid: right movie info, every Add Content field in Details grid',
  tv.includes('detail-info') && tv.includes('info-grid')
  && ['<b>Genres</b>', '<b>Language</b>', '<b>Type</b>',
    '<b>Release</b>', '<b>Runtime</b>', '<b>Age Rating</b>',
    '<b>Industry</b>', '<b>Country</b>', '<b>Director</b>',
    '<b>Original Title</b>', '<b>Collection</b>', '<b>Category</b>',
    '<b>TMDB Rating</b>', '<b>IMDb Rating</b>', '<b>Episodes</b>',
    '<b>STREAMX ID</b>'].every((x) => tv.includes(x)));
check('Detail: screenshots slide + cast slide + portrait related cards (v1.0.31)',
  tv.includes('shot-track') && tv.includes('cast-track')
  && tv.includes('c.photo')
  && tv.includes('related-grid')
  && tv.includes('<Card key={`${r.id}-${ri}`} t={r} />')
  && !tv.includes('more-card'));
check('Download OFF: no button, no popup, no download rows read in detail',
  !/downloadBtn|setPopup\('download'\)|popup === 'download'|downloadLinks/.test(tv)
  && !tv.includes('> Download'));
check('CSS detail grid: 220px left column, streaming panel, cast grid, mobile stack',
  css.includes('.detail-main{grid-template-columns:220px minmax(0,1fr)}')
  && css.includes('.detail-streaming{')
  && css.includes('.cast-grid{display:grid')
  && css.includes('.detail-info{display:contents}')
  && css.includes('.detail-details{grid-column:1/-1'));
const loading = read('apps/web/components/ui/Loading.jsx');
check('Detail skeleton mirrors the grid (poster+panel left, info right)',
  loading.includes('detail-streaming')
  && loading.indexOf('detail-streaming') < loading.indexOf('detail-info'));

/* Animation isolation + hero per page + rows untouched logic. */
const hero = read('apps/web/components/catalog/Hero.jsx');
check('Hero: animation only on Animation hero, dropped elsewhere',
  hero.includes('animationOnly ? t.isAnim : !t.isAnim'));
for (const [name, file, heroCall] of [
  ['Home', 'apps/web/features/catalog/HomeView.jsx', '<Hero items={state.hero} />'],
  ['Movies', 'apps/web/features/catalog/MoviesView.jsx', '<Hero items={heroItems} />'],
  ['Series', 'apps/web/features/catalog/SeriesView.jsx', '<Hero items={heroItems} />'],
  ['Animation', 'apps/web/features/catalog/AnimationView.jsx', '<Hero items={heroItems} animationOnly />'],
]) {
  check(`${name} page keeps its own hero`, read(file).includes(heroCall));
}
const data = read('apps/web/features/catalog/catalog-data.js');
check('Rows: system detection kept (server rows as sent + client groupRows)',
  data.includes('export function rowsFromPayload')
  && data.includes('export function groupRows')
  && data.includes('animationOnly ? t.isAnim : !t.isAnim')
  && read('apps/web/features/catalog/MoviesView.jsx')
    .includes('const keepMovies = (t) => !t.isAnim && !t.isSeries')
  && read('apps/web/features/catalog/AnimationView.jsx')
    .includes('const keepAnimation = (t) => t.isAnim'));

/* Real normTitle: detail grid fields arrive from Add Content data. */
const titleSrc = read('apps/web/lib/utils/title.js')
  .replace(/^import .*$/m, 'const itemsOf = (d, ks) => { for (const k of ks) if (Array.isArray(d?.[k])) return d[k]; return null; };')
  .replace(/^export /gm, '');
const T = new Function(`${titleSrc}\nreturn { normTitle };`)();
const past = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
const t = T.normTitle({
  id: 7, title: 'Grid Film', type: 'movie', status: 'published',
  release_date: past, poster_url: 'https://img.example.com/p.jpg',
  backdrop_url: 'https://img.example.com/b.jpg',
  genres: ['Action'], languages: ['Korean'], dub_languages: ['Bangla'],
  ott_platforms: ['Netflix'], qualities: ['720p', '1080p'],
  subtitles: ['Bangla', 'English'], industry: 'Korean',
  cast_members: [{ name: 'A Star', character: 'Hero', profile_path: '/a.jpg' }],
  screenshots: ['/s1.jpg'],
});
check('normTitle: poster/genres/language/dub/OTT/quality/subtitles/industry/cast photo/screenshots',
  t.poster.includes('p.jpg') && t.genres[0] === 'Action'
  && t.languages[0] === 'Korean' && t.dubLanguages[0] === 'Bangla'
  && t.ottPlatforms[0] === 'Netflix' && t.qualities.length === 2
  && t.subtitles.length === 2 && t.industry === 'Korean'
  && t.cast[0].photo.includes('a.jpg') && t.screenshots.length === 1
  && t.isAnim === false);

/* New badge (owner audit): only a title at most 30 days old.
   A recent published_at (catalog rebuild) or an explicit
   is_new flag must never badge an old film. */
const now = Date.now();
const iso = (daysAgo) => new Date(now - daysAgo * 86400000).toISOString();
const oldFilm = T.normTitle({ id: 11, title: 'Old', type: 'movie',
  status: 'published', release_date: '2024-05-01',
  published_at: iso(2), is_new: true });
const freshFilm = T.normTitle({ id: 12, title: 'Fresh', type: 'movie',
  status: 'published', release_date: iso(10).slice(0, 10),
  published_at: iso(10) });
const monthOld = T.normTitle({ id: 13, title: 'Month', type: 'movie',
  status: 'published', release_date: iso(31).slice(0, 10),
  published_at: iso(1) });
check('New badge: old title never New, <=30d title New, 31d not New',
  oldFilm.isNew === false && freshFilm.isNew === true
  && monthOld.isNew === false);
const tvCss = read('apps/web/app/globals.css');
check('Detail overlap fix: banner content right of poster (desktop), no mobile overlap, permanent poster box',
  tvCss.includes('+ 252px')
  && tvCss.includes('.detail-poster-col{margin-top:18px}')
  && tvCss.includes('.detail-poster-box{width:220px;aspect-ratio:2/3')
  && read('apps/web/features/title/TitleView.jsx')
    .includes('className="detail-poster-box"'));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
