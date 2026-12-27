'use strict';
// Default legal/help pages: Terms/Privacy/DMCA/Help are never
// blank. The owner's saved text always wins; an empty/missing
// page serves this default and says so (source: 'default'),
// so admin can see it is not yet edited. StreamX has no user
// accounts — the defaults say exactly that.
const DEFAULT_PAGES = {
  terms: [
    'Terms of Service — StreamX',
    '',
    'By using StreamX you agree to these terms. StreamX is a',
    'streaming catalog for movies, series and animation.',
    'No account is needed to watch.',
    '',
    '1. Watching: content is for personal, non-commercial use.',
    'Do not copy, redistribute or publicly perform streams.',
    '2. Downloads: only titles the owner has flagged as',
    'own/licensed offer a download link.',
    '3. Fair use: do not abuse the service, scrape it, or try',
    'to bypass limits or security. Abusive IPs may be banned.',
    '4. Availability: titles, quality and features can change',
    'or be removed at any time.',
    '5. Contact: use the Help page or our Telegram channel',
    'for support and copyright concerns.',
  ].join('\n'),
  privacy: [
    'Privacy Policy — StreamX',
    '',
    'StreamX has no user accounts. We do not collect names,',
    'emails, profiles or watch history.',
    '',
    'Basic technical data (IP address, device and browser,',
    'page views and play counts) is processed to run the',
    'site, count plays, show what is trending and prevent',
    'abuse. Title requests you send are stored so the owner',
    'can review them. We do not sell personal data.',
    '',
    'For privacy questions, contact us through the Help',
    'page or Telegram.',
  ].join('\n'),
  dmca: [
    'DMCA / Copyright — StreamX',
    '',
    'StreamX respects copyright. If you are a rights holder',
    'and believe a title on StreamX infringes your work,',
    'contact us through the Help page or our Telegram',
    'channel with: the title and its StreamX link, proof of',
    'ownership, and your contact details.',
    '',
    'Valid notices are reviewed and the content is removed',
    'or disabled promptly.',
  ].join('\n'),
  help: [
    'Help — StreamX',
    '',
    'Watching: open any title and press Play. No account',
    'is needed.',
    '',
    'Request a title: use Request Title and tell us the',
    'name, year and quality you want.',
    '',
    'Still stuck? Message us on Telegram: t.me/MyStreamX02',
  ].join('\n'),
  cookie: [
    'Cookie Policy — StreamX',
    '',
    'StreamX uses cookies only for the admin sign-in and',
    'to measure traffic with Google Analytics when it is',
    'connected. Watching needs no account and no cookie.',
  ].join('\n'),
};

// Saved text wins; empty/missing = default (flagged).
function pageWithDefault(pages, page) {
  const saved = pages && typeof pages[page] === 'string'
    ? pages[page] : '';
  if (saved.trim()) return { content: saved, source: 'saved' };
  return { content: DEFAULT_PAGES[page] || '',
    source: DEFAULT_PAGES[page] ? 'default' : 'empty' };
}
function pagesWithDefaults(pages) {
  const out = {}, sources = {};
  for (const page of Object.keys(DEFAULT_PAGES)) {
    const r = pageWithDefault(pages, page);
    out[page] = r.content;
    sources[page] = r.source;
  }
  // Owner-saved extra keys ride along untouched.
  for (const [k, v] of Object.entries(pages || {}))
    if (!(k in out)) out[k] = v;
  return { pages: out, sources };
}

module.exports = { DEFAULT_PAGES, pageWithDefault,
  pagesWithDefaults };
