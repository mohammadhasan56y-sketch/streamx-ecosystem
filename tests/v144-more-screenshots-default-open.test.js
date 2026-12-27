// v1.0.49 owner: Add Content "More — screenshots, collection,
// quality" section is default ON (open on entry, screenshots /
// search names visible without a click); owner can collapse /
// expand anytime. Controlled state so typing in the form
// (re-render) never reopens a collapsed section.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const card = read(
  'apps/admin/features/content/add-content/DetailsCard.jsx');

test('version 1.0.50 everywhere', () => {
  for (const p of ['package.json', 'apps/web/package.json',
      'apps/admin/package.json', 'apps/api/package.json',
      'apps/worker/package.json'])
    assert.equal(JSON.parse(read(p)).version, '1.0.53', p);
});

test('more-screenshots section defaults open', () => {
  assert.match(card, /useState\(true\)/);
  assert.match(card, /const \[moreOpen, setMoreOpen\] = useState\(true\)/);
  assert.match(card, /<details[^>]*open=\{moreOpen\}/);
});

test('owner can collapse and expand it', () => {
  assert.match(card,
    /onToggle=\{e => setMoreOpen\(e\.currentTarget\.open\)\}/);
  assert.match(card, /More — screenshots, collection, quality/);
});

test('screenshots and search names live inside the section', () => {
  const start = card.indexOf('<details');
  const end = card.indexOf('</details>');
  const section = card.slice(start, end);
  assert.match(section, /Screenshot links/);
  assert.match(section, /Search names/);
  assert.match(section, /Screenshot link/);
});
