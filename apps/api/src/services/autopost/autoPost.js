'use strict';
// Auto-post + private admin alerts (real sending, honest log).
//
// Two Telegram bots, never mixed:
//   provider 'telegram'       = PUBLIC bot -> public channel posts
//   provider 'telegram-admin' = PRIVATE bot -> admin warning/alert
// (A legacy 'telegram' instance whose fields carry role:'admin'
// is also treated as the admin bot, and role:'public' as public.)
// Facebook Page + Discord webhook post the same new-title event.
//
// Every attempt lands in auto_post_log (sent/failed/not_connected)
// with a secret-free detail. A send failure NEVER blocks publish:
// callers await this and it resolves with per-channel results.
const { hasDb, q } = require('../../repositories/db');
const { getSetting } = require('../../repositories/settings');
const { providerInstancesAll } =
  require('../media/providerInstances');
const { titleLinks } = require('../catalog/links');

// Owner-exact Telegram design (v1.0.19): NO summary/story, no
// rating, no hashtags, no printed URL — the Watch on StreamX
// inline button below the post carries the detail-page link.
// A line whose data is missing is dropped at render time.
// Placeholders: {title} {year} {runtime} {age} {genres}
// {audio} {qualities} {episode} {season_line} {type} {rating}
// {language} {quality} {story} {url} {sx_id}
const TELEGRAM_MOVIE_TEMPLATE = [
  '{title} ({year})',
  '━━━━━━━━━━━━━━━━',
  '⏱️ {runtime}  •  🏷 {age}',
  '🎭 {genres}',
  '🔊 {audio}',
  '💿 {qualities}',
].join('\n');
const TELEGRAM_SERIES_TEMPLATE = [
  '{title} ({year})',
  '📺 NEW EPISODE',
  '━━━━━━━━━━━━━━━━',
  '🆕 {episode}',
  '📼 {season_line}',
  '🏷 {age}',
  '🎭 {genres}',
  '🔊 {audio}',
  '💿 {qualities}',
].join('\n');
const DEFAULT_TEMPLATES = {
  telegram: TELEGRAM_MOVIE_TEMPLATE,
  telegram_movie: TELEGRAM_MOVIE_TEMPLATE,
  telegram_series: TELEGRAM_SERIES_TEMPLATE,
  facebook: [
    '🎬 New on StreamX: {title} ({year})',
    '',
    '⭐ Rating: {rating}   🎭 {genres}',
    '🌐 Language: {language}   📺 Quality: {quality}',
    '',
    '{story}',
    '',
    '▶️ Watch now: {url}',
    '',
    '#StreamX #NewRelease #WatchOnline',
  ].join('\n'),
  discord: [
    '**🎬 {title} ({year})**',
    '⭐ Rating: {rating} • 🎭 {genres}',
    '🌐 {language} • 📺 {quality}',
    '',
    '▶️ Watch now: {url}',
  ].join('\n'),
  telegram_admin: [
    '⚠️ StreamX admin alert',
    '',
    '{message}',
  ].join('\n'),
};

const AUTO_POST_DEFAULT = {
  channels: { telegram: { enabled: true }, facebook: { enabled: true },
    discord: { enabled: true }, telegram_admin: { enabled: true } },
  events: { new_title: true, new_episode: true, coming_soon: true },
  image: 'auto',
  templates: { ...DEFAULT_TEMPLATES },
  private_alerts: { processing_failed: true, source_broken: true,
    site_down: true, new_device_login: true, too_many_attempts: true,
    new_request: true },
};

// Channel key spellings the admin may save under; one truth
// inside: telegram = public bot, telegram_admin = private bot.
const CHANNEL_ALIASES = { telegram_public: 'telegram',
  'telegram-public': 'telegram', 'telegram-admin': 'telegram_admin' };
const normChannelKey = (k) => CHANNEL_ALIASES[k] || k;
// Template text as stored/sent: real newlines stay, CRLF folds,
// and a literal "\n" typed into a one-line field becomes the
// newline it means (DB stores it as \n in JSON either way).
const normTemplate = (v) => String(v ?? '')
  .replace(/\r\n/g, '\n').replace(/\\n/g, '\n');

// One boolean truth for every saved toggle shape the admin has
// ever sent: true/false, "true"/"false", 1/0, {enabled}, {on},
// {autoPost}. A string "false" must never read as On (the public
// toggle showed Off while the saved value said On, and the
// reverse, depending on which shape landed in settings).
const boolOf = (v, fallback = true) => {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string')
    return !['false', '0', 'off', 'no', ''].includes(v.trim().toLowerCase());
  if (typeof v === 'object') {
    for (const k of ['enabled', 'on', 'autoPost', 'auto_post', 'value'])
      if (v[k] !== undefined) return boolOf(v[k], fallback);
    return fallback;
  }
  return !!v;
};
const channelEnabled = (channels, channel) =>
  boolOf((channels || {})[channel], true);

// Private-alert toggles arrive under snake_case keys from the
// API and under their display labels from the admin page
// ("Processing failed"). Both spellings are the same switch.
const ALERT_LABEL_KEYS = {
  'processing failed': 'processing_failed',
  'source broken': 'source_broken',
  'site or api down': 'site_down',
  'site down': 'site_down',
  'admin login from a new device': 'new_device_login',
  'new device login': 'new_device_login',
  'too many attempts': 'too_many_attempts',
  'new request': 'new_request',
};
const normAlertKey = (k) => ALERT_LABEL_KEYS[String(k).toLowerCase()]
  || String(k);
function normAlerts(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {}))
    out[normAlertKey(k)] = boolOf(v, true);
  return out;
}

// Alias keys (telegram_public) are applied FIRST and the
// canonical key (telegram) last, so a stale alias left in
// settings can never override the value the owner just saved
// under the canonical name (JSON key order is not a truth).
const aliasFirst = (obj) => Object.entries(obj || {})
  .sort(([a], [b]) =>
    (normChannelKey(a) === a ? 1 : 0) - (normChannelKey(b) === b ? 1 : 0));

async function autoPostSettings() {
  const s = await getSetting('auto_post', AUTO_POST_DEFAULT);
  let v = s.value || {};
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { v = {}; }
  }
  // Saved empty template = use the best-design default; a saved
  // non-empty template is used verbatim (newlines included,
  // blank lines and all — never collapsed on save or return).
  const templates = { ...DEFAULT_TEMPLATES };
  for (const [k, val] of aliasFirst(v.templates))
    if (typeof val === 'string' && val.trim() !== '')
      templates[normChannelKey(k)] = normTemplate(val);
  // Legacy summary-style Telegram template (rating/story/
  // Watch now/hashtags, pre-v1.0.19 default saved in settings)
  // heals to the owner-exact design — it must never post a
  // summary again. A custom template without those markers is
  // kept verbatim.
  if (isLegacyTelegramTemplate(templates.telegram))
    templates.telegram = TELEGRAM_MOVIE_TEMPLATE;
  if (isLegacyTelegramTemplate(templates.telegram_series))
    templates.telegram_series = TELEGRAM_SERIES_TEMPLATE;
  templates.telegram_movie = templates.telegram;
  templates.telegram_public = templates.telegram;
  const channels = {};
  for (const [k, val] of Object.entries(AUTO_POST_DEFAULT.channels))
    channels[k] = { enabled: boolOf(val, true) };
  for (const [k, val] of aliasFirst(v.channels)) {
    const key = normChannelKey(k);
    channels[key] = { ...(typeof val === 'object' && val ? val : {}),
      enabled: boolOf(val, true) };
  }
  channels.telegram_public = channels.telegram;
  const events = { ...AUTO_POST_DEFAULT.events };
  for (const [k, val] of Object.entries(v.events || {}))
    events[k] = boolOf(val, true);
  // Triggers may also be saved in camelCase by the admin page.
  const trig = v.triggers || {};
  if (trig.newTitle !== undefined) events.new_title = boolOf(trig.newTitle);
  if (trig.newEpisode !== undefined)
    events.new_episode = boolOf(trig.newEpisode);
  if (trig.comingSoon !== undefined)
    events.coming_soon = boolOf(trig.comingSoon);
  const privateAlerts = { ...AUTO_POST_DEFAULT.private_alerts,
    ...normAlerts(v.alerts), ...normAlerts(v.private_alerts) };
  return { ...AUTO_POST_DEFAULT, ...v, templates, channels, events,
    triggers: { newTitle: events.new_title,
      newEpisode: events.new_episode, comingSoon: events.coming_soon },
    alerts: privateAlerts, private_alerts: privateAlerts };
}

const asList = (v) => (Array.isArray(v) ? v.join(', ') : v || '');
const asArray = (v) => {
  if (Array.isArray(v))
    return v.map((x) => String(x?.name || x || '').trim())
      .filter(Boolean);
  if (typeof v === 'string')
    return v.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
};
const isLegacyTelegramTemplate = (t) => {
  const s = String(t || '');
  return /\{story\}|Rating:|Watch now|#StreamX|🎬 \{title\}/
    .test(s) && !s.includes('━━━━━━━━');
};
const fmtRuntime = (title) => {
  const mins = Number(title?.runtime_minutes ?? title?.runtime
    ?? title?.duration_minutes);
  if (!Number.isFinite(mins) || mins <= 0) return '';
  const h = Math.floor(mins / 60), m = Math.round(mins % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
};
const fmtEpisode = (extra = {}) => {
  if (extra.episode) return String(extra.episode);
  const s = Number(extra.season ?? extra.season_number);
  const e = Number(extra.episode_number ?? extra.episode_no);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return '';
  return `S${String(s).padStart(2, '0')} · E${String(e).padStart(2, '0')}`;
};
const fmtSeasonLine = (extra = {}) => {
  if (extra.season_line) return String(extra.season_line);
  const s = Number(extra.season ?? extra.season_number);
  const n = Number(extra.season_episode_count
    ?? extra.episodes_streaming ?? extra.episode_count);
  if (!Number.isFinite(s) || !Number.isFinite(n) || n <= 0)
    return '';
  return `Season ${s}: ${n} episode${n === 1 ? '' : 's'} streaming`
    + (extra.ongoing ? ' · ongoing' : '');
};
function renderTemplate(template, title, extra = {}) {
  const links = title ? titleLinks(title) : {};
  const rating = title?.tmdb_rating ?? title?.imdb_rating ?? title?.rating;
  const url = links.canonicalUrl || links.shortUrl || '';
  // Year from release_date (Date or ISO string) or a year field
  // the caller already computed — never blank when either exists.
  const year = title?.release_date
    ? String(title.release_date instanceof Date
        ? title.release_date.toISOString() : title.release_date)
        .slice(0, 4)
    : (title?.year ? String(title.year).slice(0, 4) : '');
  const values = {
    title: title?.title || '',
    year,
    type: /series/.test(title?.type || '') ? 'Series' : 'Movie',
    rating: rating == null ? 'N/A' : `${Number(rating).toFixed(1)}/10`,
    genres: asArray(title?.genres).join(', '),
    language: asList(title?.languages),
    audio: [...new Set([...asArray(title?.languages),
      ...asArray(title?.dub_languages)])].join(', '),
    runtime: fmtRuntime(title),
    age: String(title?.age_rating || title?.age || '').trim(),
    qualities: asArray(title?.qualities).join(' • '),
    quality: asList(title?.qualities),
    episode: fmtEpisode(extra),
    season_line: fmtSeasonLine(extra),
    story: String(title?.story || '').slice(0, 300),
    url,
    // {link} is the same detail URL, never a literal: older
    // saved templates used it and posts went out with "{link}"
    // printed. One URL placeholder total — a template carrying
    // both {url} and {link} (or {url} twice) prints the URL
    // once, at the first placeholder.
    link: url,
    sx_id: title?.sx_id || '',
    message: extra.message || '',
    ...extra,
  };
  let urlUsed = false;
  const rendered = normTemplate(template)
    .replace(/\{(\w+)\}/g, (m, k) => {
      if (k === 'url' || k === 'link') {
        if (urlUsed) return '';
        urlUsed = true;
        return url;
      }
      return values[k] !== undefined ? String(values[k]) : m;
    });
  // Data missing = line dropped (owner rule): a line left as
  // just an emoji/label after substitution disappears; a
  // combined line (runtime • age) keeps its surviving segment
  // with the separator cleaned. Blank lines the owner wrote
  // stay exactly as written.
  const lines = rendered.split('\n').map((line) => {
    let out = line
      .replace(/\(\s*\)/g, '') // empty (year)
      .replace(/⏱️\s*•\s*/g, '') // runtime missing, age stays
      .replace(/\s*•\s*$/g, '') // age/quality tail missing
      .replace(/^\s*•\s*/g, '')
      .trimEnd();
    const bare = out.replace(/[^\p{L}\p{N}]/gu, '');
    if (line.trim() && !bare && !/^━+$/.test(out.trim())
        && !/NEW EPISODE/.test(out)) return null;
    if (/^(🎭|🔊|💿|🏷|⏱️|🆕|📼)\s*$/.test(out.trim()))
      return null;
    return out;
  }).filter((l) => l !== null);
  return lines.join('\n').replace(/^\n+|\n+$/g, '');
}

// Which bot a saved Telegram row is. Explicit provider/role
// wins; a legacy generic row is told apart by its fields/label:
// the private bot was saved with chatId (no channel), the public
// bot with channel. Without this a private bot saved before the
// two-bot split was swallowed into the public pool and the
// private card/test alert never saw it.
const isAdminInstance = (i) => {
  if (i.fields?.role === 'admin') return true;
  if (i.fields?.role === 'public') return false;
  const label = String(i.label || '').toLowerCase();
  if (/private|admin|warning|alert/.test(label)
      && !/public/.test(label)) return true;
  if (/public|channel post/.test(label)) return false;
  const hasChat = !!(i.fields?.chatId || i.fields?.chat_id);
  const hasChannel = !!i.fields?.channel;
  return hasChat && !hasChannel;
};

// Resolve the instance for a role: first READY one, else first
// saved (so its real failed/unchecked status surfaces honestly).
async function telegramInstance(role) {
  const [pub, adm] = await Promise.all([
    providerInstancesAll('telegram'),
    providerInstancesAll('telegram-admin'),
  ]);
  const pool = role === 'admin'
    ? [...adm, ...pub.filter(isAdminInstance)]
    : pub.filter((i) => !isAdminInstance(i));
  return pool.find((i) => i.status === 'ready') || pool[0] || null;
}
async function channelInstance(channel) {
  if (channel === 'telegram') return telegramInstance('public');
  if (channel === 'telegram_admin') return telegramInstance('admin');
  const all = await providerInstancesAll(
    channel === 'facebook' ? 'facebook' : 'discord');
  return all.find((i) => i.status === 'ready') || all[0] || null;
}
const chatOf = (inst, role) => String(
  (role === 'admin'
    ? inst?.fields.chatId || inst?.fields.chat_id || inst?.fields.channel
    : inst?.fields.channel || inst?.fields.chatId || inst?.fields.chat_id)
  || '').trim();

async function logPost(channel, kind, status, detail, titleId = null) {
  if (!hasDb()) return;
  const safe = String(detail || '').slice(0, 500);
  await q(`INSERT INTO auto_post_log (title_id,channel,kind,status,detail)
           VALUES ($1,$2,$3,$4,$5)`,
    [titleId, channel, kind, status, safe])
    .catch(async () => {
      // Pre-v1.0.9 DB: channel CHECK does not know telegram_admin
      // yet — log it as telegram + admin kind instead of losing it.
      if (channel === 'telegram_admin')
        await q(`INSERT INTO auto_post_log (title_id,channel,kind,status,detail)
                 VALUES ($1,'telegram',$2,$3,$4)`,
          [titleId, kind, status, safe]).catch(() => {});
    });
}

// Destination label for admin responses: a public @handle stays
// readable; a numeric chat/page ID is masked (••••last4) — plain
// account IDs never leave the API.
const maskTarget = (v) => {
  const t = String(v || '').trim();
  if (!t) return null;
  return /^@/.test(t) ? t
    : require('../../utils/crypto').maskValue(t);
};

// Provider error text without ever echoing a credential.
const safeError = (data, fallback) => {
  const msg = data?.description || data?.error?.message
    || data?.message || fallback;
  return String(msg).replace(/bot\d+:[\w-]+/g, 'bot***').slice(0, 300);
};

async function sendTelegram(inst, role, text, posterUrl, fetchImpl,
  buttonUrl = null) {
  // Pasted tokens often carry a trailing space/newline: the
  // checker trims before getMe, the sender must trim too or a
  // Ready bot fails every send.
  const token = String(inst.fields.botToken || inst.fields.bot_token
    || inst.fields.token || '').trim();
  const chat = chatOf(inst, role);
  if (!token || !chat)
    return { ok: false, status: 'not_connected',
      detail: role === 'admin'
        ? 'Telegram admin bot token/chat ID missing'
        : 'Telegram public bot token/channel missing' };
  const api = `https://api.telegram.org/bot${token}`;
  // Poster photo + caption when we have one (caption limit 1024);
  // plain text otherwise. No parse_mode: template text/newlines
  // go out exactly as written.
  const usePhoto = posterUrl && /^https:\/\//i.test(posterUrl);
  // Watch on StreamX inline button -> the title detail page
  // (public posts only; admin alerts get no button).
  const replyMarkup = role === 'public' && buttonUrl
    ? { reply_markup: { inline_keyboard: [[
        { text: '▶️ Watch on StreamX', url: buttonUrl }]] } }
    : {};
  const r = await fetchImpl(
    `${api}/${usePhoto ? 'sendPhoto' : 'sendMessage'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(usePhoto
        ? { chat_id: chat, photo: posterUrl,
            caption: text.slice(0, 1024), ...replyMarkup }
        : { chat_id: chat, text: text.slice(0, 4096),
            disable_web_page_preview: false, ...replyMarkup }),
      signal: AbortSignal.timeout(15000),
    });
  const data = await r.json().catch(() => null);
  if (r.ok && data?.ok !== false)
    return { ok: true, status: 'sent',
      detail: `Sent to ${maskTarget(chat)}` };
  return { ok: false, status: 'failed',
    detail: safeError(data, `Telegram send failed (HTTP ${r.status})`) };
}

async function sendFacebook(inst, text, title, fetchImpl) {
  const pageId = String(inst.fields.pageId || '').trim();
  const token = String(inst.fields.accessToken || '').trim();
  if (!pageId || !token)
    return { ok: false, status: 'not_connected',
      detail: 'Facebook Page ID/token missing' };
  const link = title ? titleLinks(title).canonicalUrl : null;
  const r = await fetchImpl(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: text, ...(link ? { link } : {}),
        access_token: token }),
      signal: AbortSignal.timeout(15000),
    });
  const data = await r.json().catch(() => null);
  if (r.ok && data?.id)
    return { ok: true, status: 'sent',
      detail: `Posted to Page ${maskTarget(pageId)}` };
  return { ok: false, status: 'failed',
    detail: safeError(data, `Facebook post failed (HTTP ${r.status})`) };
}

async function sendDiscord(inst, text, title, fetchImpl) {
  const url = String(inst.fields.webhookUrl || '').trim();
  if (!url)
    return { ok: false, status: 'not_connected',
      detail: 'Discord webhook URL missing' };
  if (!/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url))
    return { ok: false, status: 'failed',
      detail: 'Discord webhook URL is not a Discord webhook — fix it in API Keys' };
  const r = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      content: text.slice(0, 2000),
      ...(title?.poster_url ? { embeds: [{
        title: title.title,
        url: titleLinks(title).canonicalUrl || undefined,
        image: { url: title.poster_url } }] } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (r.ok || r.status === 204)
    return { ok: true, status: 'sent', detail: 'Posted to Discord channel' };
  const data = await r.json().catch(() => null);
  return { ok: false, status: 'failed',
    detail: safeError(data, `Discord post failed (HTTP ${r.status})`) };
}

// Send one rendered message to one channel; logs every outcome.
async function sendToChannel(channel, { title = null, text,
  kind = 'new_title', fetchImpl = fetch } = {}) {
  let inst = await channelInstance(channel).catch(() => null);
  if (!inst) {
    const detail = channel === 'telegram_admin'
      ? 'Telegram admin bot not connected — add it in API Keys (Telegram Admin Bot)'
      : `${channel} not connected — add its key in API Keys first`;
    await logPost(channel, kind, 'not_connected', detail, title?.id);
    return { channel, ok: false, status: 'not_connected', detail };
  }
  if (inst.status !== 'ready') {
    // Saved-but-unchecked (or failed before the owner fixed the
    // channel/admin side): run the REAL check now and persist it
    // — a test post/alert must not refuse on a stale status when
    // the credential actually works. Only a fresh failed verdict
    // blocks the send, with its reason.
    try {
      const { recheckInstanceById } =
        require('../media/providerRecheck');
      const done = await recheckInstanceById(inst.id, fetchImpl);
      if (done) {
        inst = { ...inst, status: done.status,
          check_note: done.note };
      }
    } catch { /* keep the saved status + reason below */ }
  }
  if (inst.status !== 'ready') {
    const detail = `${inst.label || channel} is ${inst.status}`
      + (inst.check_note ? ` — ${inst.check_note}` : '')
      + ' — fix it in API Keys, then test again';
    await logPost(channel, kind, 'failed', detail, title?.id);
    return { channel, ok: false, status: inst.status, detail,
      instance: { id: inst.id, label: inst.label } };
  }
  let out;
  try {
    if (channel === 'telegram' || channel === 'telegram_admin')
      out = await sendTelegram(inst,
        channel === 'telegram_admin' ? 'admin' : 'public',
        text, ['new_title', 'post_again', 'new_episode']
          .includes(kind) ? title?.poster_url : null, fetchImpl,
        title ? titleLinks(title).canonicalUrl : null);
    else if (channel === 'facebook')
      out = await sendFacebook(inst, text, title, fetchImpl);
    else out = await sendDiscord(inst, text, title, fetchImpl);
  } catch (err) {
    out = { ok: false, status: 'failed',
      detail: safeError(null, `Send failed: ${err.message}`) };
  }
  await logPost(channel, kind, out.status, out.detail, title?.id);
  return { channel, ...out,
    instance: { id: inst.id, label: inst.label } };
}

// New title published -> public channels. Never throws; a failed
// channel is logged and publish continues. Already-sent titles
// are not re-posted (post-again is the explicit re-send).
// Latest ready episode truth for the series template: newest
// aired+playable episode, how many of its season are
// streaming, and whether more are still coming (ongoing).
async function latestEpisodeInfo(titleId) {
  if (!hasDb() || !titleId) return {};
  const { rows } = await q(
    `SELECT season, episode FROM episodes
     WHERE title_id=$1 AND status='ready'
       AND (air_date IS NULL OR air_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)
     ORDER BY season DESC, episode DESC LIMIT 1`,
    [titleId]).catch(() => ({ rows: [] }));
  if (!rows[0]) return {};
  const s = rows[0].season;
  const [count, upcoming] = await Promise.all([
    q(`SELECT count(*)::int AS n FROM episodes
       WHERE title_id=$1 AND season=$2
         AND status='ready'
         AND (air_date IS NULL OR air_date <= (now() AT TIME ZONE 'Asia/Dhaka')::date)`,
      [titleId, s]).catch(() => ({ rows: [{ n: 0 }] })),
    q(`SELECT count(*)::int AS n FROM episodes
       WHERE title_id=$1
         AND (status <> 'ready'
           OR air_date > (now() AT TIME ZONE 'Asia/Dhaka')::date)`,
      [titleId]).catch(() => ({ rows: [{ n: 0 }] })),
  ]);
  return { season: s, episode_number: rows[0].episode,
    season_episode_count: count.rows[0].n,
    ongoing: upcoming.rows[0].n > 0 };
}
const isSeriesTitle = (title) =>
  /series/.test(String(title?.type || ''));

// In-flight claim: two concurrent publish calls in this
// instance cannot double-post the same title/episode.
const inFlightPosts = new Set();
function claimPost(key) {
  if (inFlightPosts.has(key)) return false;
  inFlightPosts.add(key);
  return true;
}

async function autoPostNewTitle(title, { force = false,
  fetchImpl = fetch, episode = null } = {}) {
  try {
    if (!title || title.adult) return []; // Adult never posts
    const settings = await autoPostSettings();
    if (settings.events.new_title === false && !force) return [];
    // Channels in parallel: three sequential external sends
    // (each up to a 15s timeout) stacked into publish time.
    const jobs = ['telegram', 'facebook', 'discord'].map(
      async (channel) => {
        if (!channelEnabled(settings.channels, channel) && !force)
          return null;
        const claimKey = `new_title:${title.id}:${channel}`;
        if (!force && !claimPost(claimKey)) return null;
        try {
        if (!force && hasDb()) {
          const sent = await q(
            `SELECT 1 FROM auto_post_log WHERE title_id=$1
               AND channel=$2 AND kind='new_title'
               AND status='sent' LIMIT 1`,
            [title.id, channel]).catch(() => ({ rows: [] }));
          if (sent.rows[0]) return null;
        }
        // Telegram: series titles use the NEW EPISODE design,
        // movies the movie design. Other channels keep theirs.
        const template = channel === 'telegram'
          && isSeriesTitle(title)
          ? (settings.templates.telegram_series
              || TELEGRAM_SERIES_TEMPLATE)
          : settings.templates[channel];
        const extra = channel === 'telegram'
          && isSeriesTitle(title)
          ? (episode || await latestEpisodeInfo(title.id))
          : {};
        const text = renderTemplate(template, title, extra);
        return await sendToChannel(channel,
          { title, text, kind: force ? 'post_again' : 'new_title',
            fetchImpl });
        } finally { inFlightPosts.delete(claimKey); }
      });
    return (await Promise.all(jobs)).filter(Boolean);
  } catch (err) {
    await logPost('telegram', 'new_title', 'failed',
      `Auto-post error: ${err.message}`, title?.id).catch(() => {});
    return [];
  }
}

// New episode ready -> public channels (Telegram series
// design). Deduped per title+episode in auto_post_log detail,
// so re-saving sources never re-posts the same episode.
async function autoPostNewEpisode(title, episodeInfo = {},
  { force = false, fetchImpl = fetch } = {}) {
  try {
    if (!title || title.adult || !isSeriesTitle(title)) return [];
    const settings = await autoPostSettings();
    if (settings.events.new_episode === false && !force) return [];
    const info = episodeInfo && (episodeInfo.episode_number
      || episodeInfo.episode)
      ? episodeInfo : await latestEpisodeInfo(title.id);
    const tag = fmtEpisode(info) || 'episode';
    const jobs = ['telegram', 'facebook', 'discord'].map(
      async (channel) => {
        if (!channelEnabled(settings.channels, channel) && !force)
          return null;
        const claimKey = `new_episode:${title.id}:${channel}:${tag}`;
        if (!force && !claimPost(claimKey)) return null;
        try {
        if (!force && hasDb()) {
          const sent = await q(
            `SELECT 1 FROM auto_post_log WHERE title_id=$1
               AND channel=$2 AND kind='new_episode'
               AND status='sent' AND detail LIKE $3 LIMIT 1`,
            [title.id, channel, `%${tag}%`])
            .catch(() => ({ rows: [] }));
          if (sent.rows[0]) return null;
        }
        const template = channel === 'telegram'
          ? (settings.templates.telegram_series
              || TELEGRAM_SERIES_TEMPLATE)
          : settings.templates[channel];
        const text = renderTemplate(template, title, info);
        const out = await sendToChannel(channel,
          { title, text, kind: 'new_episode', fetchImpl });
        if (out && hasDb())
          await q(`UPDATE auto_post_log SET detail=detail || $1
                   WHERE id=(SELECT max(id) FROM auto_post_log
                     WHERE title_id=$2 AND channel=$3
                       AND kind='new_episode')`,
            [` [${tag}]`, title.id, channel]).catch(() => {});
        return out;
        } finally { inFlightPosts.delete(claimKey); }
      });
    return (await Promise.all(jobs)).filter(Boolean);
  } catch (err) {
    await logPost('telegram', 'new_episode', 'failed',
      `Auto-post error: ${err.message}`, title?.id).catch(() => {});
    return [];
  }
}

// Private admin warning via the admin bot. kind maps to the
// private_alerts toggles; unknown kinds always send (test).
async function sendAdminAlert(kind, message, { fetchImpl = fetch } = {}) {
  try {
    const settings = await autoPostSettings();
    if (kind && settings.private_alerts[normAlertKey(kind)] === false)
      return { channel: 'telegram_admin', ok: false,
        status: 'disabled', detail: `Alert "${kind}" is turned off` };
    const text = renderTemplate(settings.templates.telegram_admin,
      null, { message });
    return await sendToChannel('telegram_admin',
      { text, kind: kind ? `alert_${kind}` : 'alert', fetchImpl });
  } catch (err) {
    return { channel: 'telegram_admin', ok: false, status: 'failed',
      detail: `Admin alert error: ${err.message}` };
  }
}

// Connected truth per channel/role for the admin page. A row
// saved as Ready whose credential fields no longer decrypt
// (encryption-key rotation) is re-checked once here so the card
// stops claiming Connected while every send says not connected.
async function channelStatuses() {
  const out = {};
  for (const channel of ['telegram', 'telegram_admin', 'facebook',
      'discord']) {
    let inst = await channelInstance(channel).catch(() => null);
    if (inst && inst.status === 'ready') {
      const usable = channel.startsWith('telegram')
        ? !!(String(inst.fields.botToken || inst.fields.token || '')
              .trim()
            && chatOf(inst,
              channel === 'telegram_admin' ? 'admin' : 'public'))
        : channel === 'facebook'
          ? !!(inst.fields.pageId && inst.fields.accessToken)
          : !!inst.fields.webhookUrl;
      if (!usable) {
        try {
          const { recheckInstanceById } =
            require('../media/providerRecheck');
          const done = await recheckInstanceById(inst.id);
          if (done) inst = { ...inst, status: done.status,
            check_note: done.note };
        } catch { /* keep saved status below */ }
      }
    }
    out[channel] = inst ? {
      connected: inst.status === 'ready', saved: true,
      status: inst.status,
      instance_id: inst.id, label: inst.label,
      check_note: inst.check_note, last_checked_at: inst.last_checked_at,
      target: channel.startsWith('telegram')
        ? maskTarget(chatOf(inst,
            channel === 'telegram_admin' ? 'admin' : 'public'))
        : channel === 'facebook'
          ? maskTarget(inst.fields.pageId) : null,
      target_set: channel.startsWith('telegram')
        ? !!chatOf(inst, channel === 'telegram_admin' ? 'admin' : 'public')
        : channel === 'facebook' ? !!inst.fields.pageId : false,
    } : { connected: false, saved: false, status: 'not_connected',
      instance_id: null, label: null, check_note: null,
      last_checked_at: null, target: null };
  }
  out.telegram_public = out.telegram;
  return out;
}

// Recent posts in the shape the admin page reads: one entry per
// post event with a per-channel sent map. Raw log rows (one row
// per channel attempt, no `sent`, no `at`) made every badge read
// "Not connected" even for channels that had just posted — the
// exact opposite of the connected cards above them.
function shapeRecentPosts(logRows) {
  const groups = new Map();
  for (const r of logRows || []) {
    const at = r.created_at ? new Date(r.created_at) : null;
    const minute = at && !Number.isNaN(at.getTime())
      ? at.toISOString().slice(0, 16) : '';
    const key = r.title_id
      ? `t:${r.title_id}:${r.kind || ''}:${minute}`
      : `r:${r.id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        id: r.id, title_id: r.title_id || null,
        title: r.title || (r.kind === 'test' ? 'Test post'
          : r.kind && String(r.kind).startsWith('alert')
            ? 'Admin alert' : 'Auto post'),
        kind: r.kind || null,
        at: r.created_at || null, created_at: r.created_at || null,
        sent: { telegram: false, telegram_public: false,
          telegram_admin: false, facebook: false, discord: false },
        statuses: {}, details: {},
      });
    }
    const g = groups.get(key);
    const channel = r.channel === 'telegram' ? 'telegram' : r.channel;
    g.statuses[channel] = r.status;
    if (channel === 'telegram') g.statuses.telegram_public = r.status;
    if (r.detail) g.details[channel] = r.detail;
    if (r.status === 'sent') {
      g.sent[channel] = true;
      if (channel === 'telegram') g.sent.telegram_public = true;
    }
    if (r.created_at && (!g.at || r.created_at > g.at)) {
      g.at = r.created_at; g.created_at = r.created_at;
    }
  }
  return [...groups.values()]
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

module.exports = { DEFAULT_TEMPLATES, AUTO_POST_DEFAULT,
  TELEGRAM_MOVIE_TEMPLATE, TELEGRAM_SERIES_TEMPLATE,
  isLegacyTelegramTemplate, latestEpisodeInfo,
  autoPostSettings, renderTemplate, sendToChannel, autoPostNewTitle,
  autoPostNewEpisode,
  sendAdminAlert, channelStatuses, telegramInstance, shapeRecentPosts,
  normChannelKey, normTemplate, boolOf, channelEnabled, normAlerts,
  normAlertKey, isAdminInstance };
