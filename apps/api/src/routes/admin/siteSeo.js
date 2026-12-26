'use strict';
// Admin site/SEO settings + branding + analytics.
// Owner 2026-12-25: no sitemap/address management in admin —
// the ONE public sitemap.xml builds itself from the catalog
// (services/catalog/sitemap, public route); admin never
// computes or regenerates it, so this page loads fast.
// Brand fields (favicon/logo/wordmark/watermark) and the GA
// measurement ID live in the 'site' setting; the public site reads
// them from GET /v1/public/site-config. GA also syncs with the
// google_analytics API-key instance (one value, two doors).
const express = require('express');
const { hasDb, q } = require('../../repositories/db');
const { wrap, bad, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, mergeSetting } =
  require('../../repositories/settings');
const { settingsSection } = require('./settingsSection');
const { domainStatus } = require('../../config/domainStatus');

const router = express.Router();

const BRAND_KEYS = {
  faviconUrl: 'favicon_url', logoUrl: 'logo_url',
  wordmarkUrl: 'wordmark_url', watermarkUrl: 'watermark_url',
};
function brandOf(site) {
  const v = site || {};
  const brand = {};
  for (const [camel, snake] of Object.entries(BRAND_KEYS))
    brand[camel] = v[camel] ?? v[snake] ?? null;
  brand.favicon_url = brand.faviconUrl;
  brand.logo_url = brand.logoUrl;
  brand.watermark_url = brand.watermarkUrl;
  brand.wordmark_url = brand.wordmarkUrl;
  return brand;
}
function brandPatch(brand) {
  const patch = {};
  for (const [camel, snake] of Object.entries(BRAND_KEYS)) {
    const val = brand?.[camel] ?? brand?.[snake];
    if (val !== undefined) {
      patch[camel] = val || null;
      patch[snake] = val || null;
    }
  }
  return patch;
}
// Brand URLs land in public site-config: only http(s), site-
// relative, or bounded data-image values may be stored (a
// javascript: logo URL would be a stored-XSS vector).
function brandUrlError(brand) {
  const { isSafeDisplayUrl } = require('../../utils/validation');
  for (const [camel, snake] of Object.entries(BRAND_KEYS)) {
    const val = brand?.[camel] ?? brand?.[snake];
    if (val === undefined || val === null || val === '') continue;
    const v = String(val);
    const ok = (v.length <= 2048 && isSafeDisplayUrl(v))
      || (/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/
          .test(v) && v.length <= 1500000);
    if (!ok) return `${camel} must be an http(s) or site-relative image URL`;
  }
  return null;
}
const gaIdOf = (site) => site?.googleAnalyticsId
  ?? site?.google_analytics_id ?? site?.ga_measurement_id
  ?? site?.measurementId ?? null;
// Telegram one value, two doors (like GA): the Site/SEO field
// and the public Telegram bot's channel in API Keys. Reading
// fills an empty field from the bot; saving the field updates
// the bot's channel (merge, never wipe the token).
const telegramOf = (site) => String(site?.telegram
  ?? site?.telegram_url ?? site?.telegramUrl
  ?? site?.telegram_handle ?? '').trim();
async function telegramFromBot() {
  const { providerInstance } =
    require('../../services/media/providerInstances');
  const inst = await providerInstance('telegram').catch(() => null);
  return inst?.status === 'ready'
    ? String(inst.fields.channel || '').trim() : '';
}
async function syncTelegramInstance(handle) {
  if (!handle) return null;
  const { encryptValue } = require('../../utils/crypto');
  const { invalidateProviderInstances } =
    require('../../services/media/providerInstances');
  const { telegramInstance } =
    require('../../services/autopost/autoPost');
  const inst = await telegramInstance('public').catch(() => null);
  if (!inst) return null; // no bot yet: field alone is the truth
  const existing = (await q(
    `SELECT id,fields_encrypted,masked FROM api_keys WHERE id=$1`,
    [inst.id])).rows[0];
  if (!existing) return null;
  const encrypted = JSON.stringify(
    { ...(existing.fields_encrypted || {}),
      channel: encryptValue(handle) });
  const masked = JSON.stringify(
    { ...(existing.masked || {}), channel: handle });
  const { rows } = await q(
    `UPDATE api_keys SET fields_encrypted=$1,masked=$2
     WHERE id=$3 RETURNING id,provider,label,status`,
    [encrypted, masked, inst.id]);
  invalidateProviderInstances('telegram');
  return rows[0] || null;
}

/* ---------------------------------------------------------------- site/SEO */
router.get('/v1/admin/site-seo', wrap(async (req, res) => {
  noStore(res);
  const [site, seo, pages] = await Promise.all([
    getSetting('site', {}), getSetting('seo', {}), getSetting('pages', {})]);
  const domain = domainStatus();
  const brand = brandOf(site.value);
  let gaId = gaIdOf(site.value);
  const { providerInstance } =
    require('../../services/media/providerInstances');
  const gaInst = await providerInstance('google-analytics')
    .catch(() => null);
  if (!gaId && gaInst?.status === 'ready')
    // GA two doors, one value: saved as an API-key instance but
    // not yet in the site setting — Site/SEO shows the same ID.
    gaId = gaInst.fields.measurementId
      || gaInst.fields.measurement_id || null;
  const indexNow = await providerInstance('indexnow')
    .catch(() => null);
  const telegram = telegramOf(site.value)
    || await telegramFromBot();
  // Honest SEO states: the REAL instance/domain truth wins
  // over any stale saved label (a saved "ready" must not
  // claim IndexNow/GA/sitemap live when nothing is
  // connected). The owner's saved value rides along as
  // *_setting for reference only.
  const gaValid = !!gaId && /^G-[A-Z0-9]{4,}$/i.test(String(gaId))
    && (!gaInst || gaInst.status === 'ready'
      || !gaInst.fields?.measurementId
      && !gaInst.fields?.measurement_id);
  const indexNowStatus = indexNow?.status === 'ready' ? 'ready'
    : indexNow ? indexNow.status : 'not_connected';
  const seoOut = { ...seo.value,
    structuredData: 'ready', structured_data: 'ready',
    indexNow: indexNowStatus, index_now: indexNowStatus,
    indexNow_setting: seo.value.indexNow ?? null,
    indexnow_connected: indexNowStatus === 'ready',
    indexnow_note: indexNowStatus === 'ready' ? null
      : indexNow ? (indexNow.check_note
          || 'IndexNow key saved but not verified yet')
        : 'IndexNow not connected \u2014 add its key in API Keys',
    analytics: gaValid ? 'ready' : 'not_connected',
    analytics_setting: seo.value.analytics ?? null,
    ga_connected: gaValid,
    ga_status: gaValid ? 'ready'
      : gaInst ? gaInst.status : 'not_connected',
    ga_last_checked_at: gaInst?.last_checked_at || null,
    ga_note: gaValid ? null
      : gaInst && gaInst.status !== 'ready'
        ? `Google Analytics instance is ${gaInst.status}`
          + (gaInst.check_note ? ` — ${gaInst.check_note}` : '')
        : gaId ? 'Saved GA ID is not a valid G- measurement ID'
        : 'Google Analytics not connected \u2014 add the measurement ID here or in API Keys' };
  res.json({ connected: site.connected,
    site: { ...site.value, ...brand,
      name: site.value.name ?? site.value.site_name ?? 'StreamX',
      telegram, telegram_url: telegram,
      googleAnalyticsId: gaId, google_analytics_id: gaId,
      ga_measurement_id: gaId },
    telegram,
    brand, googleAnalyticsId: gaId, google_analytics_id: gaId,
    ga_measurement_id: gaId,
    seo: seoOut,
    // Terms/Privacy/DMCA/Help default-filled, never blank;
    // pages_source says saved vs default per page.
    ...(() => { const { pagesWithDefaults } =
        require('../../services/catalog/legalPages');
      const filled = pagesWithDefaults(pages.value);
      return { pages: filled.pages, docs: filled.pages,
        pages_source: filled.sources,
        docs_source: filled.sources }; })(),
    domain_connected: domain.domain_connected,
    environment: domain.environment, live: domain.live,
    });
}));
settingsSection(router, '/v1/admin/site-seo/site', 'site', {});
settingsSection(router, '/v1/admin/site-seo/seo', 'seo', {});
settingsSection(router, '/v1/admin/site-seo/pages', 'pages', {});

// GA sync: site setting <-> google_analytics API-key instance.
async function syncGaInstance(gaId) {
  if (!gaId) return null;
  const { encryptValue } = require('../../utils/crypto');
  const { checkProvider } = require('../../services/media/providerCheck');
  const { invalidateProviderInstances } =
    require('../../services/media/providerInstances');
  const check = await checkProvider('google-analytics',
    { measurementId: gaId });
  const existing = (await q(
    `SELECT id,fields_encrypted,masked FROM api_keys
     WHERE provider IN ('google-analytics','google_analytics')
     ORDER BY created_at ASC LIMIT 1`)).rows[0];
  // Merge, never wipe: an apiSecret/propertyId saved on the GA
  // card survives a Site/SEO measurement-ID save (and vice versa
  // the card save mirrors the ID into the site setting).
  const encrypted = JSON.stringify(
    { ...(existing?.fields_encrypted || {}),
      measurementId: encryptValue(gaId) });
  const masked = JSON.stringify(
    { ...(existing?.masked || {}), measurementId: gaId });
  let row;
  if (existing) {
    ({ rows: [row] } = await q(
      `UPDATE api_keys SET fields_encrypted=$1,masked=$2,status=$3,
         check_note=$4,last_checked_at=now() WHERE id=$5
       RETURNING id,provider,label,status,check_note`,
      [encrypted, masked, check.status, check.note, existing.id]));
  } else {
    ({ rows: [row] } = await q(
      `INSERT INTO api_keys (provider,label,fields_encrypted,masked,
         status,check_note,last_checked_at)
       VALUES ('google-analytics','Google Analytics One',$1,$2,$3,$4,now())
       RETURNING id,provider,label,status,check_note`,
      [encrypted, masked, check.status, check.note]));
  }
  invalidateProviderInstances('google-analytics');
  return { ...row, provider: 'google_analytics', check };
}

// Frontend save dispatch: POST /v1/admin/site-seo { action, ... }
router.post('/v1/admin/site-seo', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'site') {
    const site = b.site || {};
    const brandErr = brandUrlError(site.brand || site);
    if (brandErr) return bad(res, brandErr);
    const patch = { ...site, ...brandPatch(site.brand || site),
      site_name: String(site.name ?? site.site_name ?? 'StreamX')
        .slice(0, 120) };
    const telegram = telegramOf(site)
      || telegramOf(b);
    if (telegram) {
      patch.telegram = telegram;
      patch.telegram_url = telegram;
    }
    const gaId = gaIdOf(site);
    if (gaId !== null && gaId !== undefined) {
      patch.googleAnalyticsId = gaId || null;
      patch.google_analytics_id = gaId || null;
      patch.ga_measurement_id = gaId || null;
    }
    const saved = await mergeSetting('site', patch);
    // GA + Telegram in a site save sync their API-key instances.
    const instance = gaId ? await syncGaInstance(
      String(gaId).trim().toUpperCase()).catch(() => null) : null;
    const telegramInstance = telegram
      ? await syncTelegramInstance(telegram).catch(() => null)
      : null;
    await audit(req, 'settings', 'Site settings saved');
    return res.json({ ok: true, connected: true, site: saved,
      brand: brandOf(saved), instance,
      telegram: telegram || telegramOf(saved),
      telegram_instance: telegramInstance });
  }
  if (b.action === 'brand') {
    const brandErr = brandUrlError(b.brand || b);
    if (brandErr) return bad(res, brandErr);
    const saved = await mergeSetting('site', brandPatch(b.brand || b));
    await audit(req, 'settings', 'Brand assets saved');
    return res.json({ ok: true, connected: true, site: saved,
      brand: brandOf(saved) });
  }
  if (b.action === 'analytics') {
    const gaId = String(b.googleAnalyticsId ?? b.google_analytics_id
      ?? b.ga_measurement_id ?? b.measurementId ?? '').trim()
      .toUpperCase() || null;
    if (gaId && !/^G-[A-Z0-9]{4,}$/.test(gaId))
      return bad(res, 'Google Analytics measurement ID must look like G-XXXXXXXXXX');
    const saved = await mergeSetting('site', {
      googleAnalyticsId: gaId, google_analytics_id: gaId,
      ga_measurement_id: gaId });
    const instance = gaId ? await syncGaInstance(gaId) : null;
    await audit(req, 'settings', 'Analytics settings saved');
    return res.json({ ok: true, connected: true, site: saved,
      googleAnalyticsId: gaId, google_analytics_id: gaId,
      ga_measurement_id: gaId, instance,
      check: instance?.check || null });
  }
  if (b.action === 'seo') {
    const saved = await mergeSetting('seo', b.seo || {});
    await audit(req, 'settings', 'SEO settings saved');
    return res.json({ ok: true, connected: true, seo: saved });
  }
  if (b.action === 'doc') {
    if (!['terms', 'privacy', 'dmca', 'help'].includes(b.id))
      return bad(res, 'Unknown document');
    const saved = await mergeSetting('pages',
      { [b.id]: String(b.text || '').slice(0, 100000) });
    await audit(req, 'settings', 'Legal page saved', b.id);
    return res.json({ ok: true, connected: true, docs: saved });
  }
  return bad(res, `Unknown site-seo action: ${b.action || '(none)'}`);
}));

module.exports = router;
module.exports.brandOf = brandOf;
module.exports.gaIdOf = gaIdOf;
