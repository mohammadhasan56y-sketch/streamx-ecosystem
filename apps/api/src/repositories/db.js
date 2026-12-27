'use strict';
// Postgres via DATABASE_URL. No URL (or pg missing) => pool is null and the
// API answers honest empty / 501 states. It never invents data.
let pool = null;
let poolError = null;

if (process.env.DATABASE_URL) {
  try {
    const { Pool } = require('pg');
    const ssl = process.env.DATABASE_CA_CERT
      ? { ca: process.env.DATABASE_CA_CERT, rejectUnauthorized: true }
      : (process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined);
    // Bounded pool: a hung DB must fail requests, not queue them
    // forever. No statement timeout here — backup restore is a
    // legitimately long transaction.
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl,
      max: 10, connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      // TCP keepalive: a pooled connection to Supabase that
      // silently died otherwise costs the next request a full
      // reconnect (or a hang until timeout) — v1.0.51.
      keepAlive: true, keepAliveInitialDelayMillis: 10000 });
    pool.on('error', (err) => { poolError = err.message; });
  } catch (err) {
    poolError = `pg driver unavailable: ${err.message}`;
  }
}

const hasDb = () => pool !== null;

async function q(text, params) {
  if (!pool) throw Object.assign(
    new Error('Database not connected — set DATABASE_URL and run db/fresh-database.sql'),
    { status: 501, code: 'db_not_connected' });
  return pool.query(text, params);
}

async function dbStatus() {
  if (!pool) return { connected: false, reason: poolError || 'DATABASE_URL not set' };
  try {
    await pool.query('SELECT 1');
    return { connected: true };
  } catch (err) {
    return { connected: false, reason: err.message };
  }
}

// Run fn(queryFn) inside ONE transaction (backup restore). Uses a
// dedicated pool client when available; falls back to BEGIN/COMMIT
// on the shared query path (single-connection test doubles).
async function withTransaction(fn) {
  if (!pool) throw Object.assign(
    new Error('Database not connected — set DATABASE_URL and run db/fresh-database.sql'),
    { status: 501, code: 'db_not_connected' });
  if (typeof pool.connect === 'function') {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn((text, params) => client.query(text, params));
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      if (typeof client.release === 'function') client.release();
    }
  }
  await pool.query('BEGIN');
  try {
    const out = await fn((text, params) => pool.query(text, params));
    await pool.query('COMMIT');
    return out;
  } catch (err) {
    await pool.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

// Column-existence gate for migration-added columns: code that
// writes a new column must keep working on a DB where that
// migration SQL has not run yet (the owner runs SQL by hand).
// Positive answers cache forever; a "missing" answer re-checks
// after 30s so running the migration takes effect without a
// restart.
const columnCache = new Map();
async function hasColumn(table, column) {
  const key = `${table}.${column}`;
  const hit = columnCache.get(key);
  if (hit && (hit.yes || Date.now() - hit.at < 30000)) return hit.yes;
  const { rows } = await q(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name=$1 AND column_name=$2`, [table, column])
    .catch(() => ({ rows: [] }));
  const yes = !!rows[0];
  columnCache.set(key, { yes, at: Date.now() });
  return yes;
}

module.exports = { pool, hasDb, q, dbStatus, withTransaction,
  hasColumn };
