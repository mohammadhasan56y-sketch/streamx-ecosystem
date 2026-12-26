'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { I, Badge, Modal, Confirm, Empty, Skeleton, LoadError, useResource, useUrlState, saveTo, prefetchResource } from '@/components/ui';
import { relTimeAgo, cleanAuditText, dhakaDateTime } from '@/lib/utils/format';
import { apiSend } from '@/lib/api';
import { toast } from '@/components/ui';
import { Pager } from '@/features/system/security/Pager';

// Every Security page is a dedicated link, exactly like Library:
// /security · /security/sessions · /security/login-activity ·
// /security/sign-in-methods · /security/audit-log — refresh,
// back/forward and a shared link stay on that page. Each page
// loads ONLY its own API section (fast), never the whole bundle.
// Old /security?tab=… links redirect to the dedicated page.
const TABS = [
  ['account', 'Access & Protection', '/security'],
  ['sessions', 'Active Sessions', '/security/sessions'],
  ['login', 'Login Activity', '/security/login-activity'],
  ['methods', 'Sign-in methods', '/security/sign-in-methods'],
  ['audit', 'Audit Log', '/security/audit-log'],
];
export const SECURITY_TABS = TABS;
const LOGIN_FILTERS = ['All', 'Successful', 'Failed', 'Blocked'];
const AUDIT_FILTERS = ['All', 'Content', 'Settings', 'Security'];
const filterFromParam = (raw, allowed) => allowed.find(
  f => f.toLowerCase() === String(raw || '').toLowerCase()) || 'All';

function Security({ tab = 'account' }) {
  const { data, items, error, reload, setData } = useResource(`security/${tab}`);
  const [params, updateUrl] = useUrlState();
  const router = useRouter();
  // Old ?tab= link -> dedicated page (filter rides along).
  useEffect(() => {
    const old = params.get('tab');
    const hit = TABS.find(([id]) => id === old);
    if (hit && hit[0] !== tab) {
      const f = params.get('filter');
      router.replace(hit[2] + (f ? `?filter=${encodeURIComponent(f)}` : ''));
    }
  }, [params, router, tab]);
  const loginFilter = filterFromParam(params.get('filter'), LOGIN_FILTERS);
  const setLoginFilter = f => updateUrl({
    filter: f === 'All' ? null : f.toLowerCase() });
  const [loginQ, setLoginQ] = useState('');
  const [loginPage, setLoginPage] = useState(1);
  const auditFilter = filterFromParam(params.get('filter'), AUDIT_FILTERS);
  const setAuditFilter = f => updateUrl({
    filter: f === 'All' ? null : f.toLowerCase() });
  const [auditQ, setAuditQ] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  // One loading truth for EVERY tab: skeleton while loading,
  // error + Retry when the first load failed — never a false
  // "No entries" / "—" sitting where data has not arrived yet.
  const loading = data === undefined && !error;
  const loadFailed = data === undefined && !!error;
  const [confirm, setConfirm] = useState(null);
  const [codesOpen, setCodesOpen] = useState(false);
  const [freshCodes, setFreshCodes] = useState(null); // just generated
  const [codesNote, setCodesNote] = useState('');
  const generateCodes = async () => {
    const r = await apiSend('/admin/security', 'POST',
      { action: 'generate-recovery-codes' });
    if (!r.ok) {
      setFreshCodes(null);
      setCodesNote(`Recovery codes were not generated — ${r.error}`);
      setCodesOpen(true);
      return;
    }
    const codes = r.data?.recoveryCodes || r.data?.recovery_codes
      || r.data?.codes || r.data?.item?.recoveryCodes || null;
    setFreshCodes(Array.isArray(codes) && codes.length ? codes : null);
    setCodesNote(Array.isArray(codes) && codes.length
      ? 'Save these codes somewhere safe — they are shown only now. Old codes no longer work.'
      : 'New recovery codes were generated, but the API did not return them to show here. Generate again after the API returns codes, and keep them safe.');
    setCodesOpen(true);
    reload();
  };

  const sessions = (data && Array.isArray(data.sessions)) ? data.sessions : (items || []);
  // API login result is success|failed|blocked; the filter tabs
  // say Successful|Failed|Blocked — normalise once, or the
  // Successful tab never matches a single row.
  const resultLabel = r => ({ success: 'Successful', successful: 'Successful',
    failed: 'Failed', blocked: 'Blocked' }[String(r || '').toLowerCase()]
    || r || '—');
  const loginLog = ((data && Array.isArray(data.loginActivity)) ? data.loginActivity : [])
    .map(e => ({ ...e, result: resultLabel(e.result),
      device: e.device_label || e.device,
      at: e.at || e.created_at }));
  const auditLog = ((data && Array.isArray(data.auditLog)) ? data.auditLog : [])
    .map(e => ({ ...e,
      category: e.category
        ? String(e.category).charAt(0).toUpperCase() + String(e.category).slice(1)
        : 'System',
      // Raw entity UUIDs never reach the owner (title/session ids).
      action: cleanAuditText(e.action) || 'Action',
      detail: cleanAuditText(e.detail),
      at: e.at || e.created_at }));
  const passkeys = ((data && Array.isArray(data.passkeys)) ? data.passkeys : [])
    .map(p => ({ ...p,
      name: p.name || p.label || p.device || 'Passkey',
      createdAt: p.createdAt || p.created_at || null,
      lastUsedAt: p.lastUsedAt || p.last_used_at || null }));

  const loginFiltered = useMemo(() => loginLog.filter(e => {
    if (loginFilter !== 'All' && String(e.result || '').toLowerCase() !== loginFilter.toLowerCase()) return false;
    if (loginQ.trim()) {
      const n = loginQ.trim().toLowerCase();
      return [e.device, e.place, e.ip].some(v => String(v || '').toLowerCase().includes(n));
    }
    return true;
  }), [loginLog, loginFilter, loginQ]);
  const auditFiltered = useMemo(() => auditLog.filter(e => {
    if (auditFilter !== 'All' && String(e.category || '').toLowerCase() !== auditFilter.toLowerCase()) return false;
    if (auditQ.trim()) {
      const n = auditQ.trim().toLowerCase();
      return [e.action, e.detail].some(v => String(v || '').toLowerCase().includes(n));
    }
    return true;
  }), [auditLog, auditFilter, auditQ]);

  const act = async (action, extra, msg) => {
    // Instant: session logout removes the row, recognise clears the
    // New-device badge, passkey remove drops the row — on click,
    // with rollback if the server refuses.
    const prev = data;
    setData(d => {
      if (!d) return d;
      if (action === 'logout-session' && Array.isArray(d.sessions)) {
        return { ...d, sessions: d.sessions.filter(s => s.id !== extra.id) };
      }
      if (action === 'recognise-session' && Array.isArray(d.sessions)) {
        return { ...d, sessions: d.sessions.map(s => (s.id === extra.id ? { ...s, newDevice: false } : s)) };
      }
      if (action === 'remove-passkey' && Array.isArray(d.passkeys)) {
        return { ...d, passkeys: d.passkeys.filter(p => p.id !== extra.id) };
      }
      if (action === 'logout-everywhere' && Array.isArray(d.sessions)) {
        return { ...d, sessions: d.sessions.filter(s => s.current) };
      }
      return d;
    });
    const ok = await saveTo('security', { action, ...extra }, msg);
    if (ok) reload();
    else setData(prev);
    return ok;
  };

  return (
    <AdminShell active="security" title="Security">
      <div className="tabs" role="group" aria-label="Security" style={{ marginBottom: 14 }}>
        {TABS.map(([id, label, href]) => (
          <Link key={id} href={href} aria-current={tab === id ? 'page' : undefined}
            className={tab === id ? 'on' : ''}
            onMouseEnter={() => prefetchResource(`security/${id}`)}
            onFocus={() => prefetchResource(`security/${id}`)}>{label}</Link>
        ))}
      </div>

      {loadFailed ? (
        <div className="card"><LoadError error={error} what="security" onRetry={reload} /></div>
      ) : loading ? (
        <div className="card"><Skeleton variant="list" rows={4} label="Loading security…" /></div>
      ) : <>

      {tab === 'account' ? (<>
        <div className="grid g2">
          <div className="card">
            <div className="chead"><h3>Access &amp; Protection</h3></div>
            <div className="rowline"><div className="grow"><b>Admin sign-in</b>
              <div className="small muted">Password + recovery codes</div></div>
              <Badge tone="green">On</Badge></div>
            <div className="rowline"><div className="grow"><b>Session length</b></div>
              <Badge tone="blue">{`${data?.session_hours ?? data?.settings?.session_hours ?? 24} hours`}</Badge></div>
            <div className="rowline"><div className="grow"><b>Active sessions</b></div>
              <Badge>{data?.active_sessions ?? sessions.length}</Badge></div>
            <div className="rowline"><div className="grow"><b>IP bans</b></div>
              <Badge tone={(data?.ip_ban_count ?? 0) > 0 ? 'amber' : 'grey'}>
                {data?.ip_ban_count ?? (data?.ipBans || data?.ip_bans || []).length}</Badge></div>
            <div className="rowline"><div className="grow"><b>Log retention</b></div>
              <Badge tone="blue">{`${data?.log_retention_days ?? 30} days`}</Badge></div>
          </div>
          <div className="card">
            <div className="chead"><h3>Key security</h3></div>
            <div className="rowline"><div className="grow"><b>Encryption key</b>
              <div className="small muted">Masked · never shown · never in backup</div></div>
              <Badge tone={data?.encryption_key_set ? 'green' : 'amber'}>
                {data?.encryption_key_set ? 'Set' : 'Your action'}</Badge></div>
            <div className="rowline"><div className="grow"><b>API keys</b>
              <div className="small muted">Masked everywhere</div></div>
              <Link className="btn sm" href="/api-keys">Open</Link></div>
            <div className="rowline"><div className="grow"><b>Passkeys</b></div>
              <Badge>{data?.passkey_count ?? passkeys.length}</Badge></div>
          </div>
        </div>
        <div className="card mt">
          <div className="chead"><h3>Blocked embed hosts</h3>
            {data?.embed_allowlist_configured
              ? <Badge tone="green">Exact-host ON</Badge>
              : <Badge tone="amber">Allowlist not configured</Badge>}</div>
          {!data?.embed_allowlist_configured ? (
            <Empty text="No Embed provider yet — add one in Media Server → Embed System" />
          ) : (data?.blocked_embed_hosts || []).length === 0 ? (
            <Empty text="No blocked embed hosts" />
          ) : data.blocked_embed_hosts.map(h => (
            <div className="rowline" key={h.host} style={{ flexWrap: 'wrap', rowGap: 6 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <b className="mono" style={{ wordBreak: 'break-all' }}>{h.host}</b>
                <div className="small muted">
                  {h.sources} source{h.sources === 1 ? '' : 's'} · {h.titles} title{h.titles === 1 ? '' : 's'}</div>
              </div>
              <Badge tone="red">Blocked at play</Badge>
              <Link className="btn sm" href="/media-server?tab=embed">Fix</Link>
            </div>
          ))}
        </div>
      </>) : null}

      {tab === 'sessions' ? (
        <div className="card">
          <div className="chead"><h3>Active Sessions</h3>
            <span className="sp"><button type="button" className="btn danger sm"
              onClick={() => setConfirm({ kind: 'logout-everywhere' })}>Log out everywhere</button></span></div>
          {data === undefined && error ? <LoadError error={error} what="security" onRetry={reload} />
            : data === undefined ? <Skeleton variant="list" rows={3} label="Loading sessions…" />
            : sessions.length === 0 ? <Empty text="No sessions beyond this device" /> : sessions.map((s, i) => (
            <div className="rowline" key={s.id ?? i}>
              <div className="grow">
                <b>{s.device_label || s.device || 'Device'}{s.os ? ` · ${s.os}` : ''}{s.browser ? ` · ${s.browser}` : ''}{' '}
                  {s.current ? <Badge tone="green">This device</Badge> : null}
                  {s.newDevice ? <Badge tone="amber">New device</Badge> : null}</b>
                <div className="small muted">
                  {[s.place, s.at ? `${relTimeAgo(s.at)}` : null, s.method, s.ip ? `IP ${s.ip}` : null].filter(Boolean).join(' · ')}</div>
              </div>
              {!s.current ? <>
                <button type="button" className="btn sm" onClick={() => act('recognise-session', { id: s.id }, 'Recognised')}>Recognise</button>
                <button type="button" className="btn danger sm" onClick={() => act('logout-session', { id: s.id }, 'Logged out')}>Log out</button>
              </> : null}
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'login' ? (
        <div className="card">
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
            <div className="tabs">
              {['All', 'Successful', 'Failed', 'Blocked'].map(f => (
                <button type="button" key={f} className={loginFilter === f ? 'on' : ''}
                  onClick={() => { setLoginFilter(f); setLoginPage(1); }}>{f}</button>
              ))}
            </div>
            <div className="search" style={{ flex: 1, minWidth: 200, maxWidth: 300, marginLeft: 'auto' }}>{I.search}
              <input value={loginQ} onChange={e => { setLoginQ(e.target.value); setLoginPage(1); }}
                placeholder="Device, place, IP…" aria-label="Search login activity" /></div>
          </div>
          {loginFiltered.length === 0 ? <Empty text="No entries match" />
            : loginFiltered.slice((loginPage - 1) * 15, loginPage * 15).map((e, i) => (
              <div className="rowline" key={e.id ?? i}>
                <Badge tone={e.result === 'Successful' ? 'green' : e.result === 'Blocked' ? 'red' : 'amber'}>{e.result}</Badge>
                <div className="grow"><b>{e.device || 'Device'}
                  {e.newDevice ? <> <Badge tone="amber">New device</Badge></> : null}</b>
                  <div className="small muted">{[e.username, e.browser, e.method, e.reason, e.place].filter(Boolean).join(' · ')}</div></div>
                <span className="mono" style={{ overflowWrap: "anywhere" }}>{e.ip || "—"}</span>
                <span className="small muted">{relTimeAgo(e.at)}</span>
              </div>
            ))}
          <Pager page={loginPage} pages={Math.max(1, Math.ceil(loginFiltered.length / 15))} setPage={setLoginPage} />
        </div>
      ) : null}

      {tab === 'methods' ? (
        <>
          <div className="card mb">
            <div className="chead"><h3>Sign-in methods</h3></div>
            <div className="rowline"><div className="grow"><b>Password</b></div>
              <Badge tone="green">On</Badge></div>
            <div className="rowline"><div className="grow"><b>Recovery codes</b>
              <div className="small muted">One code = one sign-in</div></div>
              <Badge tone="green">On</Badge></div>
            <div className="rowline"><div className="grow"><b>Passkey / Face ID</b></div>
              <Badge>{data?.adminPasskey || 'Not available'}</Badge></div>
            <div className="rowline"><div className="grow"><b>PC QR + phone Face ID</b></div>
              <Badge>{data?.pcQr || 'Not available'}</Badge></div>
          </div>
          <div className="grid g2">
            <div className="card">
              <div className="chead"><h3>Passkeys</h3></div>
              {passkeys.length === 0 ? <Empty text="No passkeys" /> : passkeys.map((p, i) => (
                <div className="rowline" key={p.id ?? i}>
                  <div className="grow"><b>{p.name || p.device || 'Passkey'}
                    {p.current ? <> <Badge tone="green">This device</Badge></> : null}</b>
                    <div className="small muted">{[p.createdAt ? `Added ${dhakaDateTime(p.createdAt)}` : null,
                      p.lastUsedAt ? `last used ${relTimeAgo(p.lastUsedAt)}` : 'never used'].filter(Boolean).join(' · ')}</div></div>
                  <button type="button" className="btn danger sm" disabled={p.current}
                    onClick={() => setConfirm({ kind: 'remove-passkey', passkey: p })}>Remove passkey</button>
                </div>
              ))}
            </div>
            <div className="card">
              <div className="chead"><h3>Recovery codes</h3>
                <Badge>{data?.recoveryRemaining ?? '—'} remaining</Badge></div>
              <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                <button type="button" className="btn primary sm"
                  onClick={() => setConfirm({ kind: 'new-codes' })}>
                  Generate new codes</button>
              </div>
              <div className="small muted" style={{ marginTop: 8 }}>
                New codes are shown once. Old codes stop working.</div>
            </div>
          </div>
        </>
      ) : null}

      {tab === 'audit' ? (
        <div className="card">
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
            <div className="tabs">
              {AUDIT_FILTERS.map(f => (
                <button type="button" key={f} className={auditFilter === f ? 'on' : ''}
                  onClick={() => { setAuditFilter(f); setAuditPage(1); }}>{f}</button>
              ))}
            </div>
            <div className="search" style={{ flex: 1, minWidth: 200, maxWidth: 300, marginLeft: 'auto' }}>{I.search}
              <input value={auditQ} onChange={e => { setAuditQ(e.target.value); setAuditPage(1); }}
                placeholder="Title or setting…" aria-label="Search audit log" /></div>
          </div>
          {auditFiltered.length === 0 ? <Empty text="No entries match" />
            : auditFiltered.slice((auditPage - 1) * 15, auditPage * 15).map((e, i) => (
              <div className="rowline" key={e.id ?? i}>
                <Badge tone="blue">{e.category || 'System'}</Badge>
                <div className="grow"><b>{e.action}</b>
                  <div className="small muted">{[e.detail, e.device, e.ip ? `IP ${e.ip}` : null].filter(Boolean).join(' · ')}</div></div>
                <span className="small muted">{relTimeAgo(e.at)}</span>
              </div>
            ))}
          <Pager page={auditPage} pages={Math.max(1, Math.ceil(auditFiltered.length / 15))} setPage={setAuditPage} />
        </div>
      ) : null}

      </>}

      {codesOpen ? (() => {
        const codes = freshCodes
          || (data && Array.isArray(data.recoveryCodes) && data.recoveryCodes.length
            ? data.recoveryCodes : null);
        return (
        <Modal title="Recovery codes"
          sub={data?.recoveryRemaining != null
            ? `${data.recoveryRemaining} remaining` : undefined}
          onClose={() => setCodesOpen(false)} foot={<>
            {codes ? (
              <button type="button" className="btn" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(codes.join('\n'));
                  toast('Recovery codes copied');
                } catch { toast('Copy failed', true); }
              }}>Copy codes</button>) : null}
            <button type="button" className="btn primary" onClick={() => setCodesOpen(false)}>Done</button>
          </>}>
          {codesNote ? (
            <div className="pp-note" style={{ marginBottom: 12 }}><span>{codesNote}</span></div>
          ) : null}
          {codes
            ? codes.map((c, i) => (
              <div className="mono" key={i}
                style={{ padding: '7px 10px', border: '1px solid var(--line)',
                  borderRadius: 10, marginBottom: 7, overflowWrap: 'anywhere' }}>{c}</div>))
            : <Empty text="No codes to show — codes appear here only right after Generate. Generate new codes to see a fresh set." />}
        </Modal>
        );
      })() : null}

      {confirm ? (
        <Confirm
          title={confirm.kind === 'logout-everywhere' ? 'Log out everywhere'
            : confirm.kind === 'remove-passkey' ? 'Remove passkey' : 'Generate new recovery codes'}
          confirmLabel={confirm.kind === 'new-codes' ? 'Generate new' : confirm.kind === 'remove-passkey' ? 'Remove' : 'Log out everywhere'}
          body={confirm.kind === 'logout-everywhere'
            ? 'Every session will be logged out, including this device.'
            : confirm.kind === 'remove-passkey'
              ? `Passkey “${confirm.passkey.name || confirm.passkey.device || ''}” will be removed.`
              : 'Old recovery codes will stop working.'}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const c = confirm; setConfirm(null);
            if (c.kind === 'logout-everywhere') await act('logout-everywhere', {}, 'Logged out everywhere');
            if (c.kind === 'remove-passkey') await act('remove-passkey', { id: c.passkey.id }, 'Passkey removed');
            if (c.kind === 'new-codes') await generateCodes();
          }} />
      ) : null}
    </AdminShell>
  );
}

export default function SecurityPage({ tab = 'account' }) {
  return <Suspense fallback={<Skeleton variant="list" rows={4} label="Loading security…" />}><Security tab={tab} /></Suspense>;
}
