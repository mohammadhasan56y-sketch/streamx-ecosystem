import { normalizeApiBase } from '@streamx/api-client';
// StreamX admin API client — the only place admin code talks to apps/api.
// No DB/provider secrets here; NEXT_PUBLIC_API_URL is public-safe only.
const API = normalizeApiBase(process.env.NEXT_PUBLIC_API_URL);
export const API_BASE = API;

// Detailed GET: {ok, data} or {ok:false, status, error}. useResource
// uses this so a real failure can be told apart from "still loading"
// and from a genuinely empty list.
export async function apiGetResult(path) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null;
  try {
    const r = await fetch(`${API}/v1${path}`, { credentials: 'include', cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined });
    let data = null;
    try { data = await r.json(); } catch { /* non-JSON */ }
    if (!r.ok) {
      return { ok: false, status: r.status, data,
        error: (data && (data.error || data.note))
          || (r.status === 401 ? 'Session expired — sign in again'
            : `API error ${r.status}`) };
    }
    return { ok: true, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null,
      error: e && e.name === 'AbortError'
        ? 'API took too long — check the API deployment, then Retry'
        : 'API unreachable — check the API deployment / connection' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Returns parsed JSON, or null when the API is unreachable / errored.
// Callers render honest empty states on null — never sample data.
export async function apiGet(path) {
  const r = await apiGetResult(path);
  return r.ok ? r.data : null;
}

// Returns {ok, data} or {ok:false, status, error, data} — errors are
// shown, never swallowed. Every send has a hard timeout (default
// 30s; Publish passes 90s): a hung request must end in a clear
// error the owner can act on, never a spinner that spins forever
// with nothing happening. A timeout is reported honestly — the
// server may still finish the save, so the message tells the owner
// to check before retrying (no duplicate publish).
export async function apiSend(path, method = 'POST', body, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 30000;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl && timeoutMs > 0
    ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const r = await fetch(`${API}/v1${path}`, {
      method, credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined,
    });
    let data = null;
    try { data = await r.json(); } catch { /* non-JSON */ }
    if (!r.ok) {
      const detail = data && (data.error || data.note
        || (Array.isArray(data.errors) ? data.errors.join('; ') : null)
        || (data.fields ? Object.entries(data.fields)
          .map(([k, v]) => `${k}: ${v}`).join('; ') : null));
      return { ok: false, status: r.status, data,
        error: detail || (r.status === 401
          ? 'Session expired — sign in again'
          : r.status >= 500
            ? `Server error (${r.status}) — nothing was saved. Try again; if it repeats, check the API deployment logs.`
            : `API error ${r.status} — nothing was saved`) };
    }
    return { ok: true, status: r.status, data };
  } catch (e) {
    if (e && e.name === 'AbortError') {
      return { ok: false, status: 0, timeout: true,
        error: `No answer from the server in ${Math.round(timeoutMs / 1000)}s — it may still be saving. Check Library first; only retry if the title is not there (avoids a duplicate).` };
    }
    return { ok: false, status: 0,
      error: 'API unreachable — check the API deployment / connection. Nothing was saved.' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Real file download (backup JSON): fetch with the session cookie,
// then save the blob. Returns {ok} or {ok:false,error} — the UI must
// never claim "download started" when no file was produced.
export async function apiDownload(path, fallbackName = 'download.json') {
  try {
    const r = await fetch(`${API}/v1${path}`, { credentials: 'include', cache: 'no-store' });
    if (!r.ok) {
      let data = null;
      try { data = await r.json(); } catch { /* non-JSON */ }
      return { ok: false, status: r.status,
        error: (data && data.error) || `Download failed (API ${r.status})` };
    }
    const blob = await r.blob();
    const cd = r.headers.get('content-disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/i);
    const name = m ? m[1] : fallbackName;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true, name, size: blob.size };
  } catch { return { ok: false, error: 'API unreachable — download did not happen' }; }
}

/* itemsOf lives in @streamx/api-client (shared with web). */
export { itemsOf } from '@streamx/api-client';
