'use strict';
// Public play: the ONLY endpoint returning source URLs. No
// accounts: anyone may play a published non-Adult title;
// manual-Adult titles are never served publicly.
const express = require('express');
const { q } = require('../../repositories/db');
const { wrap, bad } = require('../../utils/http');
const { isUuid } = require('../../utils/validation');
const { requireDb } = require('../../middleware/requireDb');
const { resolveTitle } = require('../../services/catalog/publicTitles');
const { noStore } = require('../../utils/http');
const { clientIp } = require('../../utils/clientInfo');
const { rateLimited } = require('../../services/auth/adminSession');
const { loadEmbedAllowlist, validateEmbedUrl, EMBED_SANDBOX } =
  require('../../services/media/embedAllowlist');

const router = express.Router();

/* -------------------------------------------------------------------- play */
// The ONLY endpoint that returns source URLs. Anonymous play;
// Adult and unpublished titles never play.
router.post('/v1/public/play/:titleId', requireDb, wrap(async (req, res) => {
  noStore(res); // source URLs are never cacheable
  const { episode_id: episodeId } = req.body || {};
  const title = await resolveTitle(req.params.titleId);
  if (!title || title.status !== 'published')
    return res.status(404).json({ error: 'Title not found or not published' });
  // Unreleased title: even with a saved playable source, the
  // public API never hands the source out before release day
  // (owner v1.0.18) — Coming Soon + Upcoming flag instead.
  if (title.unreleased || title.effective_status === 'upcoming')
    return res.status(404).json({
      error: 'This title has not been released yet — Coming Soon',
      code: 'coming_soon', upcoming: true, coming_soon: true,
      release_date: title.release_date || null });
  if (title.adult)
    return res.status(404).json({ error: 'Title not found' });
  if (episodeId && !isUuid(episodeId)) return bad(res, 'episode_id is not valid');
  const today = new Date().toISOString().slice(0, 10);
  const airDay = (v) => (v
    ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10)
    : null);
  // The episode this Play press actually plays. An explicit
  // episode_id is honoured; a bare Play on a series (hero/card/
  // detail Play button, ?play=1) plays the FIRST playable
  // episode — aired, with a real source — instead of looking
  // only for a title-level source and answering "No playable
  // source / Coming Soon" while every episode sits Ready in
  // the sources table (owner finding v1.0.22). Only that one
  // episode's sources are returned, never the whole season's.
  let playEpisode = null;
  if (episodeId) {
    const ep = (await q(
      `SELECT id,season,episode,name,air_date,status FROM episodes
       WHERE id=$1 AND title_id=$2`,
      [episodeId, title.id])).rows[0];
    if (!ep)
      return res.status(404).json({ error: 'Episode not found' });
    // Unaired = future air date. A stale status='upcoming' on an
    // aired episode whose source was added later must not block
    // playback — the source row is the truth, and a sourceless
    // episode still answers no_source below.
    if (airDay(ep.air_date) && airDay(ep.air_date) > today)
      return res.status(404).json({
        error: 'This episode has not aired yet — Coming Soon',
        code: 'coming_soon', air_date: ep.air_date });
    playEpisode = ep;
  } else if (/series/.test(title.type || '')) {
    playEpisode = (await q(
      `SELECT e.id,e.season,e.episode,e.name,e.air_date,e.status
       FROM episodes e
       WHERE e.title_id=$1
         AND (e.air_date IS NULL OR e.air_date <= $2::date)
         AND EXISTS (SELECT 1 FROM sources s
           WHERE s.title_id=e.title_id
             AND (s.episode_id=e.id OR s.episode_id IS NULL)
             AND s.url IS NOT NULL AND btrim(s.url) <> ''
             AND s.status IN ('ready','unchecked'))
       ORDER BY e.season,e.episode LIMIT 1`,
      [title.id, today])).rows[0] || null;
  }
  const playEpisodeId = playEpisode?.id || null;
  const sources = await q(
    `SELECT s.id,s.kind,s.url,s.storage,s.quality,s.container,s.episode_id,
            mp.name AS provider_name, mp.type AS provider_type,
            COALESCE(mp.plays_first,false) AS plays_first
     FROM sources s LEFT JOIN media_providers mp ON mp.id=s.provider_id
     WHERE s.title_id=$1 AND s.status IN ('ready','unchecked')
       AND s.url IS NOT NULL AND btrim(s.url) <> ''
       AND (s.episode_id=$2::uuid OR s.episode_id IS NULL)
     ORDER BY COALESCE(mp.plays_first,false) DESC,
              (s.episode_id IS NOT NULL) DESC, s.created_at DESC`,
    [title.id, playEpisodeId]);
  // Embed allowlist at playback too (defense in depth for rows
  // saved before the allowlist existed): an embed source whose
  // exact host is not allowlisted — or that is http/private/a
  // StreamX host — is never handed to the public player. Other
  // (direct/remote) sources are untouched.
  const embedAllowlist = sources.rows.some((s) => s.kind === 'embed')
    ? await loadEmbedAllowlist() : null;
  const playableRows = sources.rows.filter((s) => s.kind !== 'embed'
    || validateEmbedUrl(s.url, embedAllowlist).ok);
  if (!playableRows.length) return res.status(404).json(
    { error: 'No playable source yet', code: 'no_source' });
  const tracks = await q(
    // Audio-track backend OFF for now: subtitles only.
    `SELECT id,kind,language,is_default,codec,channels,url,episode_id
     FROM tracks WHERE title_id=$1 AND kind='subtitle'
       AND (($2::uuid IS NULL AND episode_id IS NULL)
            OR episode_id=$2::uuid OR episode_id IS NULL)
     ORDER BY kind, is_default DESC, language`, [title.id, playEpisodeId]);
  // One counted play per IP+title+episode per 15 minutes:
  // refresh/retry loops must not inflate plays or bloat views.
  // No account/profile/guest identity is stored with a view.
  const viewKey = `view:${clientIp(req)}`
    + `:${title.id}:${playEpisodeId || ''}`;
  if (!rateLimited(viewKey, 1))
  await q(`INSERT INTO views (title_id,episode_id,country_code)
           VALUES ($1,$2,$3)`,
    [title.id, playEpisodeId,
     // Viewer country for Top 10 Bangladesh: Cloudflare first,
     // then Vercel's geo header. XX/T1 = unknown, stored NULL so
     // it never counts as a country view.
     (() => { const c = String(req.headers['cf-ipcountry']
         || req.headers['x-vercel-ip-country']
         || req.headers['x-country-code'] || '')
         .trim().toUpperCase();
       return /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1'
         ? c : null; })()]).catch(() => {});
  // Source diagnostics so a Direct-player failure is explainable:
  // format/container + whether the browser can even play it, and
  // the CORS reality (cross-origin file hosts must send
  // Access-Control-Allow-Origin or the player gets a network error).
  const describeSource = (s) => {
    const url = String(s.url || '');
    const ext = (url.split('?')[0].match(/\.([a-z0-9]{2,5})$/i)
      || [])[1]?.toLowerCase() || null;
    const format = s.kind === 'embed' ? 'embed'
      : ext === 'm3u8' ? 'hls' : ext || s.container || 'unknown';
    const browserPlayable = s.kind === 'embed'
      || ['hls', 'mp4', 'webm'].includes(format);
    let host = null;
    try { host = new URL(url).host; } catch { /* relative */ }
    return { format, container: s.container || ext,
      browser_playable: browserPlayable,
      cors_hint: s.kind === 'embed'
        ? 'Embed player (iframe) — no CORS needed'
        : `Direct file from ${host || 'another host'}: that host must send Access-Control-Allow-Origin for browser playback; if it does not, the player fails with a network/CORS error even though the link opens directly.`,
      playback_note: browserPlayable ? null
        : `Container "${format}" does not play in browsers (e.g. MKV) — it needs R2/Oracle or Bunny processing to HLS/MP4 first.` };
  };
  const shaped = playableRows.map((s) => {
    const embed = s.kind === 'embed'
      ? validateEmbedUrl(s.url, embedAllowlist) : null;
    return { id: s.id, kind: s.kind,
      quality: s.quality, storage: s.storage, container: s.container,
      episode_id: s.episode_id,
      intro_start_sec: title.skip_intro_start_sec,
      intro_end_sec: title.skip_intro_end_sec,
      recap_end_sec: title.recap_end_sec,
      ...describeSource(s),
      // Exact embed host + the server-decided iframe sandbox
      // policy (no popups/forms/top-navigation). The web player
      // renders the iframe only for this host with this sandbox.
      embed_host: embed ? embed.host : null,
      embed_allowlisted: embed ? embed.allowed : null,
      sandbox: embed ? EMBED_SANDBOX : null,
      embed_url: s.kind === 'embed' ? s.url : null,
      stream_url: s.kind === 'embed' ? null : s.url, url: s.url };
  });
  res.json({ connected: true, title_id: title.id, sx_id: title.sx_id,
    episode_id: playEpisodeId,
    episode: playEpisode ? { id: playEpisode.id,
      season: playEpisode.season, episode: playEpisode.episode,
      number: playEpisode.episode, name: playEpisode.name || null,
      air_date: playEpisode.air_date || null } : null,
    source: shaped[0], sources: shaped,
    tracks: tracks.rows,
    skip_intro: { start_sec: title.skip_intro_start_sec,
      end_sec: title.skip_intro_end_sec },
    intro_start_sec: title.skip_intro_start_sec,
    intro_end_sec: title.skip_intro_end_sec,
    recap_end_sec: title.recap_end_sec });
}));

module.exports = router;
