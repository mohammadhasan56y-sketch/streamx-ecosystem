'use strict';
// Admin rows + hero slides.
const express = require('express');
const { hasDb, q, withTransaction } = require('../../repositories/db');
const { wrap, notConnected, bad, noStore } = require('../../utils/http');
const { isUuid } = require('../../utils/validation');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, putSetting, mergeSetting } = require('../../repositories/settings');
const { playableSql } = require('../../services/catalog/titleStatus');
const { heroForPage } = require('../../services/catalog/hero');

const router = express.Router();

/* -------------------------------------------------------------------- rows */
router.get('/v1/admin/rows', wrap(async (req, res) => {
  noStore(res);
  if (!hasDb()) return notConnected(res, { hero: null, structure: null });
  // No ?page = every page's rows; ?page= filters to that page.
  // Count = preview = public: the row's VISIBLE set (computed
  // for New/Trending/Top 10 BD/OTT/Upcoming/animation rows,
  // placement for the rest), one-card-one-row per page applied,
  // showing/waiting from the effective minimum. placed_count
  // keeps the raw placement number for the owner to see.
  const page = req.query.page || null;
  const computed = require('../../services/catalog/computedRows');
  // Removed rows (New on StreamX / New Animation, any
  // *-new-on-streamx twin, and the personal rows removed with
  // user accounts) never list again, even before the delete
  // migration runs on this DB.
  const { rows } = await q(
    `SELECT r.*,
       (SELECT count(*) FROM title_rows tr WHERE tr.row_id=r.id)::int
         AS placed_count
     FROM rows r WHERE ($1::text IS NULL OR r.page=$1)
       AND r.slug NOT IN ('new-on-streamx','new-animation',
                          'animation-new-on-streamx','for-you',
                          'continue-watching','because-you-watched')
       AND r.slug NOT LIKE '%-new-on-streamx'
     ORDER BY r.page, r.sort_order`, [page]);

  // Parallel per page + balanced allocation: the admin count/
  // preview is exactly the public row (computedRows truth).
  const byPageDefs = new Map();
  for (const row of rows) {
    if (!byPageDefs.has(row.page)) byPageDefs.set(row.page, []);
    byPageDefs.get(row.page).push(row);
  }
  const items = [];
  const byPage = new Map();
  // Pages build in parallel (was one page at a time).
  const builtPages = await Promise.all(
    [...byPageDefs].map(async ([pg, defs]) =>
      [pg, await computed.buildPageRows(defs,
        { limit: 200, diagnostic: true })]));
  for (const [pg, built] of builtPages) {
    for (const item of built) {
      item.on = item.enabled;
      item.titles = item.titles.slice(0, 50).map((t) => ({ ...t,
        sxId: t.sx_id, poster: t.poster_url, banner: t.banner_url,
        // Playable = Ready only: an unreleased title in the
        // Upcoming preview may hold a saved source, but it is
        // not playable until release day.
        playable: t.effective_status === 'ready' }));
      item.title_count = item.count;
      item.preview = item.titles;
      items.push(item);
    }
    byPage.set(pg, built);
  }
  const statsFor = (list) => ({
    showing: list.filter((r) => r.state === 'showing').length,
    waiting: list.filter((r) => r.state === 'waiting').length,
    off: list.filter((r) => r.state === 'off').length,
    total: list.length });
  const statsByPage = {};
  for (const [p, list] of byPage) statsByPage[p] = statsFor(list);
  // Default stats = the page asked for, else home (the admin
  // default tab) — never a sum across pages.
  const stats = statsFor(byPage.get(page || 'home') || items);

  const [heroSetting, structure, heroPages, titles] =
    await Promise.all([
      getSetting('hero', {}).then((r) => r.value),
      getSetting('rows_structure', {}).then((r) => r.value),
      Promise.all(['home', 'movies', 'series', 'animation']
        .map(async (p) => [p, await heroForPage(p)])),
      q(`SELECT id,title,sx_id,type,poster_url AS poster,
           banner_url AS banner, status, release_date,
           ${playableSql('titles')} AS has_source,
           ${require('../../services/catalog/titleStatus')
             .brokenTitleSql('titles')} AS broken
         FROM titles
         WHERE status IN ('published','upcoming')
           AND adult=false
         ORDER BY updated_at DESC LIMIT 200`)
        .then((r) => r.rows.map((t) => {
          const future = t.release_date
            && String(t.release_date instanceof Date
              ? t.release_date.toISOString() : t.release_date)
              .slice(0, 10) > new Date().toISOString().slice(0, 10);
          const playable = !!t.has_source && !t.broken && !future
            && t.status === 'published';
          return { ...t, sxId: t.sx_id, playable,
            has_source: playable, upcoming: !!future
              || t.status === 'upcoming' };
        })),
    ]);
  const hero = {};
  for (const [p, h] of heroPages)
    hero[p] = { on: heroSetting[p] !== false, auto: h.auto,
      source: h.source,
      slides: h.slides.map((t) => t.id),
      slide_titles: h.slides.map((t) => ({ id: t.id, title: t.title,
        sx_id: t.sx_id, sxId: t.sx_id, poster: t.poster_url,
        banner: t.banner_url, has_source: true, playable: true })) };
  res.json({ connected: true, items, stats,
    stats_by_page: statsByPage, statsByPage,
    hero, titles,
    structure: { ...structure,
      serialList: structure.serialList ?? structure.movies_view === 'serial',
      searchFilters: structure.searchFilters ?? structure.search_filters ?? true } });
}));
router.put('/v1/admin/rows/:id', requireDb, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return bad(res, 'Row id is not valid');
  const b = req.body || {};
  const enabled = typeof b.enabled === 'boolean' ? b.enabled : undefined;
  const min_titles = b.min_titles === undefined ? undefined
    : Math.min(1000, Math.max(0, parseInt(b.min_titles, 10) || 0));
  const sort_order = b.sort_order === undefined ? undefined
    : Math.min(10000, Math.max(-10000, parseInt(b.sort_order, 10) || 0));
  const name = b.name === undefined ? undefined
    : String(b.name).trim().slice(0, 120) || undefined;
  const { rows } = await q(
    `UPDATE rows SET enabled=COALESCE($1,enabled), min_titles=COALESCE($2,min_titles),
       sort_order=COALESCE($3,sort_order), name=COALESCE($4,name)
     WHERE id=$5 RETURNING *`,
    [enabled ?? null, min_titles ?? null, sort_order ?? null, name ?? null, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Row not found' });
  await audit(req, 'settings', 'Row updated', rows[0].name);
  res.json({ connected: true, item: rows[0] });
}));
router.put('/v1/admin/rows-structure', requireDb, wrap(async (req, res) => {
  const current = (await getSetting('rows_structure', {})).value;
  const saved = await putSetting('rows_structure', { ...current, ...(req.body || {}) });
  res.json({ connected: true, structure: saved });
}));
// Hero: replace slide list for a page (max 5) + on/off toggle.
router.put('/v1/admin/hero/:page', requireDb, wrap(async (req, res) => {
  const page = req.params.page;
  if (!['home', 'movies', 'series', 'animation'].includes(page))
    return bad(res, 'Unknown hero page');
  const { title_ids, enabled } = req.body || {};
  if (Array.isArray(title_ids)) {
    if (title_ids.length > 5) return bad(res, 'Hero holds at most 5 slides');
    // Dedupe + one transaction: duplicate ids used to violate
    // the unique key AFTER the delete, leaving no slides.
    const ids = [...new Set(title_ids.filter(isUuid))];
    await withTransaction(async (tq) => {
      await tq('DELETE FROM hero_slides WHERE page=$1', [page]);
      for (const [i, titleId] of ids.entries())
        // Adult titles can never be hero slides.
        await tq(`INSERT INTO hero_slides (page,title_id,sort_order)
                  SELECT $1,id,$3 FROM titles
                  WHERE id=$2 AND adult=false`,
          [page, titleId, i]);
    });
  }
  if (enabled !== undefined) {
    const hero = (await getSetting('hero', {})).value;
    await putSetting('hero', { ...hero, [page]: !!enabled });
  }
  await audit(req, 'settings', 'Hero updated', page);
  const slides = await q(
    `SELECT h.sort_order,t.id AS title_id,t.title,t.sx_id,t.banner_url
     FROM hero_slides h JOIN titles t ON t.id=h.title_id
     WHERE h.page=$1 AND t.adult=false ORDER BY h.sort_order`, [page]);
  res.json({ connected: true, hero: { page, slides: slides.rows } });
}));

// Frontend save dispatch: POST /v1/admin/rows { action, ... }
router.post('/v1/admin/rows', requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.action === 'hero') {
    const page = String(b.page || 'home').toLowerCase();
    if (!['home', 'movies', 'series', 'animation'].includes(page))
      return bad(res, 'Unknown hero page');
    const ids = [...new Set(
      (Array.isArray(b.slides) ? b.slides : []).filter(isUuid))].slice(0, 5);
    await withTransaction(async (tq) => {
      await tq('DELETE FROM hero_slides WHERE page=$1', [page]);
      for (const [i, titleId] of ids.entries())
        await tq(`INSERT INTO hero_slides (page,title_id,sort_order)
                  SELECT $1,id,$3 FROM titles
                  WHERE id=$2 AND adult=false
                  ON CONFLICT (page,title_id) DO UPDATE SET sort_order=EXCLUDED.sort_order`,
          [page, titleId, i]);
    });
    const hero = (await getSetting('hero', {})).value;
    await putSetting('hero', { ...hero, [page]: b.on !== false });
    await audit(req, 'settings', 'Hero saved', page);
    return res.json({ ok: true, connected: true, hero: { page, on: b.on !== false, slides: ids } });
  }
  if (b.action === 'row-toggle' || b.action === 'row-min') {
    if (!b.name) return bad(res, 'name is required');
    const slug = String(b.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    // A removed row must not be toggled back into existence.
    if (require('../../services/catalog/computedRows')
        .isRemovedRowSlug(slug))
      return bad(res, 'That row was removed');
    const col = b.action === 'row-toggle' ? 'enabled' : 'min_titles';
    const val = b.action === 'row-toggle' ? !!b.on
      : Math.max(0, parseInt(b.minTitles ?? b.min_titles) || 0);
    // Page-scoped when the caller names a page: same-named rows
    // on other pages must not toggle together.
    const pageFilter = ['home', 'movies', 'series', 'animation']
      .includes(b.page) ? b.page : null;
    let { rows } = await q(
      `UPDATE rows SET ${col}=$1
       WHERE (name=$2 OR slug=$3)
         AND ($4::text IS NULL OR page=$4) RETURNING *`,
      [val, String(b.name).slice(0, 120), slug, pageFilter]);
    if (!rows[0]) {
      // Animation row names belong to the animation page even when
      // the toggle sends no page (else they were created on home
      // and animation titles could never count in them).
      const page = ['home', 'movies', 'series', 'animation']
        .includes(b.page) ? b.page
        : /animation/i.test(String(b.name)) ? 'animation' : 'home';
      ({ rows } = await q(
        `INSERT INTO rows (slug,name,page,${col}) VALUES ($1,$2,$4,$3)
         ON CONFLICT (slug) DO UPDATE SET ${col}=EXCLUDED.${col}
         RETURNING *`,
        [slug, b.name, val, page]));
    }
    await audit(req, 'settings', `Row ${b.action}`, b.name);
    return res.json({ ok: true, connected: true, item: rows[0] });
  }
  if (b.action === 'row-order') {
    // Prototype Rows drag-order (owner 2026-12-27): the admin
    // sends the full row-name sequence for one page; sort_order
    // is rewritten in that sequence. Public pages already read
    // ORDER BY sort_order, so the saved order is the site order.
    // A name with no row yet is inserted (same as row-toggle) so
    // ordering a computed-only row still sticks. Removed rows
    // can never be ordered back into existence.
    const page = ['home', 'movies', 'series', 'animation']
      .includes(b.page) ? b.page : 'home';
    const names = [...new Set((Array.isArray(b.names) ? b.names : [])
      .map((n) => String(n || '').trim().slice(0, 120)).filter(Boolean))]
      .slice(0, 200);
    if (!names.length) return bad(res, 'names is required');
    const { isRemovedRowSlug } = require('../../services/catalog/computedRows');
    await withTransaction(async (tq) => {
      for (const [i, name] of names.entries()) {
        const slug = name.toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (isRemovedRowSlug(slug)) continue;
        const upd = await tq(
          `UPDATE rows SET sort_order=$1
           WHERE (name=$2 OR slug=$3) AND page=$4 RETURNING id`,
          [i, name, slug, page]);
        if (!upd.rows[0]) {
          await tq(
            `INSERT INTO rows (slug,name,page,sort_order)
             VALUES ($1,$2,$3,$4)
             ON CONFLICT (slug) DO UPDATE
               SET sort_order=EXCLUDED.sort_order`,
            [slug, name, page, i]);
        }
      }
    });
    await audit(req, 'settings', 'Row order saved', page);
    return res.json({ ok: true, connected: true, page, count: names.length });
  }
  if (b.action === 'structure') {
    const { action, ...rest } = b;
    const saved = await mergeSetting('rows_structure', { ...rest,
      movies_view: rest.serialList ? 'serial' : 'rows',
      series_view: rest.serialList ? 'serial' : 'rows',
      search_filters: rest.searchFilters !== false });
    await audit(req, 'settings', 'Rows structure saved');
    return res.json({ ok: true, connected: true, structure: saved });
  }
  if (b.action === 'new-collection') {
    if (!b.name) return bad(res, 'name is required');
    const cur = (await getSetting('collections', { names: [] })).value;
    const names = [...new Set([...(cur.names || []),
      String(b.name).trim().slice(0, 120)])].slice(0, 500);
    await putSetting('collections', { names });
    await audit(req, 'content', 'Collection created', b.name);
    return res.json({ ok: true, connected: true, collections: names });
  }
  return bad(res, `Unknown rows action: ${b.action || '(none)'}`);
}));

module.exports = router;
