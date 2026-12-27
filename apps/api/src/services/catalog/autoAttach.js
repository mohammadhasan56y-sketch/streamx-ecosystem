'use strict';
// Auto-attach place (v1.0.23): ONE idempotent upsert path for
// the extras that arrive beside a watch source —
//   downloads : multiple qualities per title/episode
//               (480p / 720p / 1080p / 2160p …), one row per
//               quality, re-attach updates the link in place
//   subtitles : tracks rows, deduped by language + URL (or
//               OpenSubtitles file id in origin)
//   trailer   : titles.trailer_url, filled when empty (or
//               replaced only with force)
// Called from Add Content submit, the auto-attach endpoint and
// upload Ready reports (worker/Bunny/R2 completion may carry
// downloads/subtitles/trailer_url). Never throws into the
// caller's main flow: returns what attached + warnings.
const { q } = require('../../repositories/db');
const { isHttpUrl, isUuid, capStr } = require('../../utils/validation');

// '480' / '480p' / 'HD 720' / '1080p' / '4K' / '2160' ->
// canonical '480p'/'720p'/'1080p'/'2160p'. Unknown labels keep
// their trimmed text (capped) so a manual 'Auto' still saves.
function normalizeQuality(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/^4k$/i.test(s) || /2160/.test(s)) return '2160p';
  if (/^8k$/i.test(s) || /4320/.test(s)) return '4320p';
  const m = s.match(/(144|240|360|480|540|720|1080|1440)\s*p?/i);
  if (m) return `${m[1]}p`;
  return capStr(s, 40);
}
const qualityRank = (quality) => {
  const m = String(quality || '').match(/(\d{3,4})p/);
  return m ? parseInt(m[1], 10) : 0;
};
const sortDownloads = (rows) => [...(rows || [])].sort((a, b) =>
  qualityRank(a.quality) - qualityRank(b.quality)
  || String(a.quality).localeCompare(String(b.quality)));

async function upsertDownloadLinks(titleId, downloads, {
  episodeId = null, autoFilled = false } = {}) {
  const out = { attached: [], warnings: [] };
  const seen = new Set();
  for (const d of (Array.isArray(downloads) ? downloads : [])
      .slice(0, 100)) {
    const url = typeof d === 'string' ? d : d?.url || d?.link;
    if (!url || !isHttpUrl(url)) {
      if (url) out.warnings.push(
        `Download link skipped (not an http(s) link): ${capStr(url, 120)}`);
      continue;
    }
    const quality = normalizeQuality(
      typeof d === 'object' ? d.quality ?? d.label : null) || 'Auto';
    const epId = isUuid(d?.episode_id || d?.episodeId)
      ? (d.episode_id || d.episodeId) : episodeId;
    const key = `${epId || ''}|${quality}`;
    if (seen.has(key)) continue; // last spelling wins upstream
    seen.add(key);
    const format = capStr(typeof d === 'object' ? d.format : null, 40)
      || (String(url).split('?')[0].match(/\.([a-z0-9]{2,5})$/i)?.[1]
        ?.toLowerCase() || null);
    const sizeLabel = capStr(
      typeof d === 'object' ? d.size_label ?? d.sizeLabel ?? d.size : null,
      60);
    const existing = (await q(
      `SELECT id FROM download_links WHERE title_id=$1
         AND episode_id IS NOT DISTINCT FROM $2::uuid
         AND quality=$3 ORDER BY created_at DESC LIMIT 1`,
      [titleId, epId, quality]).catch(() => ({ rows: [] }))).rows[0];
    let row;
    if (existing) {
      row = (await q(
        `UPDATE download_links SET url=$1,format=COALESCE($2,format),
           size_label=COALESCE($3,size_label),
           auto_filled=auto_filled OR $4
         WHERE id=$5 RETURNING *`,
        [String(url), format, sizeLabel, autoFilled, existing.id])).rows[0];
    } else {
      row = (await q(
        `INSERT INTO download_links
           (title_id,episode_id,quality,url,size_label,format,auto_filled)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [titleId, epId, quality, String(url), sizeLabel, format,
         autoFilled])).rows[0];
    }
    out.attached.push(row);
  }
  out.attached = sortDownloads(out.attached);
  return out;
}

async function attachSubtitles(titleId, subtitles, {
  episodeId = null } = {}) {
  const out = { attached: [], skipped: 0, warnings: [] };
  for (const tr of (Array.isArray(subtitles) ? subtitles : [])
      .slice(0, 100)) {
    const url = typeof tr === 'string' ? tr : tr?.url || tr?.link;
    if (!url || !isHttpUrl(url)) {
      if (url) out.warnings.push(
        `Subtitle skipped (not an http(s) link): ${capStr(url, 120)}`);
      continue;
    }
    const language = capStr(
      typeof tr === 'object' ? tr.language : null, 60) || 'Bangla';
    const fidRaw = typeof tr === 'object'
      ? tr.fileId ?? tr.file_id : null;
    const fid = /^\d{1,20}$/.test(String(fidRaw ?? ''))
      ? String(fidRaw) : null;
    const origin = fid ? `opensubtitles:${fid}`
      : capStr(typeof tr === 'object' ? tr.origin : null, 120)
        || 'auto_attach';
    const epId = isUuid(tr?.episode_id || tr?.episodeId)
      ? (tr.episode_id || tr.episodeId) : episodeId;
    const dup = (await q(
      `SELECT * FROM tracks WHERE title_id=$1 AND kind='subtitle'
         AND episode_id IS NOT DISTINCT FROM $2::uuid
         AND (url=$3 OR ($4::text IS NOT NULL AND origin=$4))
       LIMIT 1`,
      [titleId, epId, String(url), fid ? origin : null])
      .catch(() => ({ rows: [] }))).rows[0];
    if (dup) { out.skipped += 1; out.attached.push(dup); continue; }
    const row = (await q(
      `INSERT INTO tracks (title_id,episode_id,kind,language,url,origin)
       VALUES ($1,$2,'subtitle',$3,$4,$5) RETURNING *`,
      [titleId, epId, language, String(url), origin])).rows[0];
    out.attached.push(row);
  }
  return out;
}

async function attachTrailer(titleId, trailerUrl, { force = false } = {}) {
  if (!trailerUrl || !isHttpUrl(trailerUrl))
    return { attached: false,
      warning: trailerUrl ? 'Trailer skipped (not an http(s) link)' : null };
  const { rows } = await q(
    `UPDATE titles SET trailer_url=$1
     WHERE id=$2 AND ($3 OR trailer_url IS NULL
       OR btrim(trailer_url)='')
     RETURNING trailer_url`,
    [String(trailerUrl), titleId, force === true]);
  return { attached: !!rows[0], trailer_url: rows[0]?.trailer_url || null,
    warning: rows[0] ? null
      : 'Trailer already saved — existing trailer kept (send force to replace)' };
}

// payload: { downloads?, subtitles?/subs?, trailer_url?/trailer?,
//            episode_id?, force_trailer? }
// Download backend OFF for now (owner v1.0.30): download
// links in any payload are skipped with a warning — never
// saved, never served. Subtitle auto-attach + trailer keep
// working exactly as before.
const DOWNLOAD_DISABLED = true;
async function autoAttach(titleId, payload = {}, opts = {}) {
  const episodeId = isUuid(payload.episode_id || payload.episodeId)
    ? (payload.episode_id || payload.episodeId)
    : opts.episodeId || null;
  const wantedDownloads = payload.downloads
    || payload.download_links || [];
  const downloads = { attached: [], warnings:
    Array.isArray(wantedDownloads) && wantedDownloads.length
      ? ['Download is off for now — download links were not saved']
      : [] };
  const subtitles = await attachSubtitles(titleId,
    payload.subtitles || payload.subs || [], { episodeId });
  const trailer = await attachTrailer(titleId,
    payload.trailer_url || payload.trailer || null,
    { force: payload.force_trailer === true || opts.forceTrailer });
  return {
    download_disabled: DOWNLOAD_DISABLED,
    downloads: downloads.attached,
    subtitles: subtitles.attached,
    subtitles_skipped: subtitles.skipped,
    trailer_attached: trailer.attached,
    trailer_url: trailer.trailer_url,
    warnings: [...downloads.warnings, ...subtitles.warnings,
      ...(trailer.warning && (payload.trailer_url || payload.trailer)
        ? [trailer.warning] : [])],
  };
}

module.exports = { DOWNLOAD_DISABLED,
  normalizeQuality, qualityRank, sortDownloads,
  upsertDownloadLinks, attachSubtitles, attachTrailer, autoAttach };
