# components/shell — admin frame

- `AdminShell.jsx` — sidebar + topbar + page head wrapping every section.
- `nav.jsx` — sidebar groups/items exactly as the locked preview.
- `SearchPopup.jsx` — Ctrl-K title / SX-ID search.
- `AlertsModal.jsx` — bell popup (token/source/processing/request alerts;
  the shell filters via `visibleAlerts` in `lib/utils/alerts.js`).
- `useDhakaClock.js` — LIVE Asia/Dhaka clock.

Section pages import `AdminShell` from `@/components/shell/AdminShell`.
No section-specific logic belongs here.
