// v1.0.53 owner: prototype অনুযায়ী admin build — Discover
// OMDb + Movies/Series/Animation, Add API popup সব provider,
// Library সব tab, white/black theme ঠিক, feature সব থাকবে।
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');

test('discover: TMDB + OMDb tabs and type filter', () => {
  const d = read('apps/admin/app/discover/page.jsx');
  assert.match(d, /\['tmdb', 'Discover TMDB'\], \['omdb', 'Discover OMDb'\]/);
  assert.match(d, /source=\$\{activePhase\}/);
  for (const label of ['All', 'Movies', 'Series', 'Animation'])
    assert.ok(d.includes(`'${label}'`), label);
  assert.match(d, /typeFilter/);
  assert.match(d, /Import to Draft/);
  assert.match(d, /Fill missing/);
});

test('api keys: Add API popup with every named provider', () => {
  const page = read('apps/admin/app/api-keys/page.jsx');
  assert.match(page, /setPopup\('add'\)/);
  assert.match(page, /<Modal title="Add API"/);
  const cat = read('apps/admin/features/api-keys/providers.js');
  for (const id of ['tmdb', 'omdb', 'opensubtitles', 'telegram_public',
    'telegram_admin', 'sentry', 'mux', 'r2', 'bunny',
    'cloudflare_stream', 'resend', 'facebook'])
    assert.ok(cat.includes(`'${id}'`), id);
  const check = read('apps/api/src/services/media/providerCheck.js');
  for (const fn of ['checkFacebook', 'checkSentry', 'checkMux',
    'checkResend', 'checkOpenSubtitles', 'checkCloudflareStream'])
    assert.ok(check.includes(fn), fn);
  const post = read('apps/api/src/services/autopost/autoPost.js');
  assert.match(post, /sendFacebook/);
});

test('library: every tab kept', () => {
  const tabs = read('apps/admin/features/content/library/library-tabs.js');
  for (const id of ['all', 'movies', 'series', 'animation', 'draft',
    'processing', 'failed', 'broken', 'missing', 'upcoming', 'trash'])
    assert.ok(tabs.includes(`'${id}'`), id);
});

test('white theme: no navy island, tabs readable', () => {
  const t = read('apps/admin/app/theme.css');
  assert.match(t, /html\[data-theme="white"\] \.sxac-shotpanel\{/);
  assert.match(t, /html\[data-theme="white"\] \.sxac-shotpanel select\.inp option/);
  assert.match(t, /html\[data-theme="white"\] \.tabs a\.on,html\[data-theme="white"\] \.lib-tabs a\.on\{\s*background:var\(--selected-bg\);color:var\(--selected-text\)\}/);
  assert.match(t, /html\[data-theme="white"\] \.pagetabs button\{color:var\(--muted\)\}/);
});

test('dashboard: no duplicate LIVE pill; version 1.0.53', () => {
  const d = read('apps/admin/app/dashboard/page.jsx');
  assert.doesNotMatch(d, /livepill/);
  assert.equal(JSON.parse(read('package.json')).version, '1.0.53');
  assert.equal(JSON.parse(read('apps/admin/package.json')).version, '1.0.53');
});
