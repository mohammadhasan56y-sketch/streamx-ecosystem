'use strict';
// One Animation-isolation truth for public SQL (owner v1.0.34):
// a title is Animation when its type is animation_movie /
// animation_series, OR a plain movie/series carries the
// Animation genre, OR a special category names Animation.
// Home / Movies / Series / OTT therefore exclude all three
// signals; the Animation section includes all three. Legacy
// jsonb shapes (scalar string, object elements, comma-joined
// elements) read the same way computedRows reads metadata.

function jsonPartSql(alias, column) {
  return `(SELECT trim(part) AS v FROM
    jsonb_array_elements(CASE
      jsonb_typeof(COALESCE(${alias}.${column},'[]'::jsonb))
      WHEN 'array' THEN ${alias}.${column}
      WHEN 'string' THEN jsonb_build_array(${alias}.${column})
      WHEN 'object' THEN jsonb_build_array(${alias}.${column})
      ELSE '[]'::jsonb END) AS x(elem),
    LATERAL regexp_split_to_table(CASE
      WHEN jsonb_typeof(x.elem) = 'string' THEN x.elem #>> '{}'
      WHEN jsonb_typeof(x.elem) = 'object'
        THEN COALESCE(x.elem ->> 'name', x.elem ->> 'label', '')
      ELSE '' END, ',') AS s(part))`;
}

function animationMarkerSql(alias = 't') {
  return `(EXISTS (SELECT 1 FROM ${jsonPartSql(alias, 'genres')} AS g(v)
      WHERE lower(g.v) = 'animation')
    OR EXISTS (SELECT 1
      FROM ${jsonPartSql(alias, 'special_categories')} AS c(v)
      WHERE lower(c.v) LIKE '%animation%'))`;
}

function animationSql(alias = 't') {
  return `(lower(${alias}.type) IN
      ('animation_movie','animation_series')
    OR (lower(${alias}.type) IN ('movie','series')
      AND ${animationMarkerSql(alias)}))`;
}

function nonAnimationSql(alias = 't') {
  return `(lower(${alias}.type) IN ('movie','series')
    AND NOT ${animationMarkerSql(alias)})`;
}

// Exact section condition for a type set, with the Animation
// genre/category signals folded into the matching family:
// animation_movie also takes movie+Animation, never a series;
// movie/series never take an Animation-marked title.
function typeConditionSql(types, alias = 't') {
  const set = new Set((types || []).map((t) => String(t).toLowerCase()));
  const marker = animationMarkerSql(alias);
  const parts = [];
  if (set.has('movie')) {
    parts.push(`(lower(${alias}.type)='movie' AND NOT ${marker})`);
  }
  if (set.has('series')) {
    parts.push(`(lower(${alias}.type)='series' AND NOT ${marker})`);
  }
  if (set.has('animation_movie')) {
    parts.push(`(lower(${alias}.type)='animation_movie'
      OR (lower(${alias}.type)='movie' AND ${marker}))`);
  }
  if (set.has('animation_series')) {
    parts.push(`(lower(${alias}.type)='animation_series'
      OR (lower(${alias}.type)='series' AND ${marker}))`);
  }
  return parts.length ? `(${parts.join(' OR ')})` : 'false';
}

module.exports = {
  animationMarkerSql, animationSql, nonAnimationSql,
  typeConditionSql,
};
