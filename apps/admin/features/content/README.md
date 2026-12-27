# features/content — content sections

- `add-content/` — Add Content cards (Search, Details, Poster, Episodes,
  WatchSource, TrackManager, SkipMarker, DownloadLinks, StreamxId,
  PublishBar, DuplicateModal), `Picker`, and `constants.js` pick-lists.
  State/submit stay in `app/add-content/page.jsx`.
- `library/library-tabs.js` — Library tabs + status-to-tab rules.

Discover / Rows / Requests are still single dedicated pages in
`app/<section>/page.jsx`; extract their subcomponents here
(`features/content/<section>/`) when a page grows.
