'use strict';
// Boot only: assemble the app (src/app.js) and listen.
const app = require('./app');
const { port } = require('./config/env');
const { hasDb } = require('./repositories/db');

// Routes are wrapped (utils/http wrap), but a fire-and-forget
// promise elsewhere must not crash the whole API for every
// viewer: log it loudly and keep serving.
process.on('unhandledRejection', (err) => {
  console.error('[api] unhandled rejection:', err);
});

if (require.main === module) {
  app.listen(port, () => console.log(
    `StreamX API listening on :${port} (database ${hasDb() ? 'configured' : 'NOT connected'})`));
}
module.exports = app;
