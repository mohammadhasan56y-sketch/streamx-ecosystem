'use strict';
// Writes need a database: without one they answer an honest 501.
const { hasDb } = require('../repositories/db');

const requireDb = (req, res, next) => hasDb() ? next() : res.status(501).json(
  { error: 'Database not connected — set DATABASE_URL and run db/fresh-database.sql',
    code: 'db_not_connected' });

module.exports = { requireDb };
