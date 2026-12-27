# lib/api — admin API client

- `client.js` — `API_BASE`, `apiGet`, `apiSend`, `itemsOf`. The only
  place admin code talks to `apps/api` (`/v1/*`, credentials included).
  Unreachable API returns `null` / `{ok:false}` — pages render honest
  empty states, never sample data.
- `index.js` — barrel; import from `@/lib/api`.

No DB or provider secrets here; `NEXT_PUBLIC_API_URL` is public-safe only.
