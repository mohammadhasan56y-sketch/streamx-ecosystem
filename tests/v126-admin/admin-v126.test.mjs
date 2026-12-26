// v1.0.26 admin: user authentication removed from the admin panel.
// Users / Premium & Coin / Ads-Income / Comments / App /
// Announcements sections are deleted (not hidden); Dashboard keeps
// Online now / Plays today / Total titles; Requests are anonymous;
// admin login + Security stay; full-cover layout stays.
// Run: node --test tests/v126-admin/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const read = rel => readFileSync(path.join(root, rel), 'utf8');
const has = rel => existsSync(path.join(root, rel));

const REMOVED = ['users', 'premium-coin', 'ads-income', 'comments',
  'app', 'announcements'];
const KEPT = ['dashboard', 'add-content', 'library', 'discover',
  'rows', 'requests', 'media-server', 'api-keys', 'auto-post',
  'site-seo', 'security', 'system-backup', 'login'];

const { visibleAlerts } = await import(
  path.join(root, 'apps/admin/lib/utils/alerts.js'));

test('removed sections: route folders really deleted, kept routes exist', () => {
  for (const r of REMOVED) {
    assert.ok(!has(`apps/admin/app/${r}`), `${r} route folder gone`);
  }
  for (const r of KEPT) {
    assert.ok(has(`apps/admin/app/${r}/page.jsx`), `${r} page stays`);
  }
  assert.ok(!has('apps/admin/features/people'), 'features/people gone');
  assert.ok(!has('apps/admin/components/ui/Stat.jsx'),
    'Stat (only used by removed pages) gone');
});

test('sidebar: exactly the kept sections, no removed hrefs/labels', () => {
  const nav = read('apps/admin/components/shell/nav.jsx');
  for (const label of ['Dashboard', 'Add Content', 'Library',
    'Discover', 'Rows', 'Requests', 'Media Server', 'API Keys',
    'Auto Post', 'Site / SEO', 'Security', 'System / Backup']) {
    assert.ok(nav.includes(`'${label}'`), `nav keeps ${label}`);
  }
  for (const r of REMOVED) {
    assert.ok(!nav.includes(`'/${r}'`), `nav has no /${r}`);
  }
  assert.ok(!/Users|Premium|Comments|Announcements|Ads \/ Income|'App'/
    .test(nav), 'no removed labels in nav');
});

test('no admin source links to a removed route', () => {
  const walk = dir => readdirSync(path.join(root, dir),
    { withFileTypes: true }).flatMap(e => e.isDirectory()
      ? (e.name === '.next' ? [] : walk(`${dir}/${e.name}`))
      : [`${dir}/${e.name}`]);
  const files = walk('apps/admin')
    .filter(f => /\.(jsx|js|css|md)$/.test(f)
      && !f.endsWith('preview.css') // locked preview stylesheet
      && !f.endsWith('lib/utils/alerts.js')); // the filter itself
  const linkRe = new RegExp(
    `(href=|push\\(|replace\\(|assign\\()\\s*["'\`]\\/(${REMOVED.join('|')})\\b`);
  for (const f of files) {
    assert.ok(!linkRe.test(read(f)), `${f}: no link to removed route`);
  }
});

test('dashboard: Online/Plays/Titles stats only, no user widgets', () => {
  const src = read('apps/admin/app/dashboard/page.jsx');
  for (const label of ['Total titles', 'Pending', 'Failed', 'Alerts']) {
    assert.ok(src.includes(label), `dashboard keeps ${label}`);
  }
  assert.ok(src.includes('grid g4'), '4-stat grid');
  assert.ok(!/s\.users|usersToday|I\.users/.test(src),
    'no user count widget');
  assert.ok(!/comments|premium|announcement/i.test(src),
    'no comment/premium/announcement widget or count merge');
  assert.ok(src.includes('/requests'), 'alerts link requests');
});

test('requests are anonymous; comment references gone', () => {
  const src = read('apps/admin/app/requests/page.jsx');
  assert.ok(src.includes("'Anonymous'"), 'anonymous fallback label');
  assert.ok(src.includes('r.name || r.requester_name'),
    'optional name shown when sent');
  assert.ok(src.includes('r.email || r.requester_email'),
    'optional email shown when sent');
  assert.ok(!/comment/i.test(src), 'no comment moderation card/link');
  assert.ok(!src.includes('name not sent'), 'no "name not sent" wording');
});

test('bell filter: removed-section alerts never badge or link', () => {
  const kept = visibleAlerts([
    { title: 'New request', href: '/requests' },
    { title: 'Source broken', href: '/library?tab=broken' },
    { title: 'API token expiring', href: '/api-keys' },
    { title: '3 comments to review', href: '/comments' },
    { title: 'Premium payment pending', href: '/premium-coin' },
    { title: 'Announcement expires', href: '/announcements' },
    { title: 'New user registered', href: '/users' },
    { kind: 'comment', title: 'Held for review' },
    { kind: 'coin', title: 'Coin adjustment' },
    { title: 'Ads income report ready' },
    null, 'junk',
  ]);
  assert.deepEqual(kept.map(a => a.title),
    ['New request', 'Source broken', 'API token expiring']);
  assert.deepEqual(visibleAlerts(undefined), []);
  const shell = read('apps/admin/components/shell/AdminShell.jsx');
  assert.ok(shell.includes('visibleAlerts(dash && dash.alerts)'),
    'shell filters before counting the bell badge');
});

test('search palette searches titles only', () => {
  const src = read('apps/admin/components/shell/SearchPopup.jsx');
  assert.ok(src.includes('Title or SX ID'), 'title/SX-ID search');
  assert.ok(!/users|comments|premium|announcements/i.test(src),
    'no user-section results in search');
});

test('media server download settings: no premium/signed-in/app gate', () => {
  const src = read('apps/admin/app/media-server/page.jsx');
  assert.ok(!/premium|signed-in|Who can download|App download/i.test(src),
    'download gate options gone');
  assert.ok(!src.includes('download-settings'),
    'download settings UI removed in preview-2 clean Media Server');
});

test('security + admin login stay; audit has no Users filter', () => {
  const src = read('apps/admin/features/system/security/SecurityPage.jsx');
  assert.ok(src.includes(
    "const AUDIT_FILTERS = ['All', 'Content', 'Settings', 'Security']"),
    'audit filters without Users');
  assert.ok(src.includes('Passkeys') && src.includes('Login Activity'),
    'admin security tabs stay');
  const shell = read('apps/admin/components/shell/AdminShell.jsx');
  assert.ok(shell.includes("router.replace('/login')"),
    'admin auth gate stays');
  assert.ok(shell.includes('content content-wide'),
    'full-cover layout stays');
});

test('system/backup test-data cleanup: titles + requests only', () => {
  const src = read('apps/admin/app/system-backup/page.jsx');
  assert.ok(!src.includes('Remove test data'),
    'test-data UI removed in preview-2 clean Backup');
  assert.ok(!/Test users|Test comments/.test(src),
    'no test users/comments options');
});

test('dead icons and premium CSS removed', () => {
  const icons = read('apps/admin/components/ui/icons.jsx');
  for (const k of ['users', 'coin', 'comment', 'mega', 'ads', 'phone']) {
    assert.ok(!new RegExp(`^  ${k}:`, 'm').test(icons),
      `icon ${k} gone`);
  }
  const globals = read('apps/admin/app/globals.css');
  assert.ok(!globals.includes('sx-premium'), 'premium CSS gone');
  assert.ok(globals.includes('.content.content-wide'),
    'full-cover rules stay');
  assert.ok(globals.includes('.grid.g3.stats'),
    '3-stat mobile grid rule present');
});
