'use strict';
// Admin OpenSubtitles search/add (Track Manager popup contract):
//   GET  /v1/admin/subtitles/search?q=&language=bn&tmdbId=&imdbId=&year=
//        [&titleId=&season=&episode=&type=]
//        -> { items: [{ id|fileId, language, languageCode, release,
//                       downloads, rating, format, already_added }] }
//   POST /v1/admin/subtitles/add { fileId, language, titleId?, tmdbId? }
//        -> { item: { language, url, source, fileId } }
// No saved key = 501 not_connected (honest), never fake results.
const express = require('express');
const { wrap, noStore } = require('../../utils/http');
const { requireDb } = require('../../middleware/requireDb');
const { searchSubtitles, addSubtitle } =
  require('../../services/media/openSubtitles');

const router = express.Router();

const send = (res, out) => out.ok
  ? res.json(out)
  : res.status(out.status || 502).json(
      { ok: false, connected: false, error: out.error,
        code: out.code, saved: !!out.saved,
        provider_status: out.provider_status || null, items: [] });

router.get('/v1/admin/subtitles/search', wrap(async (req, res) => {
  noStore(res);
  send(res, await searchSubtitles(req.query || {}));
}));
// Alias the popup may also call by provider name.
router.get('/v1/admin/opensubtitles/search', wrap(async (req, res) => {
  noStore(res);
  send(res, await searchSubtitles(req.query || {}));
}));
router.post('/v1/admin/subtitles/search', requireDb,
  wrap(async (req, res) => {
    send(res, await searchSubtitles(req.body || {}));
  }));
router.post('/v1/admin/subtitles/add', requireDb,
  wrap(async (req, res) => {
    send(res, await addSubtitle(req.body || {}));
  }));
router.post('/v1/admin/opensubtitles/add', requireDb,
  wrap(async (req, res) => {
    send(res, await addSubtitle(req.body || {}));
  }));

module.exports = router;
