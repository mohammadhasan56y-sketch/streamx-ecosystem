'use strict';
// Search-miss log truth: only a COMPLETE search is logged,
// never the partial keystrokes on the way to it (owner
// v1.0.18). Live-typing clients fire a search per debounce
// tick ("par", "para", "parasite") — logging each one buried
// the admin list in prefixes.
//
// Rule: a miss is held briefly per client; a longer query
// that extends the held one replaces it; the held query is
// written only after a quiet window with no extension. An
// explicit complete search (record_miss=1 / complete=1 from
// a submit/Enter) writes at once. record_miss=0 / request
// form searches never write (handled by the caller).
const crypto = require('crypto');
const { q } = require('../../repositories/db');

// Distinct searchers are counted by HASHED IP only — raw IPs
// are never stored for search misses (owner v1.0.45: a title
// searched by 3+ different people is priority; one search
// from one person never shows in Requests).

const QUIET_MS = 15000;
const held = new Map(); // clientKey -> {query, timer}

const normalize = (query) => String(query || '').trim()
  .replace(/\s+/g, ' ').toLowerCase();

// SX IDs and 1-2 char fragments are not title searches.
const loggable = (query) => {
  const n = normalize(query);
  return n.length >= 3 && !/^sx\d+$/i.test(n);
};

const ipHashOf = (clientKey) => clientKey
  ? crypto.createHash('sha256')
      .update(`sx-miss:${clientKey}`).digest('hex') : null;

async function writeMiss(query, clientKey) {
  if (!loggable(query)) return false;
  const nq = normalize(query).slice(0, 200);
  await q(`INSERT INTO search_misses (query,normalized_query,type,language)
           VALUES ($1,$2,'','')
           ON CONFLICT (normalized_query,type,language)
           DO UPDATE SET search_count=search_misses.search_count+1,
                         last_searched_at=now()`,
    [String(query).trim().slice(0, 200), nq]).catch(() => {});
  const hash = ipHashOf(clientKey);
  if (hash) await q(`INSERT INTO search_miss_ips
      (normalized_query, ip_hash) VALUES ($1,$2)
      ON CONFLICT (normalized_query, ip_hash)
      DO UPDATE SET last_searched_at=now()`, [nq, hash])
    .catch(() => {});
  return true;
}

// clientKey: guest cookie hash / user id / IP — one typing
// burst per client. Returns 'written' | 'held' | 'skipped'.
function recordSearchMiss({ clientKey, query, complete = false }) {
  if (!loggable(query)) return 'skipped';
  const key = String(clientKey || 'anon').slice(0, 128);
  if (held.size > 5000 && !held.has(key)) return 'skipped';
  const prev = held.get(key);
  if (complete) {
    if (prev) { clearTimeout(prev.timer); held.delete(key); }
    writeMiss(query, key);
    return 'written';
  }
  const n = normalize(query);
  if (prev) {
    const pn = normalize(prev.query);
    // Same query again, or backspacing to a prefix of the
    // held (longer) query: keep the longer, complete form.
    if (pn === n || pn.startsWith(n)) {
      clearTimeout(prev.timer);
      prev.timer = setTimeout(() => flush(key), QUIET_MS);
      if (prev.timer.unref) prev.timer.unref();
      return 'held';
    }
    if (!n.startsWith(pn)) {
      // A different search entirely: the held one was
      // complete as far as that burst went — write it now.
      clearTimeout(prev.timer);
      held.delete(key);
      writeMiss(prev.query, key);
    } else {
      clearTimeout(prev.timer);
    }
  }
  const timer = setTimeout(() => flush(key), QUIET_MS);
  if (timer.unref) timer.unref();
  held.set(key, { query: String(query).trim(), timer });
  return 'held';
}

function flush(key) {
  const prev = held.get(key);
  if (!prev) return;
  held.delete(key);
  writeMiss(prev.query, key);
}

module.exports = { recordSearchMiss, writeMiss, loggable, ipHashOf,
  normalize, QUIET_MS, _held: held, _flush: flush };
