// Admin auth-state cache: once /v1/auth/status confirms a session, page
// navigation must not flash the "Checking sign-in…" screen again —
// Facebook-style: the shell renders instantly from the hint, the
// server re-verifies in the background, and only a REAL logged-out
// answer sends the owner to /login. Module cache survives client
// navigation; localStorage survives reload AND a brand-new tab
// (sessionStorage did not — that was the new-tab "Checking your
// admin login" screen). The hint never grants access by itself:
// every API call still needs the real session cookie, and a failed
// verify clears the hint. Only the username is stored, no secret.
const KEY = 'sx_admin_auth';
const HINT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // stale hint = re-check screen
let memory = null; // { username } once confirmed this page-load
let verified = false; // server re-check done this page-load

function storage() {
  try { return typeof window !== 'undefined' ? window.localStorage : null; }
  catch { return null; }
}
function sessionStore() {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; }
  catch { return null; }
}

export function cachedAuth() {
  if (memory) return memory;
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.username === 'string'
        && (!parsed.at || Date.now() - parsed.at < HINT_MAX_AGE_MS)) {
      memory = { username: parsed.username };
      return memory;
    }
  } catch { /* corrupted cache: ignore */ }
  return null;
}

export function rememberAuth(username) {
  memory = { username: username || 'Owner' };
  verified = true;
  const s = storage();
  if (s) { try { s.setItem(KEY, JSON.stringify({ ...memory, at: Date.now() })); } catch { /* full/blocked */ } }
  return memory;
}

export function forgetAuth() {
  memory = null;
  verified = false;
  const s = storage();
  if (s) { try { s.removeItem(KEY); } catch { /* ignore */ } }
  const ss = sessionStore(); // legacy sessionStorage hint from older builds
  if (ss) { try { ss.removeItem(KEY); } catch { /* ignore */ } }
}

// True once the server has confirmed the session in this page-load, so
// AdminShell mounts on later pages skip the status fetch entirely.
export function authVerified() { return verified; }

// Dashboard payload (nav counts + bell alerts) cached the same way, so
// it is fetched once per page-load instead of on every section click.
let dashCache = null;
let dashCacheAt = 0;
let dashPromise = null;
let dashFailedAt = 0;
export function cachedDashboard() { return dashCache; }
// Fetched once per page-load (shell counts/bell + dashboard page share
// it). No polling here — the dashboard page polls slowly by itself.
// A failed fetch is not retried on every page click (egress).
export function loadDashboard(apiGet, force = false) {
  if (!force && dashCache && Date.now() - dashCacheAt < 120000) return Promise.resolve(dashCache);
  if (!force && dashFailedAt && Date.now() - dashFailedAt < 60000) return Promise.resolve(null);
  if (!dashPromise) {
    dashPromise = apiGet('/admin/dashboard').then((d) => {
      if (d) { dashCache = d; dashCacheAt = Date.now(); } else dashFailedAt = Date.now();
      dashPromise = null;
      return d;
    });
  }
  return dashPromise;
}
export function clearDashboardCache() {
  dashCache = null; dashCacheAt = 0; dashPromise = null; dashFailedAt = 0;
}
// Dashboard page's own (slow) poll refreshes the shared cache so the
// shell nav counts/bell stay current without a second fetch.
export function setCachedDashboard(d) {
  if (!d) return;
  dashCache = d; dashCacheAt = Date.now();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sx-dashboard-updated'));
  }
}
