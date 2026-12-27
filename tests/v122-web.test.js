// v1.0.22 public web audit fixes + owner mobile corrections.
// Run: node tests/v122-web.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

/* Real title logic with its one import stubbed. */
const titleSrc = read('apps/web/lib/utils/title.js')
  .replace(/^import .*$/m, 'const itemsOf = (d, ks) => { for (const k of ks) if (Array.isArray(d?.[k])) return d[k]; return null; };')
  .replace(/^export /gm, '');
const T = new Function(`${titleSrc}
  return { normTitle, normList, prettyLabel, rowTitleGuess, episodeName };`)();
const past = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

const broken = T.normTitle({ id: 1, title: 'B', status: 'published',
  effective_status: 'broken', has_source: false, release_date: past });
check('broken title not playable, not coming soon',
  broken.status === 'broken' && !broken.playable && !broken.comingSoon);
check('public normList drops broken and manual Adult titles',
  T.normList({ items: [{ id: 1, title: 'B', status: 'broken' },
    { id: 2, title: 'Ok', status: 'published', release_date: past },
    { id: 3, title: 'A', status: 'published', release_date: past,
      adult: true }] },
    ['items']).length === 1);
const fut = T.normTitle({ id: 3, title: 'F', status: 'published',
  release_date: future, has_source: true, rating: 9 });
check('future title Upcoming, never playable',
  fut.unreleased && fut.comingSoon && !fut.playable);
const meta = T.normTitle({ id: 4, title: 'M', status: 'published',
  release_date: past, has_source: true, match_pct: 0.92, rating: 85,
  genres: ['sci-fi', 'bangla-natok'], poster_path: '/p.jpg',
  backdrop_path: '/b.jpg', is_new: false,
  published_at: new Date().toISOString() });
check('rating 85 = 8.5, no personal match/list/like/progress fields',
  meta.rating === 8.5 && !('matchPct' in meta) && !('inMyList' in meta)
  && !('liked' in meta) && !('progress' in meta));
check('genre slugs shown as names',
  JSON.stringify(meta.genres) === '["Sci-Fi","Bangla Natok"]');
check('poster/backdrop path aliases render',
  meta.poster.includes('/p.jpg') && meta.backdrop.includes('/b.jpg'));
check('explicit is_new false wins over publish date', meta.isNew === false);
const oldImport = T.normTitle({ id: 5, title: 'Old', status: 'published',
  release_date: past, has_source: true,
  created_at: new Date().toISOString() });
check('created_at alone never makes New', oldImport.isNew === false);
check('row slug pretty name',
  T.rowTitleGuess('korean-bangla-dub') === 'Korean Bangla Dub'
  && T.rowTitleGuess('top-10-bangladesh') === 'Top 10 Bangladesh'
  && T.prettyLabel('Action') === 'Action');
check('episode real name beats generic placeholder',
  T.episodeName({ title: 'Episode 3', name: 'The Return' }, 3) === 'The Return'
  && T.episodeName({}, 2) === 'Episode 2');
const cast = T.normTitle({ id: 6, title: 'C', status: 'published',
  release_date: past,
  cast: [{ name: 'Lead' }, { name: 'Second' }],
  cast_members: [{ name: 'Second', profile_path: '/s.jpg' },
    { name: 'Lead', profile_path: '/l.jpg' }] });
check('cast order kept, photos merged',
  cast.cast[0].name === 'Lead' && cast.cast[0].photo.includes('/l.jpg')
  && cast.cast[1].name === 'Second');

const home = read('apps/web/features/catalog/HomeView.jsx');
check('home paints hero+rows before catalog fallback',
  home.includes('paint hero+rows the'));
check('home personal rows are browser-only, no account/announcements/Adult row',
  /buildPersonalRows\(pool, personal\)/.test(home)
  && !/personalFromPayload|personalizedHero|Announcements|adultItems|useAdultGate|\/user\//.test(home)
  && home.includes('buildTop10(pool)'));
const card = read('apps/web/components/catalog/Card.jsx');
check('card art fallback chain, no blank poster',
  card.includes('artFail') && card.includes('fallbackSrc'));
check('portrait card, no hover-expand portal (owner v1.0.30)',
  !card.includes('createPortal') && card.includes('width={342} height={513}'));
check('card has no my-list/like/match/progress actions',
  !/toggleMyList|toggleLike|sx-mylist|sx-like|matchPct|% watched/.test(card));
const shell = read('apps/web/components/shell/Shell.jsx');
check('shell has no bell/avatar/sign-in/account/premium/coins',
  !/signin-btn|nav-ava|notif-panel|profile-panel|href="\/(account|premium|coins|my-list|login|profiles)"/.test(shell)
  && shell.includes('Request Title') && shell.includes('footer-tg'));
const footer = shell.slice(shell.indexOf('site-footer'), shell.indexOf('bottomNav'));
check('footer short: no My List/Account/Sign In/Register/Subscribe',
  !/My List|Account|Sign In|Create Account|Subscribe|Earn Coins|Watch History/.test(footer)
  && footer.includes('Request Title') && footer.includes('Telegram'));
const player = read('apps/web/components/player/Player.jsx');
check('player no our title, audio listing default with codes',
  !player.includes('<h3>{title.title}</h3>')
  && player.includes("bangla: 'bn'") && player.includes('audioOptions[0]'));
const titleView = read('apps/web/features/title/TitleView.jsx');
check('poster Play waits for full payload then plays',
  titleView.includes('!state.partial') && titleView.includes('autoPlayed'));
check('detail episode name + upcoming related no rating',
  titleView.includes('episodeName(ep, num)')
  && titleView.includes("chip soon\">Upcoming</span>"));
const search = read('apps/web/features/search/SearchView.jsx');
check('search instant local + stale guard + 120ms debounce',
  search.includes('poolRef') && search.includes('seqRef.current !== seq')
  && search.includes('q ? 120 : 0'));
const css = read('apps/web/app/globals.css');
check('mobile detail/poster/trailer smaller, bottom nav placed',
  css.includes('.detail-facts .poster-thumb{width:112px')
  && css.includes('trailer-frame{width:min(100%')
  && css.includes('#bottomNav{bottom:calc(10px')
  && css.includes('.detail-hero{aspect-ratio:16/9;min-height:0'));
check('skeleton portrait exact on PC + mobile (owner v1.0.30)',
  !css.includes('.rows .skl-poster{aspect-ratio:16/9}')
  && css.includes('.card .poster{aspect-ratio:2/3}'));
check('player back arrow half inch lower',
  css.includes('.player-top{padding-top:calc(68px'));

/* ---- v1.0.26: no login/signup/coin/profile/history ---- */
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
for (const gone of [
  'apps/web/app/login', 'apps/web/app/account', 'apps/web/app/profiles',
  'apps/web/app/my-list', 'apps/web/app/premium', 'apps/web/app/coins',
  'apps/web/app/adult', 'apps/web/app/refund',
  'apps/web/features/auth', 'apps/web/features/account',
  'apps/web/features/my-list', 'apps/web/features/premium',
  'apps/web/features/catalog/AdultView.jsx',
  'apps/web/features/catalog/personal-rows.js',
  'apps/web/components/catalog/Announcements.jsx',
  'apps/web/components/ui/SignInPrompt.jsx',
  'apps/web/lib/auth',
]) check(`deleted: ${gone}`, !exists(gone));
const root = read('apps/web/app/page.jsx');
check('root / is home/catalog directly, no login gate',
  root.includes('HomeView') && root.includes('<Shell>')
  && !/LoginView|Sign in/i.test(root));
const homeRoute = read('apps/web/app/home/page.jsx');
check('/home only redirects to /',
  homeRoute.includes("redirect('/')") && !homeRoute.includes('HomeView'));
const manifest = JSON.parse(read('apps/web/public/manifest.webmanifest'));
check('PWA start_url is home (/) and shortcuts avoid /home',
  manifest.start_url === '/'
  && manifest.shortcuts.every((x) => x.url !== '/home'));
const footer2 = shell.slice(shell.indexOf('site-footer'), shell.indexOf('bottomNav'));
check('footer short list exact: Request/Help/Terms/Privacy/DMCA/Telegram',
  ['Request Title', 'Help', 'Terms', 'Privacy', 'DMCA', 'Telegram']
    .every((x) => footer2.includes(x))
  && footer2.includes('footer-tg') && footer2.includes('size={18}'));
check('footer Telegram pill CSS wins over muted footer-link rule',
  css.includes('.footer-links a.footer-tg{')
  && css.includes('color:#fff;font-weight:800'));
check('request popup works without login, optional contact sent',
  shell.includes('contact: contact.trim() || null')
  && shell.includes("apiSend('/public/requests'")
  && !/needSignIn|Sign in to request/.test(shell)
  && ['Title', 'Type', 'Release year', 'Quality you want', 'Your opinion']
    .every((x) => shell.includes(x)));
check('detail popup: no comment/like/my-list, Adult refused',
  !/comment|toggleLike|toggleMyList|Sign In to Comment/i.test(titleView)
  && titleView.includes('raw.adult === true'));
check('download option OFF in detail (owner v1.0.30), embed rule kept in data layer',
  !titleView.includes('downloadLinks')
  && read('apps/web/lib/utils/title.js').includes("kind.includes('embed')"));
const dl = T.normTitle({ id: 7, title: 'D', status: 'published',
  release_date: past, downloadable: true,
  downloads: [{ url: 'https://cdn.example.com/a.mp4', quality: '720p' },
    { url: 'https://embed.example.com/x', type: 'embed' }] });
const dlOff = T.normTitle({ id: 8, title: 'E', status: 'published',
  release_date: past, download_url: 'https://cdn.example.com/b.mp4' });
check('downloadLinks: flagged manual link kept, embed + unflagged dropped',
  dl.downloadLinks.length === 1
  && dl.downloadLinks[0].label === '720p'
  && dlOff.downloadLinks.length === 0);
const catalogData = read('apps/web/features/catalog/catalog-data.js');
check('rows: personal rows dropped, Top 10 from real views only',
  catalogData.includes('PERSONAL_ROW_SLUG.test(r.slug')
  && catalogData.includes('export function buildTop10')
  && !/slidesOf|adult_allowed|withProfile/.test(catalogData));
const sitemap = read('apps/web/app/sitemap.js');
check('sitemap: root priority 1, no premium/coins, Adult skipped',
  sitemap.includes("['/', '/movies'")
  && !sitemap.includes('/premium') && !sitemap.includes('/coins')
  && sitemap.includes('t.adult === true'));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
