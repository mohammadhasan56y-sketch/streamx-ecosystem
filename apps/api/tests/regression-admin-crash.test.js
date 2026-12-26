// Regression: admin "This page could not load" on every page
// except Dashboard + admin must work before migration SQL runs.
//
// 1. apps/admin useResource: `watchdogTimer` was declared INSIDE
//    onFocus but assigned in the cache-miss branch and cleared in
//    cleanup — strict-mode ReferenceError on every cache-miss
//    mount. Dashboard never calls useResource; every other admin
//    page does. This test EXECUTES the hook (stubbed React) on
//    the cache-miss, fresh-hit and focus paths, so any future
//    undeclared/scope bug there throws here, not live.
// 2. SQL-not-run fallback: DB without titles.trashed_at
//    (v1.0.13) — Library counts, title status PUT, trash and
//    restore must all succeed, not 500.
// Run: node apps/api/tests/regression-admin-crash.test.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..', '..');
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.PROVIDER_KEYS_ENCRYPTION_KEY = 'e'.repeat(64);
process.env.ADMIN_ORIGIN = 'https://streamx-admin-testing.vercel.app';
process.env.WEB_ORIGIN = 'https://streamx-web-testing.vercel.app';
process.env.NODE_ENV = 'production';
delete process.env.TMDB_API_KEY;
delete process.env.OMDB_API_KEY;

let pass = 0, fail = 0;
const ck = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : extra);
};
const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(e));

/* ------------------------------------------------ useResource exec */
function loadUseResource(apiGetResult) {
  let src = fs.readFileSync(path.join(ROOT,
    'apps/admin/components/ui/useResource.js'), 'utf8');
  src = src
    .replace(/^'use client';/m, '')
    .replace(/^import .*$/gm, '')
    .replace(/^export function/gm, 'function');
  const effects = [];
  const listeners = {};
  const deps = {
    useEffect: (fn) => effects.push(fn),
    useState: (init) => [typeof init === 'function' ? init() : init,
      () => {}],
    useCallback: (fn) => fn,
    useRef: (v) => ({ current: v }),
    apiGetResult,
    itemsOf: (d) => d?.items ?? [],
    window: {
      addEventListener: (t, fn) => { listeners[t] = fn; },
      removeEventListener: () => {},
      dispatchEvent: () => {},
    },
    document: { hidden: false, addEventListener: () => {},
      removeEventListener: () => {} },
    CustomEvent: class { constructor(type, opts) {
      this.type = type; this.detail = opts?.detail; } },
  };
  // 'use strict' = ES-module semantics: undeclared assignment or
  // read throws ReferenceError, exactly like the live crash.
  const factory = new Function('deps', `'use strict';
    const { useEffect, useState, useCallback, useRef, apiGetResult,
      itemsOf, window, document, CustomEvent } = deps;
    ${src}
    return { useResource, invalidateResource };`);
  return { ...factory(deps), effects, listeners };
}

async function hookChecks() {
  let resolveFetch;
  const pending = new Promise((r) => { resolveFetch = r; });
  const h = loadUseResource(() => pending);

  // Cache-miss mount: the exact live crash path.
  let cleanup;
  try {
    h.useResource('titles', '?per_page=100');
    cleanup = h.effects.pop()();
    ck('useResource cache-miss mount does not throw', true);
  } catch (e) {
    ck('useResource cache-miss mount does not throw', false,
      `${e.name}: ${e.message}`);
  }
  try {
    cleanup?.();
    ck('useResource cache-miss cleanup does not throw', true);
  } catch (e) {
    ck('useResource cache-miss cleanup does not throw', false,
      `${e.name}: ${e.message}`);
  }

  // Fetch resolves -> cache populated -> fresh-hit mount + focus.
  resolveFetch({ ok: true, data: { items: [{ id: 1 }] } });
  await new Promise((r) => setTimeout(r, 10));
  try {
    const out = h.useResource('titles', '?per_page=100');
    const c2 = h.effects.pop()();
    h.listeners.focus?.();
    c2?.();
    ck('useResource fresh-hit mount/focus/cleanup ok',
      out.data?.items?.length === 1);
  } catch (e) {
    ck('useResource fresh-hit mount/focus/cleanup ok', false,
      `${e.name}: ${e.message}`);
  }

  // Failed first load: the .then handler clears the watchdog.
  const h2 = loadUseResource(async () =>
    ({ ok: false, error: 'boom' }));
  try {
    h2.useResource('users', '');
    const c3 = h2.effects.pop()();
    await new Promise((r) => setTimeout(r, 10));
    c3?.();
    ck('useResource failed first load does not throw',
      unhandled.length === 0,
      unhandled.map((e) => e.message).join('; '));
  } catch (e) {
    ck('useResource failed first load does not throw', false,
      `${e.name}: ${e.message}`);
  }
}

/* ------------------------------------------- SQL-not-run fallback */
async function apiChecks() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  await db.exec(fs.readFileSync(path.join(ROOT,
    'db/fresh-database.sql'), 'utf8')
    .replace(/CREATE EXTENSION[^;]+;/, ''));
  // Simulate a live DB where v1.0.13 SQL never ran.
  await db.exec(`ALTER TABLE titles DROP COLUMN trashed_at;`);
  class FakePool {
    on() {}
    async query(text, params) {
      const r = await db.query(text, params || []);
      return { rows: r.rows, rowCount: r.affectedRows };
    }
  }
  const pgPath = require.resolve('pg',
    { paths: [path.join(ROOT, 'apps/api')] });
  require.cache[pgPath] = { exports: { Pool: FakePool } };
  const app = require(path.join(ROOT, 'apps/api/src/app.js'));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const H = { 'content-type': 'application/json',
    origin: 'https://streamx-admin-testing.vercel.app',
    'x-forwarded-proto': 'https' };
  const call = async (method, p, body, cookie) => {
    const r = await fetch(base + p, { method,
      headers: { ...H, ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch { /* xml */ }
    return { status: r.status, data: d, headers: r.headers };
  };

  let r = await call('POST', '/v1/auth/setup',
    { username: 'owner', password: 'test-password-123' });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  ck('setup', r.status === 201, `status ${r.status}`);

  // Library counts without trashed_at (catalogCounts 42703 retry).
  const seeded = (await db.query(
    `INSERT INTO titles (type,title,slug,status)
     VALUES ('movie','Fallback Film','fallback-film','draft')
     RETURNING id`)).rows[0];
  r = await call('GET', '/v1/admin/titles', null, cookie);
  ck('library + counts load before v1.0.13 SQL',
    r.status === 200 && r.data.counts?.total >= 1
      && r.data.counts?.trash_expired === 0,
    `status ${r.status} ${JSON.stringify(r.data?.counts)}`);
  r = await call('GET', '/v1/admin/dashboard', null, cookie);
  ck('dashboard loads before migration SQL', r.status === 200,
    `status ${r.status}`);

  // Status PUT: trashed_at gate + no duplicate-column assignment.
  r = await call('PUT', `/v1/admin/titles/${seeded.id}`,
    { status: 'draft' }, cookie);
  ck('title status PUT works before v1.0.13 SQL',
    r.status === 200, `status ${r.status} ${JSON.stringify(r.data)}`);

  // Trash + restore without the stamp column.
  r = await call('DELETE', `/v1/admin/titles/${seeded.id}`,
    null, cookie);
  ck('move to Trash works before v1.0.13 SQL',
    r.status === 200 && r.data.trashed === true,
    `status ${r.status} ${JSON.stringify(r.data)}`);
  r = await call('POST', `/v1/admin/titles/${seeded.id}/restore`,
    {}, cookie);
  ck('restore from Trash works before v1.0.13 SQL',
    r.status === 200, `status ${r.status} ${JSON.stringify(r.data)}`);

  srv.close();
  await db.close();
}

(async () => {
  await hookChecks();
  await apiChecks();
  console.log(`\n${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
