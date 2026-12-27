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
  const base = `t.status='published' AND t.adult=false AND ${releasedSql('t')} AND ${playableSql('t')} ${typeSql}`;
  // ONE query (v1.0.51, was up to 3 sequential round-trips):
  // tier 1 owner-picked slides, tier 2 hero-flagged, tier 3
  // auto newest — only the best tier that has any slide is
  // returned, exactly the old precedence.
  const { rows } = await q(
    `WITH tiers AS (
       (SELECT ${pubCols('t')}, true AS has_source, 1 AS tier,
               hs.sort_order AS ord
        FROM hero_slides hs JOIN titles t ON t.id=hs.title_id
        WHERE hs.page=$1 AND ${base}
        ORDER BY hs.sort_order LIMIT 5)
       UNION ALL
       (SELECT ${pubCols('t')}, true AS has_source, 2 AS tier,
               NULL::int AS ord
        FROM titles t WHERE ${base} AND t.hero=true
        ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC
        LIMIT 5)
       UNION ALL
       (SELECT ${pubCols('t')}, true AS has_source, 3 AS tier,
               NULL::int AS ord
        FROM titles t WHERE ${base}
        ORDER BY t.published_at DESC NULLS LAST, t.created_at DESC
        LIMIT 5)
     )
     SELECT * FROM tiers
     WHERE tier = (SELECT min(tier) FROM tiers)
     ORDER BY ord NULLS LAST
       , published_at DESC NULLS LAST, created_at DESC
     LIMIT 5`, [page]).catch(() => ({ rows: [] }));
  const tier = rows[0]?.tier;
  const slides = rows.map(({ tier: _t, ord: _o, ...rest }) => rest);
  if (tier === 1) return { slides, auto: false, source: 'picked' };
  if (tier === 2) return { slides, auto: false, source: 'hero_flag' };
  return { slides, auto: slides.length > 0, source: 'auto' };
}
module.exports = { heroForPage, PAGE_TYPES };
