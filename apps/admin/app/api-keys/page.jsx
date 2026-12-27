'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Modal, useResource, toast, Skeleton, LoadError } from '@/components/ui';
import { apiSend, API_BASE } from '@/lib/api';
import { providerStatusOf, providerCheckNote } from '@/lib/utils/providerStatus';
import { API_GROUPS, API_PROVIDERS, providerById,
  instanceName, nextInstanceLabel } from '@/features/api-keys/providers';
import './api-keys.css';

// API Keys page = FLAT card grid of CONNECTED instances only.
// A provider with nothing saved shows NO card here — it is added
// from the grouped Add API popup (same provider again and again:
// unlimited instances "Bunny Stream One", "Bunny Stream Two", …).
// Saved-but-failed / saved-not-checked instances still show: they
// are connected entries the owner must see and fix, not hide.
//
// API contract this UI is built on (coordinator aligns the API):
//   GET    /v1/admin/api-keys        -> {items:[{id, provider,
//                                        label, status, masked}]}
//   POST   /v1/admin/api-keys        {provider, label?, ...fields}
//                                        -> creates a NEW instance
//   PUT    /v1/admin/api-keys/:id    {label?, ...fields}
//                                        -> updates that instance
//   (PATCH accepted as the same update)
// Save response may carry {item, check:{status,note}}; status is
// ready | failed | unchecked | not_connected.
function ApiKeys() {
  const { items, error, reload } = useResource('api-keys');
  // popup: 'add' | {provider: tuple, instance: item|null}
  const [popup, setPopup] = useState(null);
  const [fields, setFields] = useState({});
  const [label, setLabel] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [addQ, setAddQ] = useState(''); // Add API provider search
  const [group, setGroup] = useState('All'); // group filter

  const all = items || [];
  // Provider id aliases the API may use — without this the same
  // provider (Cloudflare Stream) showed twice: once as its catalog
  // card and once as an "unknown provider" card.
  const ALIASES = { 'cloudflare-stream': 'cloudflare_stream',
    cf_stream: 'cloudflare_stream', cfstream: 'cloudflare_stream',
    cloudflare: 'cloudflare_stream', bunny_stream: 'bunny',
    'bunny-stream': 'bunny', cloudflare_r2: 'r2', 'cloudflare-r2': 'r2',
    telegram: 'telegram_public', 'telegram-public': 'telegram_public',
    'telegram-admin': 'telegram_admin', telegram_private: 'telegram_admin',
    'telegram-private': 'telegram_admin',
    'cloudflare-analytics': 'cloudflare_analytics',
    open_subtitles: 'opensubtitles', 'open-subtitles': 'opensubtitles',
    opensubtitle: 'opensubtitles', oracle_worker: 'oracle',
    'oracle-worker': 'oracle', oracle_cloud: 'oracle',
    ga4: 'google_analytics',
    'google-analytics': 'google_analytics', ga: 'google_analytics' };
  const providerIdOf = x => {
    // provider / provider_key / canonical_provider — whichever
    // spelling the API sent, one provider = one card family.
    for (const v of [x?.provider, x?.provider_key, x?.canonical_provider]) {
      const raw = String(v || '').toLowerCase();
      if (raw) return ALIASES[raw] || raw;
    }
    return '';
  };
  // Exactly two Telegram bots exist. Legacy/duplicate saved rows for
  // the same bot collapse into its ONE card (best status wins,
  // Configure opens that instance; other rows stay saved untouched).
  const TELEGRAM_IDS = ['telegram_public', 'telegram_admin'];
  const STATUS_RANK = { ready: 3, unchecked: 2, failed: 1, 'not-connected': 0 };
  const bestInstance = list => [...list].sort((a, b) =>
    STATUS_RANK[normStatus(b)] - STATUS_RANK[normStatus(a)])[0];
  const normStatus = providerStatusOf;
  const checkNote = providerCheckNote;
  // A placeholder row the API returns for a provider with nothing
  // saved is NOT an added instance — it must not count as
  // "1 added" and must not create a second card.
  const isRealInstance = k => normStatus(k) !== 'not-connected'
    || k.saved === true || !!maskedText(k);
  const instancesOf = id => all.filter(x => providerIdOf(x) === id && isRealInstance(x));
  const badge = st => st === 'ready' ? <Badge tone="green">Ready ✓</Badge>
    : st === 'failed' ? <Badge tone="red">Failed</Badge>
    : st === 'unchecked' ? <Badge tone="amber">Saved — not checked</Badge>
    : <Badge>Not connected</Badge>;
  const maskedText = k => {
    if (!k) return '';
    if (typeof k.masked === 'string') return k.masked;
    if (k.masked && typeof k.masked === 'object') {
      return Object.values(k.masked).filter(Boolean).join(' · ');
    }
    return '';
  };
  // Defence in depth: whatever the API sends, a saved value is
  // only ever DISPLAYED masked. Already-masked text passes
  // through (truncated); anything plain becomes •••• + last 4.
  const safeMask = v => {
    const t = String(v || '').trim();
    if (!t) return '';
    if (/[•*]/.test(t)) return t.length > 44 ? `${t.slice(0, 44)}…` : t;
    return `••••${t.slice(-4)}`;
  };
  const maskedEntries = k => {
    if (!k || !k.masked) return [];
    if (typeof k.masked === 'string') return [['Saved value', safeMask(k.masked)]];
    return Object.entries(k.masked).filter(([, v]) => v)
      .map(([key, v]) => [key, safeMask(v)]);
  };
  // One-line card status, TMDB-style small card for every
  // provider (Cloudflare included): "Cloudflare R2 Connected".
  const logoFont = text => (String(text).length <= 1 ? 19
    : String(text).length === 2 ? 15 : 12);
  const statusLine = (p, inst) => {
    const st = normStatus(inst);
    return st === 'ready' ? `${p[1]} Connected`
      : st === 'failed' ? `${p[1]} — check failed`
      : st === 'unchecked' ? `${p[1]} — saved, not checked`
      : `${p[1]} — not connected`;
  };
  // Display name: the saved label, except a plain provider-name
  // label becomes "… One" once a second instance exists.
  const displayName = (p, inst, idx, total) => {
    if (TELEGRAM_IDS.includes(p[0])) return p[1];
    const saved = String(inst?.label || '').trim();
    if (saved && saved !== p[1]) return saved;
    return instanceName(p[1], idx, total);
  };

  const defaultsFor = p => Object.fromEntries(
    p[4].filter(f => f[3] !== undefined).map(f => [f[0], f[3]]));
  const openNew = p => {
    setPopup({ provider: p, instance: null });
    setFields(defaultsFor(p));
    setLabel(nextInstanceLabel(p[1], instancesOf(p[0]).length));
    setResult('');
  };
  const openEdit = (p, inst) => {
    setPopup({ provider: p, instance: inst });
    // Reopen shows the saved NON-secret fields filled in (IDs,
    // hostnames, URLs, channel…); secrets stay blank with a masked
    // placeholder — never the real value.
    const saved = { ...(inst.fields || {}), ...(inst.config || {}),
      ...(inst.values || {}), ...(inst.publicFields || {}), ...(inst.plain || {}) };
    const filled = { ...defaultsFor(p) };
    for (const [k, , kind] of p[4]) {
      if (kind === 'password') continue;
      // Even a field catalogued as plain is never refilled when
      // its name looks like a credential/identifier.
      if (/key|token|secret|password|account|dsn|webhook|chat_?id/i.test(k)) continue;
      const v = saved[k] ?? inst[k];
      if (v !== undefined && v !== null && String(v) !== '') filled[k] = String(v);
    }
    setFields(filled);
    const list = instancesOf(p[0]);
    setLabel(displayName(p, inst, list.indexOf(inst), list.length));
    setResult('');
  };

  const save = async () => {
    const p = popup.provider;
    const inst = popup.instance;
    // Send only fields the owner actually filled (empty = keep the
    // saved value on update; defaults like Base URL are prefilled).
    const body = { provider: p[0], label: label.trim() || undefined };
    for (const [k] of p[4]) {
      if (fields[k] !== undefined && String(fields[k]).trim() !== '') {
        body[k] = fields[k];
      }
    }
    setBusy(true); setResult('');
    const r = inst && inst.id != null
      ? await apiSend(`/admin/api-keys/${encodeURIComponent(inst.id)}`, 'PUT', body)
      : await apiSend('/admin/api-keys', 'POST', body);
    setBusy(false);
    if (!r.ok) { setResult(`Failed — ${r.error}`); return; }
    reload(); // background refresh; cards stay on screen meanwhile
    const check = (r.data && r.data.check) || {};
    const name = body.label || p[1];
    if (check.status === 'failed') {
      setResult(`Failed — ${check.note || 'provider rejected the key'}`);
    } else if (check.status === 'ready') {
      toast(`${name} connected — Ready ✓`);
      setPopup(null);
    } else if (check.note) {
      setResult(check.note);
    } else {
      toast(`${name} saved — not checked yet`);
      setPopup(null);
    }
  };

  const groupOf = id => (API_GROUPS.find(([, list]) =>
    list.some(pr => pr[0] === id)) || ['Other'])[0];
  // Flat cards: catalog order; instances in saved order; unknown
  // providers (e.g. a custom "Other API" name) still get their card.
  const cards = [];
  for (const p of API_PROVIDERS) {
    const list = instancesOf(p[0]);
    if (!list.length) continue; // not connected -> no card, Add API only
    else if (TELEGRAM_IDS.includes(p[0])) {
      cards.push({ p, inst: bestInstance(list), idx: 0, total: list.length });
    } else list.forEach((inst, idx) => cards.push({ p, inst, idx, total: list.length }));
  }
  for (const inst of all) {
    if (!providerById(providerIdOf(inst)) && isRealInstance(inst)) {
      const p = [String(inst.provider || 'other').toLowerCase(),
        inst.label || inst.provider || 'Other API', '+', '#33333c',
        providerById('other')[4]];
      cards.push({ p, inst, idx: 0, total: 1 });
    }
  }

  // Deep link from Media Server ("Details"): /api-keys?provider=r2
  // opens that provider's details popup once the list has loaded.
  const params = useSearchParams();
  const deepOpened = useRef(false);
  useEffect(() => {
    if (deepOpened.current || items === undefined) return;
    const want = params.get('provider');
    if (!want) return;
    const card = cards.find(c => c.p[0] === want);
    deepOpened.current = true;
    if (card) openEdit(card.p, card.inst);
    else {
      const p = providerById(want);
      if (p) openNew(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, params]);

  const groupsPresent = ['All', ...API_GROUPS.map(([g]) => g)
    .filter(g => cards.some(c => groupOf(c.p[0]) === g))];
  const shownCards = group === 'All' ? cards
    : cards.filter(c => groupOf(c.p[0]) === group);

  return (
    <AdminShell active="api-keys" title="API Keys"
      headRight={<button type="button" className="btn primary" onClick={() => { setAddQ(''); setPopup('add'); }}>Add API</button>}>
      {items === undefined && error ? (
        <div className="sxproto-keys-panel"><LoadError error={error} what="API keys" onRetry={reload} /></div>
      ) : items === undefined ? (
        <div className="sxproto-keys-panel"><Skeleton variant="list" rows={6} label="Loading API keys…" /></div>
      ) : cards.length === 0 ? (
        <div className="sxproto-keys-empty">
          <div className="empty">
            <b style={{ display: 'block', color: 'var(--text)', marginBottom: 4 }}>No API connected yet</b>
            <span>Connected APIs appear here. Add the first one — TMDB, Bunny, R2…</span>
            <div><button type="button" className="btn primary" onClick={() => { setAddQ(''); setPopup('add'); }}>Add API</button></div>
          </div>
        </div>
      ) : (<>
        <div className="tabs sxproto-keys-tabs" role="group" aria-label="Filter by group">
          {groupsPresent.map(g => (
            <button type="button" key={g} className={group === g ? 'on' : ''}
              aria-pressed={group === g} onClick={() => setGroup(g)}>{g}</button>
          ))}
        </div>
        {shownCards.length === 0 ? (
          <div className="sxproto-keys-empty"><div className="empty">No API in this group yet</div></div>
        ) : (
        <div className="sxproto-keys-panel">
          <div className="sxproto-keys-head" aria-hidden="true">
            <span>Provider</span><span>Saved value</span>
            <span>Status</span><span>Action</span>
          </div>
          {shownCards.map(({ p, inst, idx, total }) => {
            const st = normStatus(inst);
            const masked = maskedEntries(inst);
            return (
            <div key={`${p[0]}-${inst.id ?? idx}`}
              className={`sxproto-keys-row${st === 'failed' ? ' is-failed' : ''}`}>
              <div className="sxproto-keys-name">
                <span className="logo sxproto-keys-logo" style={{ '--c': p[3], background: p[3],
                  fontSize: logoFont(p[2]) - 3 }}>{p[2]}</span>
                <div style={{ minWidth: 0 }}>
                  <b>{inst ? displayName(p, inst, idx, total) : p[1]}</b>
                  <span>{groupOf(p[0])}</span>
                  {st === 'failed' && checkNote(inst)
                    ? <span className="sxproto-keys-error">{checkNote(inst)}</span> : null}
                </div>
              </div>
              <div className="sxproto-keys-masked mono">
                {masked.length
                  ? masked.map(([k, v]) => (
                    <span key={k}>{masked.length > 1 ? `${k}: ` : ''}{v}</span>))
                  : '—'}
              </div>
              <div>
                {st === 'failed' ? badge(st)
                  : st === 'unchecked' ? badge(st)
                  : st === 'ready' ? (
                    <span className="sxproto-keys-ok" title="Connected">
                      <span className="sxproto-keys-dot" aria-hidden="true" />
                      <span className="sxproto-keys-sr">Connected</span>
                    </span>)
                  : badge(st)}
              </div>
              <div className="sxproto-keys-actions">
                <button type="button" className="btn sm"
                  onClick={() => openEdit(p, inst)}>Details</button>
              </div>
            </div>
            );
          })}
        </div>)}
      </>)}

      {popup === 'add' ? (
        <Modal title="Add API" sub="Pick a provider — adding the same one again creates another instance"
          wide onClose={() => setPopup(null)}>
          <input className="inp" style={{ marginBottom: 14 }} value={addQ}
            placeholder="Search provider — e.g. OpenSubtitles, Oracle…"
            aria-label="Search provider" autoFocus
            onChange={e => setAddQ(e.target.value)} />
          {API_GROUPS.map(([group, allList]) => {
            const needle = addQ.trim().toLowerCase();
            const list = needle
              ? allList.filter(pr => pr[1].toLowerCase().includes(needle)
                  || pr[0].toLowerCase().includes(needle)
                  || group.toLowerCase().includes(needle))
              : allList;
            if (!list.length) return null;
            return (
            <div key={group} style={{ marginBottom: 16 }}>
              <h4 style={{ fontSize: 13, margin: '0 0 8px' }}>{group}</h4>
              {list.map(p => {
                const list2 = instancesOf(p[0]);
                const n = list2.length;
                const readyN = list2.filter(x => normStatus(x) === 'ready').length;
                const isTg = TELEGRAM_IDS.includes(p[0]);
                return (
                  <button type="button" key={`${group}-${p[0]}`} className="sres"
                    onClick={() => (isTg && n > 0 ? openEdit(p, bestInstance(list2)) : openNew(p))}>
                    <span className="logo" style={{ width: 38, height: 38, borderRadius: 11, display: 'grid', placeItems: 'center', fontWeight: 800, color: '#fff', flex: 'none', background: p[3], fontSize: logoFont(p[2]) - 2, lineHeight: 1 }}>{p[2]}</span>
                    <b style={{ flex: 1, textAlign: 'left' }}>{p[1]}</b>
                    {readyN > 0 ? <Badge tone="green">{readyN} connected{n > readyN ? ` · ${n} added` : ''}</Badge>
                      : n > 0 ? <Badge tone="amber">{n} added — not connected</Badge>
                      : badge('not-connected')}
                    <span className="small muted">{isTg && n > 0 ? 'Configure →' : n > 0 ? 'Add another →' : 'Add →'}</span>
                  </button>
                );
              })}
            </div>
            ); })}
          {addQ.trim() && !API_GROUPS.some(([, list]) => list.some(pr =>
            pr[1].toLowerCase().includes(addQ.trim().toLowerCase())
            || pr[0].toLowerCase().includes(addQ.trim().toLowerCase()))) ? (
            <div className="empty">No provider matches “{addQ.trim()}”</div>
          ) : null}
        </Modal>
      ) : popup ? (
        <Modal title={popup.instance ? label || popup.provider[1] : `Add ${popup.provider[1]}`}
          sub={popup.instance ? popup.provider[1] : 'New instance'}
          onClose={() => setPopup(null)} foot={<>
            {result ? <span style={{ marginRight: 'auto' }}>
              <Badge tone="red">{result}</Badge></span> : null}
            <button type="button" className="btn ghost" onClick={() => setPopup(null)}>Cancel</button>
            <button type="button" className="btn primary" disabled={busy} onClick={save}>
              {busy ? <span className="spin" /> : null}Save</button></>}>
          {popup.instance ? (
            <div style={{ marginBottom: 14, lineHeight: 1.65 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {badge(normStatus(popup.instance))}
                <span className="small muted">{statusLine(popup.provider, popup.instance)}</span>
              </div>
              {maskedEntries(popup.instance).map(([k, v]) => (
                <div key={k} className="small muted mono" style={{ wordBreak: 'break-all' }}>
                  {k}: {v}
                </div>
              ))}
              {TELEGRAM_IDS.includes(popup.provider[0])
                && instancesOf(popup.provider[0]).length > 1 ? (
                <div className="small muted">
                  {instancesOf(popup.provider[0]).length} saved rows — one bot;
                  this popup edits the connected one.
                </div>) : null}
              {checkNote(popup.instance) && normStatus(popup.instance) !== 'ready' ? (
                <div className="small muted">{checkNote(popup.instance)}</div>) : null}
              <div className="small faint">
                Saved encrypted on the server — values are only ever shown masked.
              </div>
            </div>
          ) : null}
          <div className="field"><span>Name</span>
            <input className="inp" autoComplete="off" value={label}
              onChange={e => setLabel(e.target.value)} /></div>
          {popup.provider[4].map(([k, fieldLabel, kind]) => (
            <div className="field" key={k}><span>{fieldLabel}</span>
              <input className="inp mono" type={kind || 'password'}
                name={`sx-${popup.provider[0]}-${k}`} autoComplete={kind === 'password' ? 'new-password' : 'off'}
                autoCorrect="off" autoCapitalize="none" spellCheck={false}
                placeholder={kind === 'password'
                  ? (popup.instance
                      ? `${safeMask(popup.instance.masked && typeof popup.instance.masked === 'object' ? popup.instance.masked[k] : '') || '••••••••'} (saved — unchanged if empty)`
                      : '••••••••') : ''}
                value={fields[k] || ''}
                onChange={e => setFields(f => ({ ...f, [k]: e.target.value }))} /></div>
          ))}
          {popup.provider[0] === 'bunny' ? (
            <div className="field"><span>Bunny webhook URL — paste this in Bunny Stream → Webhook</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="inp mono" readOnly style={{ flex: 1, minWidth: 'min(220px,100%)' }}
                  value={`${API_BASE}/v1/webhooks/bunny`} aria-label="Bunny webhook URL"
                  onFocus={e => e.target.select()} />
                <button type="button" className="btn" onClick={async () => {
                  try { await navigator.clipboard.writeText(`${API_BASE}/v1/webhooks/bunny`); toast('Bunny webhook URL copied'); }
                  catch { toast('Copy failed — select and copy manually', true); }
                }}>Copy</button>
              </div>
            </div>
          ) : null}
          {popup.provider[0] === 'opensubtitles' ? (
            <div className="small muted" style={{ marginBottom: 10 }}>
              API key + username/password — downloading subtitles needs the login.
            </div>
          ) : popup.provider[0] === 'telegram_admin' ? (
            <div className="small muted" style={{ marginBottom: 10 }}>
              Private bot token (@BotFather) + your chat ID (@userinfobot).
            </div>
          ) : popup.provider[0] === 'telegram_public' ? (
            <div className="small muted" style={{ marginBottom: 10 }}>
              Public bot token (@BotFather) + channel, bot added as channel admin.
            </div>
          ) : null}
          <div className="small muted">Empty fields keep the saved value.</div>
        </Modal>
      ) : null}
    </AdminShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Skeleton variant="cards" rows={6} label="Loading API keys…" />}><ApiKeys /></Suspense>;
}
