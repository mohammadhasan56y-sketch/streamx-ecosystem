'use strict';
// Settings section helper: GET (honest default when unsaved) + PUT (merge).
const { wrap, bad } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { audit } = require('../../repositories/audit');
const { getSetting, mergeSetting } = require('../../repositories/settings');
const { isPlainObject } = require('../../utils/validation');

function settingsSection(router, path, key, fallback, category = 'settings') {
  router.get(path, wrap(async (req, res) => {
    const s = await getSetting(key, fallback);
    res.json({ connected: s.connected, source: s.source, settings: s.value });
  }));
  router.put(path, requireDb, wrap(async (req, res) => {
    if (!isPlainObject(req.body))
      return bad(res, 'Settings body must be a JSON object');
    if (JSON.stringify(req.body).length > 65536)
      return bad(res, 'Settings body too large');
    const saved = await mergeSetting(key, req.body, fallback);
    await audit(req, category, `${key} settings saved`);
    res.json({ connected: true, source: 'saved', settings: saved });
  }));
}

module.exports = { settingsSection };
