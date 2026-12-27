'use strict';
// Dhaka wall-clock string for the health endpoint (same format as before).
const dhakaNow = () => new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

// Human relative time, never "now ago": <60s = "just now".
function timeAgo(at, now = Date.now()) {
  const t = at instanceof Date ? at.getTime()
    : new Date(at || 0).getTime();
  if (!t || Number.isNaN(t)) return null;
  const sec = Math.max(0, Math.floor((now - t) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  const mon = Math.floor(day / 30);
  if (mon < 12) return `${mon}mo ago`;
  return `${Math.floor(mon / 12)}y ago`;
}

module.exports = { dhakaNow, timeAgo };
