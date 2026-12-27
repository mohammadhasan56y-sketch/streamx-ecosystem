-- StreamX v1.0.25 API/DB migration (idempotent: safe to run twice).
--
-- Owner v1.0.25 (part B, API/DB):
--   1. "New on StreamX" / "New Animation" rows are REMOVED
--      completely. This migration deletes their placements
--      (title_rows) and then the row definitions themselves:
--      slugs new-on-streamx, new-animation,
--      animation-new-on-streamx, and any *-new-on-streamx twin
--      (e.g. movies-new-on-streamx) an older build created.
--      No title, user, source or other row data is deleted —
--      only placements INTO the removed rows go with them.
--      The API already filters these slugs out of every row
--      list/build, so the site is correct even before this
--      SQL runs; running it just removes the dead rows.
--   2. The Library tab partition (All/Movies/Series/Animation
--      = published Ready only; Draft / Processing / Failed /
--      Broken / Upcoming / Missing / Trash each their own set)
--      and the title logs endpoint are API-code only — no
--      schema change is needed for them, and none is made here.
--
-- Running this twice is a no-op the second time (both DELETEs
-- match zero rows once the rows are gone).

BEGIN;

-- Placements first (title_rows.row_id references rows.id).
DELETE FROM title_rows
WHERE row_id IN (
  SELECT id FROM rows
  WHERE slug IN ('new-on-streamx', 'new-animation',
                 'animation-new-on-streamx')
     OR slug LIKE '%-new-on-streamx'
);

-- Then the removed row definitions.
DELETE FROM rows
WHERE slug IN ('new-on-streamx', 'new-animation',
               'animation-new-on-streamx')
   OR slug LIKE '%-new-on-streamx';

COMMIT;
