# apps/web/components/shell

Site shell: `Shell.jsx` — header/nav, short footer, toast bus
listener and the Request Title popup (opens directly via `openRequest`
in `lib/utils/events.js`, no account needed). Every public route
wraps its view in Shell, root `/` (home) included.
