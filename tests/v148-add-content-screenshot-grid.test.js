// v1.0.49 owner screenshot: Add Content phase 1 navy design —
// search bar "Title, TMDB ID or link" + Get details pill, one
// navy panel, 4-column grid in screenshot order, Story/Cast/
// Screenshot links full width, Show in hero / Adult checkboxes,
// Home row select. Prior controls (cast slide, screenshot
// gallery default open, collection create) stay.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const card = read(
  'apps/admin/features/content/add-content/DetailsCard.jsx');
const search = read(
  'apps/admin/features/content/add-content/SearchCard.jsx');
const css = read('apps/admin/app/add-content/add-content.css');
const page = read('apps/admin/app/add-content/page.jsx');

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
      'apps/admin/package.json', 'apps/api/package.json',
      'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('search bar matches screenshot', () => {
  assert.match(search, /Title, TMDB ID or link/);
  assert.match(search, /Get details/);
  assert.match(search, /sxac-shotsearch/);
});

test('navy 4-column grid, screenshot field order', () => {
  assert.match(card, /sxac-shotpanel/);
  assert.match(card, /sxac-shotgrid/);
  const order = ['Title', 'Original title', 'Release date',
    'Age rating', 'Original language', 'Country',
    'OTT platforms', 'Dub languages', 'Audio languages',
    'Genres', 'TMDB ID', 'IMDb ID', 'TMDB rating',
    'Special category', 'Quality', 'Collection',
    // v1.0.53 prototype: Trailer/Poster/Banner link fields are
    // single-source in PosterCard, no longer duplicated here.
    'Story',
    'Cast', 'Screenshot links', 'Show in hero',
    'Adult (hide everywhere)', 'Home row'];
  let at = -1;
  for (const label of order) {
    const i = card.indexOf(label, at + 1);
    assert.ok(i > at, `${label} in order`);
    at = i;
  }
  assert.match(css, /\.sxac-shotgrid\{[^}]*repeat\(4/);
  assert.match(css, /\.sxac-shotpanel\{background:#101a33/);
  assert.match(css, /@media \(max-width:640px\)\{[^}]*\.sxac-shotgrid/);
});

test('hero/adult checkboxes and home row wired', () => {
  assert.match(card, /type="checkbox" checked=\{!!hero\}/);
  assert.match(card, /type="checkbox" checked=\{!!adult\}/);
  assert.match(card, /Auto: \$\{r\}/);
  assert.match(page, /hero=\{hero\} setHero=\{setHero\}/);
  assert.match(page, /adult=\{adult\} setAdult=\{setAdult\}/);
  assert.doesNotMatch(page, /<h3>Display<\/h3>/);
});

test('prior controls kept', () => {
  assert.match(card, /sxac-caststrip/);
  assert.match(card, /const \[moreOpen, setMoreOpen\] = useState\(true\)/);
  assert.match(card, /\+ New collection/);
  assert.match(card, /Search names/);
  assert.match(page, /<PosterCard/);
  assert.match(page, /<RowsCard/);
});
