// Display formatting helpers (Dhaka dates, relative time).
// Pure functions only — no fetching, no state.
export const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : (many || `${one}s`)}`;
export function dhakaDateTime(ts) {
  if (!ts) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts));
  } catch { return '—'; }
}
export function relTime(ts) {
  if (!ts) return '';
  const t = new Date(ts).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return 'now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `${Math.max(1, Math.round(s / 3600))} hr`;
  return `${Math.max(1, Math.round(s / 86400))} d`;
}
// The ONLY way to render "<time> ago": relTime() returns 'now' for
// fresh events, and callers appending ' ago' produced "now ago"
// (Security / Requests / Backup). Fresh = "just
// now", older = "5 min ago" — never both words together.
export function relTimeAgo(ts) {
  const r = relTime(ts);
  if (!r) return '';
  return r === 'now' ? 'just now' : `${r} ago`;
}
// Dhaka calendar day (YYYY-MM-DD) of a timestamp — record search
// compares against the owner's picked date, which is a Dhaka day,
// not the UTC slice of the ISO string (00:30 Dhaka = yesterday UTC).
export function dhakaDayKey(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka',
      year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch { return String(ts).slice(0, 10); }
}
// Audit detail sometimes carries a raw entity UUID ("Title
// publish · 3fa85f64-…"). The owner reads titles/names, never raw
// UUIDs — strip them and tidy the separators they leave behind.
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export function cleanAuditText(v) {
  return String(v ?? '')
    .replace(UUID_RE, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s*·\s*(?=·|$)/g, '')
    .replace(/^\s*·\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
export function dhakaDate(ts) {
  if (!ts) return '—';
  try {
    // One format everywhere: 24 Dec 2026 (Dhaka). A bare
    // YYYY-MM-DD is that Dhaka calendar day, never shifted by
    // the viewer's timezone.
    const m = String(ts).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 6))
      : new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric' }).format(d);
  } catch { return '—'; }
}
