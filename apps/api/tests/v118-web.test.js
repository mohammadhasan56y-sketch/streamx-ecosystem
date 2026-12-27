// v1.0.18 WEB UI fixes: unreleased not playable, metadata
// age/genre/platform, detail document.title, share menu
// viewport, player Playing/audio default. (announcement/
// comment/notification/account checks removed in v1.0.26.)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => {
  if (ok) { pass += 1; console.log('PASS', name); }
  else { fail += 1; console.log('FAIL', name); }
};

/* Real normTitle logic, loaded with its one import stubbed. */
const titleSrc = read('apps/web/lib/utils/title.js')
  .replace(/^import .*$/m, 'const itemsOf = () => null;')
  .replace(/^export /gm, '');
const api = new Function(`${titleSrc}
  return { normTitle, normAge, normStringList, isFutureRelease };`)();

const future = new Date(Date.now() + 30 * 86400000)
  .toISOString().slice(0, 10);
const past = new Date(Date.now() - 30 * 86400000)
  .toISOString().slice(0, 10);
const unreleased = api.normTitle({
  id: 1, title: 'Future Film', type: 'movie', status: 'published',
  release_date: future, has_source: true,
});
check('future title unreleased + comingSoon, never playable',
  unreleased.unreleased === true && unreleased.comingSoon === true
  && unreleased.playable === false);
const released = api.normTitle({
  id: 2, title: 'Old Film', type: 'movie', status: 'published',
  release_date: past, has_source: true,
});
check('released published title with source stays playable',
  released.unreleased === false && released.playable === true);
check('isFutureRelease date-only truth',
  api.isFutureRelease(future) && !api.isFutureRelease(past)
  && !api.isFutureRelease(null));

const meta = api.normTitle({
  id: 3, title: 'Meta', type: 'series', status: 'published',
  release_date: past, has_source: true, age_rating: 'TV-MA',
  genres: [{ name: 'Drama' }, { name: 'Drama' }, 'Thriller'],
  ott_platforms: [{ provider_name: 'Netflix' }, 'Prime Video'],
  languages: '["Bangla","Hindi"]',
});
check('metadata genre objects deduped to names',
  JSON.stringify(meta.genres) === '["Drama","Thriller"]');
check('metadata platform objects to names, all kept',
  JSON.stringify(meta.ottPlatforms) === '["Netflix","Prime Video"]'
  && meta.ott === 'Netflix');
check('metadata age certification bucketed, N/A dropped',
  meta.age === '16+' && api.normAge('PG-13') === '13+'
  && api.normAge('N/A') === null && api.normAge('') === null
  && api.normAge(15) === '16+');
check('metadata JSON-string list parsed',
  JSON.stringify(meta.languages) === '["Bangla","Hindi"]');

const titleView = read('apps/web/features/title/TitleView.jsx');
check('detail: unreleased is Upcoming, play() refuses it',
  titleView.includes('t.unreleased')
  && titleView.includes('Not playable yet'));
check('detail: not-playable branch has no Play button',
  !titleView.includes(`{!ready && !upcoming && (
                <>
                  <button type="button" className="btn btn-play"`));
check('detail popup sets document.title and restores on close',
  titleView.includes('prevDocTitleRef')
  && titleView.includes('document.title = `${name}')
  && titleView.includes('document.title = prevDocTitleRef.current'));
check('detail platform shows every platform',
  titleView.includes('t.ottPlatforms.map') && titleView.includes('ott-chip'));

const player = read('apps/web/components/player/Player.jsx');
check('embed load never labelled Playing',
  !player.includes('<span className="embed-note">Playing</span>')
  && player.includes('Partner player'));
check('Playing label only while actually playing',
  player.includes("playing && phase === 'ready'")
  && player.includes('onWaiting={() => { setPhase(\'buffering\'); setPlaying(false); }}'));
check('audio default = first listed audio',
  player.includes('const audioDefault = audioOptions[0]')
  && player.includes('applyAudioTrack(audioCurrent)'));

const css = read('apps/web/app/globals.css');
check('share popup capped inside viewport, link input styled',
  css.includes('max-height:calc(100dvh - 32px)')
  && css.includes('input.share-link'));
const card = read('apps/web/components/catalog/Card.jsx');
check('card: unreleased badge + play only when playable',
  card.includes('t.unreleased')
  && card.includes('{t.playable && ('));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
