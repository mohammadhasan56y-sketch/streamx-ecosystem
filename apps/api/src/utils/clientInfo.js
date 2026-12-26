'use strict';
// Real client IP + device truth for sessions/admin Users.
// Behind Cloudflare/Vercel req.ip is the proxy, so every user
// showed the same IP. Order: cf-connecting-ip (Cloudflare
// sets it, client cannot forge it through Cloudflare),
// x-real-ip, first x-forwarded-for hop, then the socket.
// Values are validated as IPs — a junk header never becomes
// a stored "IP" or an IP-ban target.
const net = require('net');

function cleanIp(v) {
  let ip = String(v || '').trim().replace(/^::ffff:/i, '');
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  return net.isIP(ip) ? ip : null;
}
function clientIp(req) {
  const h = req.headers || {};
  // Proxy headers are only trustworthy when the API is actually
  // behind Cloudflare/Vercel. If the origin is ever exposed
  // directly, set TRUST_PROXY_HEADERS=0 so clients cannot spoof
  // their IP (ban/rate-limit evasion) with a forged header.
  if (process.env.TRUST_PROXY_HEADERS === '0')
    return cleanIp(req.socket?.remoteAddress) || cleanIp(req.ip);
  return cleanIp(h['cf-connecting-ip'])
    || cleanIp(h['x-real-ip'])
    || cleanIp(String(h['x-forwarded-for'] || '').split(',')[0])
    || cleanIp(req.ip)
    || cleanIp(req.socket?.remoteAddress)
    || null;
}

// Device/browser/OS labels from a raw user-agent (sessions
// store the UA in `browser`; x-device when the app sends it
// wins for the device name). Unknown stays honest.
function parseUserAgent(ua, deviceHint = null) {
  // Cap stored identity strings: an unbounded UA / x-device
  // header otherwise bloats every session/login row.
  const s = String(ua || '').slice(0, 512);
  deviceHint = deviceHint ? String(deviceHint).slice(0, 80) : null;
  const browser = /Edg\//.test(s) ? 'Edge'
    : /OPR\/|Opera/.test(s) ? 'Opera'
    : /SamsungBrowser/.test(s) ? 'Samsung Internet'
    : /Firefox\//.test(s) ? 'Firefox'
    : /CriOS|Chrome\//.test(s) ? 'Chrome'
    : /Safari\//.test(s) ? 'Safari'
    : s ? 'Browser' : null;
  const os = /iPhone|iPad|iPod/.test(s) ? 'iOS'
    : /Android/.test(s) ? 'Android'
    : /Windows/.test(s) ? 'Windows'
    : /Macintosh|Mac OS/.test(s) ? 'macOS'
    : /Linux/.test(s) ? 'Linux' : null;
  const device = deviceHint
    || (/iPhone/.test(s) ? 'iPhone'
      : /iPad/.test(s) ? 'iPad'
      : /Android/.test(s)
        ? (/Mobile/.test(s) ? 'Android phone' : 'Android tablet')
        : /Windows|Macintosh|Linux/.test(s) ? 'Computer'
        : null);
  const label = [device, browser, os]
    .filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')
    || null;
  return { device: device || null, browser, os, label,
    user_agent: s || null };
}

module.exports = { clientIp, cleanIp, parseUserAgent };
