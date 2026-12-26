-- StreamX v1.0.10 API/DB update — run once in Supabase SQL Editor.
-- Idempotent: safe to re-run; never drops existing data.
--   1. Animation rows exist (New Animation, Animation Movies,
--      Animation Series, Bangla Dub / Action / Comedy / Family
--      Animation) on the animation page — before this only home
--      rows were seeded, so animation titles had no Animation
--      row to be assigned to or counted in.
--   2. Wrong-page row placements repaired: an animation title
--      placed in a home/movies/series row is first copied into
--      New Animation, then the wrong-page placement is removed;
--      a movie/series placed in an animation row is removed from
--      there (animation isolation). Titles themselves untouched.
--   3. Default ad placements exist (home strip + detail above/
--      below screenshots + player/rewarded), owner toggles kept.
-- No schema change is needed for the rest of v1.0.10 (broken
-- reason/next-check, episode ready/total, total plays, Sentry/
-- R2/GA/auto-post status, cast photos, ads by viewer) — those
-- read existing columns/tables.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.rows') IS NOT NULL THEN
    INSERT INTO rows (slug, name, page, row_group, sort_order, min_titles, is_personal) VALUES
      ('new-animation','New Animation','animation','top',1,6,false),
      ('animation-movies','Animation Movies','animation','top',2,6,false),
      ('animation-series','Animation Series','animation','top',3,6,false),
      ('bangla-dub-animation','Bangla Dub Animation','animation','dub',4,6,false),
      ('action-animation','Action Animation','animation','genre',5,6,false),
      ('comedy-animation','Comedy Animation','animation','genre',6,6,false),
      ('family-animation','Family Animation','animation','genre',7,6,false)
    ON CONFLICT (slug) DO UPDATE SET page = 'animation';
  END IF;

  IF to_regclass('public.title_rows') IS NOT NULL
     AND to_regclass('public.titles') IS NOT NULL
     AND to_regclass('public.rows') IS NOT NULL THEN
    -- Animation title in a non-animation row: copy into
    -- New Animation first so it stays placed + counted.
    INSERT INTO title_rows (title_id, row_id, auto_selected, sort_order)
    SELECT DISTINCT tr.title_id, na.id, true, 0
    FROM title_rows tr
    JOIN titles t ON t.id = tr.title_id
    JOIN rows r ON r.id = tr.row_id
    JOIN rows na ON na.slug = 'new-animation'
    WHERE lower(t.type) LIKE 'animation%' AND r.page <> 'animation'
    ON CONFLICT (title_id, row_id) DO NOTHING;

    DELETE FROM title_rows tr
    USING titles t, rows r
    WHERE tr.title_id = t.id AND tr.row_id = r.id
      AND ((lower(t.type) LIKE 'animation%' AND r.page <> 'animation')
        OR (lower(t.type) NOT LIKE 'animation%' AND r.page = 'animation'));
  END IF;

  IF to_regclass('public.ad_placements') IS NOT NULL THEN
    INSERT INTO ad_placements (slug, name, enabled) VALUES
      ('strip_under_hero','Strip under hero',false),
      ('detail_above_screenshots','Detail, above screenshots',false),
      ('detail_below_screenshots','Detail, below screenshots',false),
      ('own_player','Own player — start/mid/end',false),
      ('embed_player','Embed player — start only',false),
      ('rewarded_ad','Rewarded ad (coin)',false)
    ON CONFLICT (slug) DO NOTHING;
  END IF;
END $$;

COMMIT;
