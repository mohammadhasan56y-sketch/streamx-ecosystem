'use strict';
// Hero slides for a page, max 5, playable titles only (published,
// not adult, has a playable source). Order of truth:
//   1. slides the owner picked in Rows (hero_slides)
//   2. titles flagged hero=true in Add Content
//   3. auto-fill: most recently published playable titles
const { q } = require('../../repositories/db');
const { pubCols } = require('./publicTitles');
const { playableSql, releasedSql } = require('./titleStatus');
const { typeConditionSql } = require('./animationSql');

// Animation isolation: home hero is Movie+Series only; animation
// titles appear ONLY on the animation page (hero/rows/catalog).
// Type alone is not the truth — a movie/series carrying the
// Animation genre (or an Animation special category) is
// Animation too, so the section condition folds those signals
// in (owner v1.0.34). Hero exists only for these four pages;
// Explore All / OTT never ask for one.
const PAGE_TYPES = { home: ['movie', 'series'], movies: ['movie'], series: ['series'],
  animation: ['animation_movie', 'animation_series'] };

async function heroForPage(page) {
  const types = PAGE_TYPES[page] || null;
  const typeSql = types ? `AND ${typeConditionSql(types)}` : '';
  const params = [];
  const base = `t.status='published' AND t.adult=false AND ${releasedSql('t')} AND ${playableSql('t')} ${typeSql}`;
  const picked = await q(
    `SELECT ${pubCols('t')}, true AS has_source, hs.sort_order
     FROM hero_slides hs JOIN titles t ON t.id=hs.title_id
     WHERE hs.page=$1 AND ${base}
     ORDER BY hs.sort_order LIMIT 5`, [page]);
  if (picked.rows.length)
    return { slides: picked.rows, auto: false, source: 'picked' };
  const flagged = await q(
    `SELECT ${pubCols('t')}, true AS has_source FROM titles t
     WHERE ${base} AND t.hero=true
     ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC LIMIT 5`, params);
  if (flagged.rows.length)
    return { slides: flagged.rows, auto: false, source: 'hero_flag' };
  const auto = await q(
    `SELECT ${pubCols('t')}, true AS has_source FROM titles t
     WHERE ${base}
     ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC LIMIT 5`, params);
  return { slides: auto.rows, auto: auto.rows.length > 0, source: 'auto' };
}
module.exports = { heroForPage, PAGE_TYPES };
