'use strict';
// Admin auto-post: public channels (Telegram public bot / Facebook
// / Discord) + private Telegram admin bot alerts. Real sending via
// services/autopost/autoPost; every attempt is logged.
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { wrap, bad, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { getSetting, mergeSetting, putSetting } =
  require('../../repositories/settings');
const { audit } = require('../../repositories/audit');
const { DEFAULT_TEMPLATES, AUTO_POST_DEFAULT, autoPostSettings,
  renderTemplate, sendToChannel, sendAdminAlert, channelStatuses,
  normChannelKey, normTemplate, shapeRecentPosts, boolOf,
  channelEnabled, normAlerts } =
  require('../../services/autopost/autoPost');

const router = express.Router();
const CHANNELS = ['telegram', 'facebook', 'discord', 'telegram_admin'];
const normChannel = (c) => ({
  telegram: 'telegram', telegram_public: 'telegram',
  'telegram-public': 'telegram',
  telegram_admin: 'telegram_admin', 'telegram-admin': 'telegram_admin',
  admin: 'telegram_admin', facebook: 'facebook', discord: 'discord',
}[String(c || '').toLowerCase()] || null);

router.get('/v1/admin/auto-post', wrap(async (req, res) => {
  noStore(res);
  // Legacy generic Telegram migrates to the public bot and stale
  // unchecked bots get a real getMe/getChat check before the
  // channel cards read their status (one truth with API Keys).
  await require('../../services/media/providerRecheck')
    .healProviderInstances().catch(() => null);
  const settings = await autoPostSettings();
  let recent = [];
  if (hasDb()) {
    const logRows = (await q(`SELECT l.*, t.title FROM auto_post_log l
      LEFT JOIN titles t ON t.id=l.title_id
      ORDER BY l.created_at DESC LIMIT 80`)).rows;
    // Grouped per post event with a per-channel sent map — the
    // same truth as the connected cards (raw log rows made every
    // Recent-posts badge read "Not connected").
    recent = shapeRecentPosts(logRows).slice(0, 20);
  }
  const statuses = hasDb() ? await channelStatuses()
    : Object.fromEntries(CHANNELS.map((c) => [c,
      { connected: false, status: 'not_connected' }]));
  const channelsConnected = Object.fromEntries(
    CHANNELS.map((c) => [c, !!statuses[c].connected]));
  channelsConnected.telegram_public = channelsConnected.telegram;
  const savedOn = (c) => channelEnabled(settings.channels, c);
  res.json({ connected: hasDb(), settings,
    channels_connected: channelsConnected,
    // Two Telegram bots, side by side, each with its own truth.
    telegram: { public: statuses.telegram,
      admin: statuses.telegram_admin },
    telegram_public: { channel: 'telegram_public',
      provider: 'telegram_public',
      instance_id: statuses.telegram.instance_id || null,
      target_set: !!statuses.telegram.target_set,
      connected: !!statuses.telegram.connected,
      status: statuses.telegram.status,
      handle: statuses.telegram.target || null,
      chatId: statuses.telegram.target || null,
      label: statuses.telegram.label || null,
      check_note: statuses.telegram.check_note || null,
      saved: !!statuses.telegram.saved,
      enabled: savedOn('telegram'),
      autoPost: !!statuses.telegram.connected && savedOn('telegram'),
      autoPost_saved: savedOn('telegram') },
    telegram_admin: { channel: 'telegram_admin',
      provider: 'telegram_admin',
      instance_id: statuses.telegram_admin.instance_id || null,
      target_set: !!statuses.telegram_admin.target_set,
      connected: !!statuses.telegram_admin.connected,
      status: statuses.telegram_admin.status,
      chatId: statuses.telegram_admin.target || null,
      handle: statuses.telegram_admin.target || null,
      label: statuses.telegram_admin.label || null,
      check_note: statuses.telegram_admin.check_note || null,
      saved: !!statuses.telegram_admin.saved,
      enabled: savedOn('telegram_admin'),
      autoPost: !!statuses.telegram_admin.connected
        && savedOn('telegram_admin'),
      autoPost_saved: savedOn('telegram_admin') },
    channel_statuses: statuses,
    recent_posts: recent, recent,
    items: CHANNELS.map((channel) => ({
      channel, connected: !!statuses[channel].connected,
      saved: !!statuses[channel].saved,
      instance_id: statuses[channel].instance_id || null,
      status: statuses[channel].status,
      check_note: statuses[channel].check_note || null,
      label: statuses[channel].label || null,
      target: statuses[channel].target || null,
      enabled: savedOn(channel),
      autoPost: !!statuses[channel].connected && savedOn(channel),
      autoPost_saved: savedOn(channel) })),
    triggers: { newTitle: settings.events.new_title !== false,
      newEpisode: settings.events.new_episode !== false,
      comingSoon: settings.events.coming_soon !== false },
    templates: settings.templates,
    default_templates: DEFAULT_TEMPLATES,
    alerts: settings.private_alerts });
}));

// Settings save: templates merge per channel and newlines are
// stored verbatim (never trimmed/flattened).
router.get('/v1/admin/auto-post/settings', wrap(async (req, res) => {
  noStore(res);
  const s = await getSetting('auto_post', AUTO_POST_DEFAULT);
  res.json({ connected: s.connected, source: s.source,
    settings: await autoPostSettings(),
    default_templates: DEFAULT_TEMPLATES });
}));
router.put('/v1/admin/auto-post/settings', requireDb, wrap(async (req, res) => {
  const current = (await getSetting('auto_post', AUTO_POST_DEFAULT)).value || {};
  const b = req.body || {};
  if (JSON.stringify(b).length > 65536)
    return bad(res, 'Auto-post settings are too large');
  const merged = { ...current };
  for (const k of ['events', 'private_alerts', 'alerts', 'triggers'])
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]))
      merged[k] = { ...(current[k] || {}),
        ...Object.fromEntries(Object.entries(b[k]).slice(0, 30)
          .map(([key, v]) => [String(key).slice(0, 60),
            boolOf(v, true)])) };
  if (b.templates && typeof b.templates === 'object')
    merged.templates = { ...(current.templates || {}),
      ...Object.fromEntries(Object.entries(b.templates).map(([k, v]) =>
        [normChannelKey(k), normTemplate(v)])) };
  if (b.channels && typeof b.channels === 'object')
    merged.channels = { ...(current.channels || {}),
      ...Object.fromEntries(Object.entries(b.channels).map(([k, v]) =>
        [normChannelKey(k),
          { ...(typeof v === 'object' && v ? v : {}),
            enabled: boolOf(v, true) }])) };
  const saved = await putSetting('auto_post', merged);
  await audit(req, 'settings', 'auto_post settings saved');
  res.json({ connected: true, source: 'saved', settings: saved,
    effective: await autoPostSettings() });
}));

async function runTest(req, res, channelRaw, kind) {
  const channel = normChannel(channelRaw)
    || (kind === 'alert' ? 'telegram_admin' : 'telegram');
  const settings = await autoPostSettings();
  let out;
  if (kind === 'alert' || channel === 'telegram_admin') {
    out = await sendAdminAlert(null,
      '✅ Test alert from StreamX admin — the private admin bot is working.');
  } else {
    const sample = { title: 'Test Title', type: 'movie',
      release_date: `${new Date().getFullYear()}-01-01`,
      runtime_minutes: 125, age_rating: '13+',
      tmdb_rating: 8.5, genres: ['Drama', 'Thriller'],
      languages: ['Bangla'], dub_languages: [],
      qualities: ['1080p', '720p'],
      story: 'This is a test post from StreamX admin.',
      sx_id: 'SX1001', slug: 'test-title', poster_url: null };
    out = await sendToChannel(channel, { title: sample,
      text: renderTemplate(settings.templates[channel], sample),
      kind: 'test' });
  }
  await audit(req, 'settings',
    kind === 'alert' ? 'Test admin alert' : 'Auto-post test',
    `${channel}: ${out.status}`);
  if (!out.ok) {
    // Not ready (missing/failed/unchecked key) = not_connected to
    // the admin UI, with the real status+reason in result/detail.
    const notReady = ['not_connected', 'failed', 'unchecked']
      .includes(out.status);
    return res.status(notReady ? 501 : 502).json({
      ok: false, error: out.detail,
      code: notReady ? 'not_connected' : out.status,
      status: out.status, channel, result: out });
  }
  return res.json({ ok: true, connected: true, channel,
    status: 'sent', detail: out.detail, result: out });
}
router.post('/v1/admin/auto-post/test', requireDb, wrap(async (req, res) =>
  runTest(req, res, (req.body || {}).channel, 'test')));
router.post('/v1/admin/auto-post/test-alert', requireDb,
  wrap(async (req, res) => runTest(req, res, 'telegram_admin', 'alert')));

// Frontend save dispatch: POST /v1/admin/auto-post { action, ... }
router.post('/v1/admin/auto-post', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  const cur = (await getSetting('auto_post', AUTO_POST_DEFAULT)).value || {};
  const save = async (patch, label) => {
    const saved = await mergeSetting('auto_post', patch, AUTO_POST_DEFAULT);
    await audit(req, 'settings', label);
    return res.json({ ok: true, connected: true, settings: saved,
      effective: await autoPostSettings() });
  };
  if (b.action === 'channel-toggle') {
    const channel = normChannel(b.channel);
    if (!channel) return bad(res, 'Unknown channel');
    const on = boolOf(b.on ?? b.enabled, false);
    if (on) {
      const statuses = await channelStatuses();
      if (!statuses[channel].connected)
        return res.status(409).json({
          error: `${channel} is not connected — add and verify its key in API Keys before turning auto-post on`
            + (statuses[channel].check_note
              ? ` (${statuses[channel].check_note})` : ''),
          code: 'not_connected', channel,
          status: statuses[channel].status });
    }
    return save({ channels: { ...(cur.channels || {}),
      [channel]: { ...(cur.channels?.[channel] || {}), enabled: on } } },
      'Auto-post channel saved');
  }
  if (b.action === 'triggers') {
    const t = b.triggers || {};
    return save({ triggers: t, events: { new_title: t.newTitle !== false,
      new_episode: t.newEpisode !== false, coming_soon: t.comingSoon !== false } },
      'Auto-post triggers saved');
  }
  if (b.action === 'template' || b.action === 'save-template') {
    // telegram_series is its own template key (series/episode
    // post), not a channel — save it under its exact key.
    const channel = ['telegram_series', 'telegram_movie']
      .includes(String(b.channel || '').toLowerCase())
      ? String(b.channel).toLowerCase() : normChannel(b.channel);
    if (!channel) return bad(res, 'Unknown channel');
    // Verbatim, newlines included (DB stores them as \n in JSON);
    // CRLF folds and a literal "\n" becomes a real newline.
    return save({ templates: { ...(cur.templates || {}),
      [channel]: normTemplate(b.template ?? b.text ?? '') } },
      'Auto-post template saved');
  }
  if (b.action === 'alerts') {
    // Display labels ("Processing failed") and snake_case keys
    // are the same switch; store one normalized truth.
    const alerts = normAlerts(b.alerts || {});
    return save({ alerts, private_alerts: alerts },
      'Auto-post alerts saved');
  }
  if (b.action === 'test-post' || b.action === 'test')
    return runTest(req, res, b.channel,
      normChannel(b.channel) === 'telegram_admin' ? 'alert' : 'test');
  if (['test-alert', 'test-admin-alert', 'admin-alert-test']
      .includes(b.action))
    return runTest(req, res, 'telegram_admin', 'alert');
  return bad(res, `Unknown auto-post action: ${b.action || '(none)'}`);
}));

module.exports = router;
