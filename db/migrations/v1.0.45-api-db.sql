-- v1.0.45: Requests priority by distinct people (hashed IP).
-- Idempotent. No movie/title data touched.
CREATE TABLE IF NOT EXISTS search_miss_ips (
  normalized_query text NOT NULL,
  ip_hash text NOT NULL,
  last_searched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (normalized_query, ip_hash)
);
