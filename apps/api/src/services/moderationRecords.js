'use strict';
// Request record history: dismiss DELETES the request row, but
// first writes a record here so the admin Record search
// (date/title) keeps the full history. Fulfill/pending
// transitions write records too. Requests are anonymous —
// no user name/email is stored.
const { q } = require('../repositories/db');

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS moderation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('request')),
  entity_id uuid,
  status text NOT NULL,
  title text,
  text text,
  title_id uuid,
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz NOT NULL DEFAULT now())`;
// Live DBs that have not run the migration yet still work:
// the table is created on first use (migration does the same).
let ensured = false;
async function ensureTable() {
  if (ensured) return;
  await q(CREATE_SQL).catch(() => {});
  ensured = true;
}
async function recordDecision(kind, status, item = {}, meta = {}) {
  await ensureTable();
  const { rows } = await q(
    `INSERT INTO moderation_records
       (kind,entity_id,status,title,text,title_id,meta,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,
             COALESCE($8::timestamptz, now()))
     RETURNING *`,
    [kind, item.id || null, status,
     item.title || item.title_title || null,
     item.body || item.text || item.message || item.note || null,
     item.title_id || item.fulfilled_title_id || null,
     JSON.stringify(meta || {}),
     item.created_at || null]).catch(() => ({ rows: [] }));
  return rows[0] ? shapeRecord(rows[0]) : null;
}
function shapeRecord(r) {
  return { id: r.id, kind: r.kind, entity_id: r.entity_id,
    status: r.status, action: r.status, title: r.title,
    text: r.text, body: r.text,
    title_id: r.title_id, meta: r.meta || {},
    created_at: r.created_at, decided_at: r.decided_at,
    date: r.decided_at };
}
// Record search by date (Asia/Dhaka day) and free text. All
// values parameterized; LIKE wildcards in the search text are
// escaped so %/_ search literally.
const likeEscape = (s) => String(s).replace(/[\\%_]/g, '\\$&');
async function searchRecords(kind, query = {}) {
  await ensureTable();
  const where = ['kind=$1'];
  const params = [kind];
  const add = (v) => { params.push(v); return `$${params.length}`; };
  const date = query.date || query.day;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date)))
    where.push(`(decided_at AT TIME ZONE 'Asia/Dhaka')::date
      = ${add(date)}::date`);
  if (query.from)
    where.push(`decided_at >= ${add(query.from)}::timestamptz`);
  if (query.to)
    where.push(`decided_at <= ${add(query.to)}::timestamptz`);
  if (query.status)
    where.push(`status=${add(String(query.status))}`);
  const text = query.q || query.search || query.text;
  if (text)
    where.push(`(title ILIKE ${add(`%${likeEscape(text)}%`)}
      OR text ILIKE ${add(`%${likeEscape(text)}%`)})`);
  const limit = Math.min(500, Math.max(1,
    Number(query.limit) || 200));
  const { rows } = await q(
    `SELECT * FROM moderation_records WHERE ${where.join(' AND ')}
     ORDER BY decided_at DESC LIMIT ${limit}`, params)
    .catch(() => ({ rows: [] }));
  return rows.map(shapeRecord);
}

module.exports = { ensureTable, recordDecision, searchRecords,
  shapeRecord };
