// v1.0.26: user accounts are gone (Users / Premium & Coin /
// Comments / Announcements / Ads-Income / App sections removed).
// A stale API payload may still carry alerts / activity / tasks
// for those sections — they must never badge the bell, show on
// the dashboard, or link to a deleted route. Everything the
// shell and dashboard render from those lists passes through
// visibleAlerts() first.
const REMOVED_HREF = /^\/(users|premium-coin|comments|announcements|ads-income|app)(\/|$|\?)/;
const REMOVED_KIND = /^(user|users|premium|coin|comment|comments|announcement|announcements|ads|ads-income|app|referral|subscription|payment)$/i;
const REMOVED_TEXT = /\b(comments?|premium|coins?|announcements?|referrals?|subscriptions?|new user|user (signed|registered|banned|deleted)|ads? income)\b/i;

export function visibleAlerts(alerts) {
  if (!Array.isArray(alerts)) return [];
  return alerts.filter(a => {
    if (!a || typeof a !== 'object') return false;
    if (a.href && REMOVED_HREF.test(String(a.href))) return false;
    const kind = String(a.kind || a.type || a.category || '').trim();
    if (kind && REMOVED_KIND.test(kind)) return false;
    const text = `${a.title || a.label || ''} ${a.detail || a.text || ''}`;
    if (REMOVED_TEXT.test(text)) return false;
    return true;
  });
}
