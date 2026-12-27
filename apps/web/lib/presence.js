import { API_BASE } from './api/client';

/* Presence heartbeat — feeds the admin "Online Now" count from the
   public site itself (everyone is a guest; no accounts).
 *
 * Assumed API contract:
 *   POST /v1/public/presence
 *   credentials: include (the client never sends a user id)
 *   body: { session_id, event: 'heartbeat' | 'leave', path }
 *   response: any 2xx; body ignored.
 *   Server keeps the session "online" for a short TTL (~60–90s)
 *   after the last heartbeat and counts distinct session_id values;
 *   a 'leave' removes it immediately.
 *
 * One session id per browser, kept in localStorage, shared by
 * every tab. Heartbeat immediately on load
 * and then every ~30s while the tab is visible. Tab hidden or
 * closing (pagehide) sends a 'leave' via sendBeacon; coming back to
 * a visible tab heartbeats again at once. If several tabs are open,
 * closing one sends 'leave' and the others re-register within one
 * heartbeat — the server TTL covers the gap.
 *
 * Singleton: route changes remount the shell, but the heartbeat,
 * listeners and session id must not restart or duplicate. */
const SESSION_KEY = 'sx_presence_session_id';
const HEARTBEAT_MS = 30000;

let started = false;
let sessionId = null;
let timer = null;
let pausedUntil = 0; // backoff when the endpoint is not there yet
let leaveSent = false;

function getSessionId() {
  if (sessionId) return sessionId;
  try {
    sessionId = window.localStorage.getItem(SESSION_KEY);
    if (!sessionId) {
      sessionId = (window.crypto && window.crypto.randomUUID)
        ? window.crypto.randomUUID()
        : `sx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(SESSION_KEY, sessionId);
    }
  } catch {
    // Private mode / storage blocked: a per-load id still counts once.
    sessionId = sessionId
      || `sx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  return sessionId;
}

function payload(event) {
  return JSON.stringify({
    session_id: getSessionId(),
    event,
    path: window.location.pathname,
  });
}

async function heartbeat() {
  if (document.hidden || Date.now() < pausedUntil) return;
  leaveSent = false;
  try {
    const r = await fetch(`${API_BASE}/v1/public/presence`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: payload('heartbeat'),
      keepalive: true,
    });
    // Endpoint not deployed yet: back off instead of spamming the
    // console/network every 30s, then retry on its own.
    if (r.status === 404 || r.status === 501) pausedUntil = Date.now() + 5 * 60000;
  } catch { /* offline / API down — next heartbeat retries */ }
}

function leave() {
  if (leaveSent) return; // hidden + pagehide can both fire on close
  leaveSent = true;
  const body = payload('leave');
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(`${API_BASE}/v1/public/presence`, blob)) return;
    }
  } catch { /* fall through to keepalive fetch */ }
  try {
    fetch(`${API_BASE}/v1/public/presence`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch { /* page is going away anyway */ }
}

export function startPresence() {
  if (started || typeof window === 'undefined') return;
  started = true;
  getSessionId();
  heartbeat();
  timer = window.setInterval(heartbeat, HEARTBEAT_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
    else heartbeat();
  });
  window.addEventListener('pagehide', leave);
  // Returning from the back/forward cache: count as online again.
  window.addEventListener('pageshow', (e) => { if (e.persisted) heartbeat(); });
}
