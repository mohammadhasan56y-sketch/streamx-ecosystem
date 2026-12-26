'use strict';
// 404 + central error handler. Client errors keep their message;
// server errors never leak internals (SQL text, paths, provider
// bodies) to the caller — the real error stays in the log.
const notFound = (req, res) => res.status(404)
  .json({ error: 'Not found', path: req.path });
// Postgres errors caused by the caller's input are 4xx, not 500:
// invalid uuid/date/number text, out-of-range numbers, over-long
// strings, NOT NULL / CHECK violations. FK conflicts are 409.
// The raw PG message (constraint/column names) is never echoed.
const PG_CLIENT = {
  '22P02': [400, 'Invalid value in request'],
  '22003': [400, 'Number out of range'],
  '22007': [400, 'Invalid date/time value'],
  '22008': [400, 'Date/time value out of range'],
  '22001': [400, 'Value too long'],
  '23502': [400, 'A required field is missing'],
  '23514': [400, 'Value not allowed'],
  '23503': [409, 'Referenced item does not exist or is in use'],
  '23505': [409, 'Already exists (duplicate value)'],
};
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  const isJsonParse = err.type === 'entity.parse.failed'
    || (err instanceof SyntaxError && err.status === 400);
  const pg = PG_CLIENT[err.code];
  const status = isJsonParse ? 400
    : err.type === 'entity.too.large' ? 413
    : err.status || (pg ? pg[0] : 500);
  if (status >= 500) console.error(err);
  const message = isJsonParse ? 'Invalid JSON body'
    : err.type === 'entity.too.large' ? 'Request body too large'
    : pg && !err.status ? pg[1]
    : status >= 500 ? 'Something went wrong — please try again'
    : err.message;
  res.status(status).json({ error: message,
    code: status >= 500 ? 'server_error' : err.code || undefined });
};

module.exports = { notFound, errorHandler };
