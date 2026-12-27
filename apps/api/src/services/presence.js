'use strict';
// Live presence ("Online now") truth.
// A visitor is online only while their browser heartbeats: the public
// site POSTs /v1/public/presence every ~20s and a leave beacon on
// unload. Entries expire after TTL_SECONDS without a heartbeat, so a
// closed tab disappears within a minute — admin SESSION rows
// (15-minute last_seen windows) are never counted here. There
// are no public user accounts, so every heartbeat is anonymous.
//
// Storage: presence_sessions table when a DB is connected (survives
// restarts, shared across instances). Without a DB — or before the
// v1.0.8 migration has run — an in-memory map is used and the caller
// is told honestly via `storage: 'memory'` (counts reset on restart
// and are per-instance only).
const { hasDb, q } = require('../repositories/db');

const TTL_SECONDS = 60;
const memory = new Map(); // sessionId -> {page,at}
let lastPruneDb = 0;

let lastPruneMemory = 0;
function pruneMemory(now = Date.now(), force = false) {
  // Pruning is O(n): at most once per 5s, not per heartbeat.
  if (!force && now - lastPruneMemory < 5000) return;
  lastPruneMemory = now;
  for (const [id, v] of memory)
    if (now - v.at > TTL_SECONDS * 1000) memory.delete(id);
  // Hard cap: minted session ids must not grow memory forever.
  while (memory.size > 50000)
    memory.delete(memory.keys().next().value);
}
function memoryCounts() {
  pruneMemory(Date.now(), true);
  // No accounts: each tab/device session counts once.
  return { total: memory.size, storage: 'memory' };
}

async function heartbeat({ sessionId, page = null }) {
  memory.set(sessionId, { page, at: Date.now() });
  pruneMemory();
  if (!hasDb()) return { storage: 'memory' };
  try {
    await q(
      `INSERT INTO presence_sessions (session_id,page,last_seen_at)
       VALUES ($1,$2,now())
       ON CONFLICT (session_id) DO UPDATE SET
         page=EXCLUDED.page, last_seen_at=now()`,
      [sessionId, page]);
    return { storage: 'db' };
  } catch {
    // Table missing (migration not run yet) or DB hiccup: the memory
    // copy above still counts this visitor on this instance.
    return { storage: 'memory',
      note: 'Presence table not available yet — counting in memory only; run db/migrations/v1.0.8-api-db.sql' };
  }
}

async function leave(sessionId) {
  memory.delete(sessionId);
  if (!hasDb()) return { storage: 'memory' };
  try {
    await q('DELETE FROM presence_sessions WHERE session_id=$1', [sessionId]);
    return { storage: 'db' };
  } catch {
    return { storage: 'memory' };
  }
}

// { total, storage } — only heartbeats inside the TTL.
async function onlineCounts() {
  if (hasDb()) {
    try {
      const { rows } = await q(
        `SELECT count(*)::int AS total
         FROM presence_sessions
         WHERE last_seen_at > now() - ($1 || ' seconds')::interval`,
        [String(TTL_SECONDS)]);
      // Opportunistic cleanup of long-dead rows (throttled, indexed).
      if (Date.now() - lastPruneDb > 5 * 60 * 1000) {
        lastPruneDb = Date.now();
        q(`DELETE FROM presence_sessions
           WHERE last_seen_at < now() - interval '10 minutes'`).catch(() => {});
      }
      return { ...rows[0], storage: 'db' };
    } catch {
      return { ...memoryCounts(),
        note: 'Presence table not available yet — counting in memory only; run db/migrations/v1.0.8-api-db.sql' };
    }
  }
  return memoryCounts();
}

module.exports = { TTL_SECONDS, heartbeat, leave, onlineCounts,
  // test hooks
  _memory: memory,
  _pruneMemory: () => pruneMemory(Date.now(), true) };
