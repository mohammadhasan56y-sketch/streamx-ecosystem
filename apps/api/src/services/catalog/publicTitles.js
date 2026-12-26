'use strict';
// Public title columns/shape helpers. Source URLs are NEVER in these columns;
// only the play endpoint returns them.
const { q } = require('../../repositories/db');
const { isUuid } = require('../../utils/validation');

const PUB_TITLE_COLS = [
  'id', 'sx_id', 'type', 'title', 'original_title', 'slug', 'story',
  'release_date', 'runtime_min', 'age_rating', 'country', 'languages',
  'genres', 'dub_languages', 'special_categories', 'collections',
  'ott_platforms', 'qualities', 'cast_members', 'screenshots', 'poster_url',
  'banner_url', 'trailer_url', 'tmdb_id', 'imdb_id', 'tmdb_rating',
  'imdb_rating', 'status',
  'adult', 'hero', 'download_enabled', 'processing_status',
  'skip_intro_start_sec',
  'skip_intro_end_sec', 'recap_end_sec', 'published_at', 'created_at',
  'updated_at',
];
const pubCols = (alias) => PUB_TITLE_COLS.map((c) => `${alias}.${c}`).join(',');
// Card/list columns: same card contract minus the two heavy JSON
// blobs (cast_members, screenshots — the detail endpoint serves
// those) and with story trimmed to card length. Home rows repeat
// a title across payloads, so this is the egress saver; every
// field a card/hover reads is still present.
const CARD_TITLE_COLS = PUB_TITLE_COLS
  .filter((c) => !['cast_members', 'screenshots'].includes(c));
const cardCols = (alias) => CARD_TITLE_COLS.map((c) => (c === 'story'
  ? `left(${alias}.story, 320) AS story` : `${alias}.${c}`)).join(',');
const pubPage = (req) => ({
  limit: Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 50),
  offset: Math.min(Math.max(parseInt(req.query.offset, 10) || 0, 0), 100000),
});
const pubEmpty = (res, extra = {}) => res.json(
  { connected: false, items: [], note: 'Database not connected yet', ...extra });
async function resolveTitle(key) {
  // Accepts: SX1001 / sx1001 (short), slug-sx1001 (canonical), slug, uuid.
  const { sxFromKey } = require('./links');
  const sx = sxFromKey(key);
  const { playableSql, sourceStatusSql } = require('./titleStatus');
  // Slug match is case- and punctuation-insensitive: stored
  // slugs are slugified on save, so /movie/Parasite,
  // /movie/parasite_2019 and /movie/Parasite-2019 must all
  // resolve (then the web page 308s to the one canonical).
  // SX ID in the key always wins over slug (old/renamed slug
  // with the ID still lands on the right title); a bare slug
  // shared by two titles resolves to the published/newest one
  // deterministically instead of an arbitrary row.
  const { slugify } = require('../../utils/validation');
  const { rows } = await q(
    `SELECT ${pubCols('t')}, ${playableSql('t')} AS has_source,
       ${sourceStatusSql('t')} FROM titles t
     WHERE ($3::text IS NOT NULL AND upper(t.sx_id)=$3)
        OR lower(t.slug)=lower($1) OR t.slug=$4
        OR ($2::uuid IS NOT NULL AND t.id=$2::uuid)
     ORDER BY (upper(t.sx_id)=$3) DESC,
       (t.status='published') DESC,
       t.published_at DESC NULLS LAST, t.created_at DESC
     LIMIT 1`,
    [String(key), isUuid(key) ? key : null, sx, slugify(key)]);
  if (!rows[0]) return null;
  const { titleLinks } = require('./links');
  const { decorate } = require('./titleStatus');
  return decorate({ ...rows[0], ...titleLinks(rows[0]) });
}

module.exports = { PUB_TITLE_COLS, CARD_TITLE_COLS, pubCols, cardCols,
  pubPage, pubEmpty, resolveTitle };
