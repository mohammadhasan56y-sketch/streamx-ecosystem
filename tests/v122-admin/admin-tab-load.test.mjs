// v1.0.22 admin LOAD/TAB fixes — dedicated tab URLs + instant
// tab load/cache + skeleton-never-stuck wiring tests.
// Run: node --test tests/v122-admin/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const page = name => read(`apps/admin/app/${name}/page.jsx`);

const { tabFromParam, urlWithParams } = await import(
  path.join(root, 'apps/admin/lib/utils/urlTab.js'));

test('tabFromParam: refresh/link tab wins, unknown falls back', () => {
  const ids = ['account', 'sessions', 'login', 'methods', 'audit'];
  assert.equal(tabFromParam('audit', ids, 'account'), 'audit');
  assert.equal(tabFromParam('login', ids, 'account'), 'login');
  assert.equal(tabFromParam(null, ids, 'account'), 'account');
  assert.equal(tabFromParam('bogus', ids, 'account'), 'account');
  assert.equal(tabFromParam('broken', ['all', 'broken']), 'broken');
});

test('urlWithParams: dedicated link, other params preserved', () => {
  // Every tab click writes its own link, first tab included.
  assert.equal(urlWithParams('/security', '', { tab: 'account' }),
    '/security?tab=account');
  assert.equal(urlWithParams('/security', 'tab=login&filter=failed',
    { tab: 'audit', filter: null }), '/security?tab=audit');
  assert.equal(urlWithParams('/rows', 'tab=home',
    { tab: 'animation', hero: 'animation' }),
    '/rows?tab=animation&hero=animation');
  assert.equal(urlWithParams('/rows', 'tab=home',
    { tab: 'series' }), '/rows?tab=series');
});

test('useResource: key change moves state (tab data cannot be dropped)', () => {
  const src = read('apps/admin/components/ui/useResource.js');
  // Root cause of "Broken/Draft data late, refresh ছাড়া আসে না":
  // state stayed on the old key, so every s.key===key guard
  // dropped the arriving tab data/watchdog/reload.
  assert.ok(src.includes('if (state.key !== key)'),
    'render-time key sync exists');
  assert.ok(src.includes('current = initialState(key)'),
    'new key shows its own cache/persisted payload instantly');
  assert.ok(src.includes("PERSIST_PREFIXES = ['titles', 'system', 'rows']"),
    'backup/rows survive refresh instantly; security not persisted');
  assert.ok(!src.includes("'security']") || src.includes('NOT persisted'),
    'security payload stays memory-only');
  assert.ok(src.includes('.catch(() => ({ ok: false'),
    'a rejected fetch ends the skeleton as an error');
  assert.ok(src.includes('watchdogTimer = setTimeout'),
    '12s watchdog still ends a hung first load');
});

test('Library: every tab prefetched (attention first) + hover, Edit stash', () => {
  const src = page('library');
  assert.ok(src.includes("['draft', 'processing', 'failed', 'broken']"),
    'Broken/Draft warm first');
  assert.ok(src.includes('onMouseEnter={() => prefetchResource'),
    'hover prefetches the tab');
  assert.ok(src.includes('onFocus={() => prefetchResource'),
    'keyboard focus prefetches the tab');
  assert.ok(src.includes("sessionStorage.setItem('sx-edit-item'"),
    'Edit click stashes basics for instant form');
  assert.ok(src.includes('/library/${') || src.includes('tabHref'),
    'library tabs are dedicated /library/<tab> links (v1.0.24)');
});

test('Security: all 5 pages are dedicated links, loading on every page', () => {
  // v1.0.27 owner: /security + /security/<page> dedicated links
  // (like Library), each loading only its own API section.
  const src = read('apps/admin/features/system/security/SecurityPage.jsx');
  for (const slug of ['account', 'sessions', 'login', 'methods', 'audit']) {
    assert.ok(src.includes(`['${slug}',`), `tab slug ${slug}`);
    assert.ok(src.includes(`tab === '${slug}'`), `renders ${slug}`);
  }
  for (const href of ['/security/sessions', '/security/login-activity',
      '/security/sign-in-methods', '/security/audit-log']) {
    assert.ok(src.includes(`'${href}'`), `dedicated link ${href}`);
    assert.ok(existsSync(path.join(root,
      `apps/admin/app${href}/page.jsx`)), `route file ${href}`);
  }
  assert.ok(src.includes('useResource(`security/${tab}`)'),
    'each page loads only its own section');
  assert.ok(src.includes("params.get('tab')") && src.includes('router.replace'),
    'old ?tab= link redirects to the dedicated page');
  assert.ok(src.includes('filterFromParam(params.get(\'filter\')'),
    'login/audit filter read from URL');
  assert.ok(!src.includes('const [tab, setTab] = useState'),
    'tab is not useState-only any more');
  assert.ok(src.includes('loadFailed ?') && src.includes('loading ?'),
    'skeleton/error gate covers every page, no false empty');
  assert.ok(src.includes('<Suspense fallback=') && src.includes('<Security tab={tab} />'),
    'Suspense boundary for useSearchParams');
});

test('Rows: tab+hero in URL, error ends group skeleton, not all-Off on load', () => {
  const src = page('rows');
  assert.ok(src.includes("tab: p.toLowerCase(), hero: p.toLowerCase()"),
    'page tab click writes tab+hero in one navigation');
  assert.ok(src.includes("updateUrl({ hero: p.toLowerCase() })"),
    'hero seg writes ?hero=');
  assert.ok(!src.includes('const [pageTab, setPageTab] = useState'),
    'page tab is not useState-only');
  assert.ok(src.includes('items === undefined && error'),
    'group cards show error, not a stuck skeleton');
  assert.ok(src.includes('if (rowState[name] === false)'),
    'unloaded row state is not Off');
  assert.ok(src.includes('<Rows />'), 'Suspense wrapper');
});

test('Auto-post/Discover tabs are dedicated URLs', () => {
  assert.ok(page('auto-post').includes(
    "useUrlTab(['telegram', 'facebook'])"), 'auto-post tab URL');
  assert.ok(page('discover').includes(
    "useUrlTab(['tmdb', 'omdb'])"), 'discover tab URL');
  for (const name of ['auto-post', 'discover']) {
    assert.ok(page(name).includes('<Suspense fallback='),
      `${name} Suspense boundary`);
  }
});

test('Edit: instant stash merge + honest error with Retry, type tab URL', () => {
  const src = page('add-content');
  assert.ok(src.includes("sessionStorage.getItem('sx-edit-item')"),
    'edit stash read');
  assert.ok(src.includes('apiGetResult(`/admin/titles/'),
    'edit load reports the real error');
  assert.ok(src.includes('setEditError(') && src.includes('setRetryKey'),
    'error + Retry, never a dead skeleton');
  assert.ok(src.includes('}, [retryKey]);'), 'Retry re-runs the load');
  assert.ok(src.includes('router.replace(`/add-content?type=${slug}`'),
    'type tab writes ?type= (refresh stays on the type)');
  assert.ok(src.includes("=== 'animation_series'"),
    'animation kind restored from URL on refresh');
});

test('Backup: unsaved interval pick survives background revalidate', () => {
  const src = page('system-backup');
  assert.ok(src.includes('data.backupInterval && !dirty'),
    'dirty guard on interval hydration');
});
