'use strict';
// ONE broken-source check truth (owner v1.0.30: "Broken কেন
// হচ্ছে — automatic test দ্রুত"):
//  - Fast: 4s timeout, 20 parallel probes (50 sources settle
//    in ~3 waves, not 5 sequential 8s batches).
//  - Accurate: HEAD first; a HEAD 404/405/410/501 falls back
//    to a ranged GET (many embed hosts answer HEAD wrongly —
//    that was false-Broken). 401/403/429/5xx and timeouts are
//    "unknown" (cannot tell: bot-wall / slow / server hiccup),
//    never Broken. Only a real 404/410 on GET, or DNS/refused/
//    certificate failure, marks Broken — with the reason kept.
//  - Safe scope: only ready/unchecked/broken embed+remote
//    sources of non-trash titles. A processing source (remote
//    link mid-download/encode, Bunny HLS) is never probed —
//    the old check flipped it to ready/broken mid-Processing.
//  - Automatic: when the saved schedule is due (auto_check on,
//    the default) a Library load kicks a background batch —
//    no cron exists on the API host, so the schedule truth is
//    "checked on the first admin load after it falls due",
//    throttled in-process so loads never stampede the check.
const { q } = require('../../repositories/db');
const { isPublicHttpUrl, capStr } = require('../../utils/validation');

const UNKNOWN_HTTP = new Set([401, 403, 405, 429]);
async function probe(url, method, timeoutMs, fetchImpl) {
  return fetchImpl(url, { method,
    headers: method === 'GET' ? { range: 'bytes=0-0' } : undefined,
    signal: AbortSignal.timeout(timeoutMs) });
}
async function checkSourceUrl(url, timeoutMs = 4000,
  fetchImpl = fetch) {
  if (!isPublicHttpUrl(url))
    return { status: 'unknown', reason: 'Not a public http(s) link' };
  try {
    let r = await probe(url, 'HEAD', timeoutMs, fetchImpl);
    if (r.ok) return { status: 'ready', reason: null };
    if ([404, 405, 410, 501].includes(r.status)) {
      // HEAD lied / is unsupported on this host: one ranged
      // GET decides. Its body is never read.
      r = await probe(url, 'GET', timeoutMs, fetchImpl);
      if (r.ok || r.status === 206)
        return { status: 'ready', reason: null };
    }
    if (UNKNOWN_HTTP.has(r.status) || r.status >= 500)
      return { status: 'unknown', reason: `HTTP ${r.status}` };
    return { status: 'broken', reason: `HTTP ${r.status}` };
  } catch (err) {
    const code = err?.cause?.code || err?.code || '';
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError'
        || /timeout|aborted/i.test(err?.message || ''))
      return { status: 'unknown',
        reason: `No answer within ${Math.round(timeoutMs / 1000)}s` };
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED',
      'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(code))
      return { status: 'broken',
        reason: capStr(`${code}: ${err.message}`, 300) };
    return { status: 'unknown',
      reason: capStr(err?.message || 'Check failed', 300) };
  }
}

async function runSourceChecks(rows, timeoutMs = 4000,
  fetchImpl = fetch) {
  let broken = 0, okCount = 0, unknown = 0;
  const list = rows || [];
  for (let i = 0; i < list.length; i += 20) {
    await Promise.all(list.slice(i, i + 20).map(async (src) => {
      const out = await checkSourceUrl(src.url, timeoutMs, fetchImpl);
      if (out.status === 'ready') okCount += 1;
      else if (out.status === 'broken') broken += 1;
      else unknown += 1;
      if (out.status === 'unknown')
        await q('UPDATE sources SET last_checked_at=now() WHERE id=$1',
          [src.id]).catch(() => {});
      else
        await q(`UPDATE sources SET status=$1,broken_reason=$2,
                   last_checked_at=now() WHERE id=$3`,
          [out.status, out.reason, src.id]).catch(() => {});
    }));
  }
  return { broken, okCount, unknown, checked: list.length };
}

// Eligible = settled embed/remote sources of live titles.
// Processing sources and Bunny storage (status comes from the
// Bunny API, not a HEAD on the HLS URL) are never probed.
const ELIGIBLE_SQL = `SELECT s.id, s.url FROM sources s
  JOIN titles t ON t.id = s.title_id
  WHERE t.status <> 'trash'
    AND s.url IS NOT NULL AND btrim(s.url) <> ''
    AND s.kind <> 'direct_upload'
    AND COALESCE(s.storage, '') <> 'bunny'
    AND s.status IN ('ready', 'unchecked', 'broken')
  ORDER BY s.last_checked_at NULLS FIRST, s.created_at
  LIMIT $1`;

async function runBrokenCheckBatch(limit = 50) {
  const { rows } = await q(ELIGIBLE_SQL,
    [Math.min(200, Math.max(1, limit))]);
  const out = await runSourceChecks(rows);
  const { getSetting, mergeSetting } =
    require('../../repositories/settings');
  const cur = (await getSetting('broken_check', {})).value || {};
  const saved = await mergeSetting('broken_check',
    { ...cur, last_check: new Date().toISOString() });
  if (out.broken > 0)
    await require('../autopost/autoPost')
      .sendAdminAlert('source_broken',
        `🔴 Broken source check: ${out.broken} broken, ${out.okCount} ok (of ${out.checked} checked). Open Library > Broken.`)
      .catch(() => null);
  return { ...out, setting: saved };
}

let lastAutoRunAt = 0;
let autoRunInFlight = false;
// Fire-and-forget from admin reads. Returns true when a batch
// was kicked. Never throws into the read path.
function maybeAutoRunBrokenCheck(setting) {
  try {
    const v = setting || {};
    // Only a saved schedule with auto_check ON runs by itself.
    // An unsaved/default setting never surprise-probes the
    // catalog on a list load.
    if (v.auto_check !== true) return false;
    const repeat = String(v.repeat || 'daily').toLowerCase();
    const hours = repeat === 'hourly' ? 1 : repeat === 'weekly' ? 168
      : repeat === 'daily' ? 24 : (parseInt(repeat, 10) || 24);
    const last = v.last_check ? new Date(v.last_check).getTime() : 0;
    if (last && Date.now() - last < hours * 3600000) return false;
    if (autoRunInFlight
        || Date.now() - lastAutoRunAt < 10 * 60 * 1000) return false;
    lastAutoRunAt = Date.now();
    autoRunInFlight = true;
    runBrokenCheckBatch(50)
      .catch(() => {})
      .finally(() => { autoRunInFlight = false; });
    return true;
  } catch { return false; }
}

module.exports = { checkSourceUrl, runSourceChecks,
  runBrokenCheckBatch, maybeAutoRunBrokenCheck, ELIGIBLE_SQL };
