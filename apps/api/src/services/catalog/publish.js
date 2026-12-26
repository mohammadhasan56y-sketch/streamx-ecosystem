'use strict';
// Publish side effects, ONE place for every publish path
// (Add Content submit, unhide, Bunny/R2 processing Ready):
//   1. matching title requests flip to Added + requesters get
//      their notification (badge count drops immediately);
//   2. public auto-post (Telegram/Facebook/Discord) runs in the
//      BACKGROUND: external sends (15s timeouts x3 channels)
//      must never hold the publish response hostage — that was
//      a large slice of the 30-60s publish. The result still
//      lands in auto_post_log (Recent posts) and the response
//      says auto_post.queued honestly instead of pretending.
// The New on StreamX / New Animation row placement is GONE
// (owner v1.0.25 — the row itself was removed); `new_row`
// stays in the response shape as null so older clients reading
// it get an honest empty, never a placed claim.
// Every failure is reported in `errors` — a side effect never
// unpublishes the title, but it is never silent either.

async function onTitlePublished(title, { autoPost = true } = {}) {
  const out = { new_row: null, requests_fulfilled: 0,
    auto_post: null, errors: [] };
  if (!title) return out;
  try {
    out.requests_fulfilled = await require('./requests')
      .fulfillRequestsForTitle(title);
  } catch (err) {
    out.errors.push(
      `Request fulfilment failed: ${err?.message || err}`);
  }
  if (autoPost && !title.adult) {
    out.auto_post = { queued: true,
      channels: ['telegram', 'facebook', 'discord'],
      note: 'Auto-post sending in background — see Auto Post > '
        + 'Recent posts for the per-channel result' };
    // Fire-and-forget with its own error log inside autoPost;
    // unref so a CLI/test process is never held open by it.
    const job = require('../autopost/autoPost')
      .autoPostNewTitle(title)
      .catch((err) => {
        console.error('auto-post failed', err?.message || err);
        return null;
      });
    if (job && typeof job.unref === 'function') job.unref();
  }
  return out;
}

module.exports = { onTitlePublished };
