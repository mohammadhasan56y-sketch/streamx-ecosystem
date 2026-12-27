export const LEGAL_SWITCH = [
  ['/terms', 'Terms & Conditions'], ['/privacy', 'Privacy Policy'],
  ['/dmca', 'DMCA'], ['/cookie', 'Cookie Policy'],
  ['/help', 'Help Center'],
];

/* Legal/help bodies are admin-editable in production: the API copy wins
   when present; the built-in text below is the honest fallback.
   v1.0.26: STREAMX has no accounts — no login, profiles, My List,
   history, Premium or coins — so nothing below promises them. */
export const LEGAL_FALLBACK = {
  terms: {
    title: 'Terms & Conditions',
    sections: [
      ['Watching on STREAMX', 'STREAMX lets you watch movies, series, Bangla natok and animation in HD on phone, TV and computer. There is no account to create and nothing to sign in to — open the site and press play. Every title in the public catalog is watchable by everyone.'],
      ['Restricted titles', 'Some titles are hidden everywhere, including search and direct links, and are not watchable on the public site at all.'],
      ['Streaming only', 'STREAMX is streaming only — titles play in the browser on phone, TV and computer. There is no download option.'],
      ['Title requests', 'Anyone can request a title from the Request Title button. Requests are reviewed by our team; sending a request does not guarantee the title will be added. If you leave a contact detail with your request, we use it only to reply about that request.'],
      ['Ads', 'STREAMX may show ads. Ad placements are controlled by the STREAMX team and can be turned off at any time.'],
      ['Changes', 'We may update these terms as STREAMX grows. The version published on this page is the version that applies.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['What we collect', 'STREAMX has no accounts, so we do not collect names, emails or passwords for watching, and we keep no watch history, list or profile for you. We collect only what running the site needs: basic device and connection information, anonymous viewer counts, search terms that found nothing (so we can add missing titles), and title requests — including a contact detail only if you choose to leave one.'],
      ['How we use it', 'To run and secure the catalog, count viewers, understand which titles people look for, review title requests, and reply to a request when you left a contact detail.'],
      ['Ads', 'Ads may be shown on STREAMX. Ad providers may use cookies or similar identifiers to serve and measure ads.'],
      ['Sharing', 'We do not sell your personal information. We share only what is needed with service providers that run STREAMX (hosting and ads) and where the law requires it.'],
      ['Your choices', 'You can block or delete cookies and site storage in your browser settings; the catalog keeps working. To ask about a title request you sent, message us on Telegram.'],
      ['Children', 'Age ratings are shown on titles where available. Parents and guardians decide what children watch.'],
    ],
  },
  dmca: {
    title: 'DMCA',
    sections: [
      ['Copyright on STREAMX', 'STREAMX respects the intellectual property of others. Titles are presented from our own catalog and licensed or owner-provided sources. If you believe content on STREAMX infringes your copyright, tell us and we will review and act promptly.'],
      ['Sending a takedown notice', 'Contact us through the Help Center or our Telegram channel with: your name and contact details, identification of the copyrighted work, the exact STREAMX page or title involved, a statement that you believe in good faith the use is not authorised, and a statement that the information in your notice is accurate and that you are the rights holder or authorised to act for them.'],
      ['What happens next', 'We review every notice, remove or disable access to material that infringes, and act promptly on valid notices.'],
      ['Counter-notice', 'If you believe material was removed by mistake, contact us through the Help Center with your details and an explanation, and we will review it.'],
    ],
  },
  cookie: {
    title: 'Cookie Policy',
    sections: [
      ['What storage STREAMX uses', 'There is no sign-in on STREAMX, so there is no sign-in cookie. The site uses browser storage to paint the catalog instantly on refresh, count viewers anonymously, and keep the site secure.'],
      ['Ads and measurement', 'Ad providers may use cookies or similar identifiers to serve and measure ads.'],
      ['Your choices', 'You can block or delete cookies and site storage in your browser settings. The catalog keeps working; pages may simply load a little slower.'],
    ],
  },
};

export const HELP_FAQS = [
  ['Do I need an account to watch?', 'No. STREAMX has no login or sign-up at all — open the site, pick a title and press play.'],
  ['How do I request a title?', 'Tap Request Title at the top or in the footer, fill in the title, type, year and quality you want, and send. Leaving a contact detail is optional. Our team reviews every request; new titles are announced on our Telegram channel.'],
  ['Why is a title missing from search?', 'It may not be added yet — send a request. Restricted titles never appear in search or normal rows.'],
  ['Why are some episodes marked Upcoming?', 'Ready episodes publish now and the rest are added as they arrive. Upcoming episodes join the same series when they land.'],
  ['Can I download titles?', 'No — STREAMX is streaming only for now. Every title streams in HD on phone, TV and computer.'],
  ['The video will not play. What can I check?', 'Check your connection, refresh the page, and try again. If one title keeps failing, tell us through Telegram so we can fix its source.'],
];
