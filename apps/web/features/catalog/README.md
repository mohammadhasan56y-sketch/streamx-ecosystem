# apps/web/features/catalog

Dedicated view per catalog page — no generic generator:
`HomeView`, `MoviesView`, `SeriesView`, `AnimationView`, `OttView`.
Shared fetching/grouping: `catalog-data.js`; shared section state:
`use-catalog-section.js`. Each section view owns its heading, title
filter and composition.
