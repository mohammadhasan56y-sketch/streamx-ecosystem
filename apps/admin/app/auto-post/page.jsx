'use client';
import './auto-post.css';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Toggle, Modal, Empty, Skeleton, useResource, useUrlTab, saveTo, toast } from '@/components/ui';
import { relTimeAgo } from '@/lib/utils/format';
import { providerStatusOf, providerCheckNote } from '@/lib/utils/providerStatus';

// Auto Post = Telegram and Facebook, completely separate
// (preview-2): each has its own status, template, preview and
// log. Telegram public bot posts to the channel; the private
// admin bot (warnings only) lives inside the Telegram section.
// Bots/pages are configured ONLY in API Keys.
const CHANNELS = [
  ['telegram_public', 'Telegram Public Bot', 'TG', '#14506e', 'Public channel post'],
  ['telegram_admin', 'Telegram Private Admin Bot', 'TG', '#5c2a4a', 'Private warnings — only you'],
  ['facebook', 'Facebook', 'f', '#123a7a', 'Facebook Page post'],
];
const POST_CHANNELS = CHANNELS.filter(([id]) => id !== 'telegram_admin');
// Best-design default templates — the SAME text and placeholders
// the API renders (services/autopost DEFAULT_TEMPLATES):
// {title} {year} {type} {rating} {genres} {language} {quality}
// {story} {url} {sx_id}. The old admin defaults invented {link},
// which the API does not render — it would have posted literally.
// Newlines are part of the design and stay verbatim end to end.
const DEFAULT_TEMPLATES = {
  // Owner-exact Telegram templates — identical to the API
  // (services/autopost): no summary, no rating, no hashtags, no
  // printed URL; the Watch on StreamX button carries the link.
  telegram: ['{title} ({year})', '━━━━━━━━━━━━━━━━',
    '⏱️ {runtime}  •  🏷 {age}', '🎭 {genres}',
    '🔊 {audio}', '💿 {qualities}'].join('\n'),
  telegram_series: ['{title} ({year})', '📺 NEW EPISODE',
    '━━━━━━━━━━━━━━━━', '🆕 {episode}', '📼 {season_line}',
    '🏷 {age}', '🎭 {genres}', '🔊 {audio}',
    '💿 {qualities}'].join('\n'),
  facebook: ['🎬 New on StreamX: {title} ({year})', '',
    '⭐ Rating: {rating}   🎭 {genres}',
    '🌐 Language: {language}   📺 Quality: {quality}', '',
    '{story}', '', '▶️ Watch now: {url}', '',
    '#StreamX #NewRelease #WatchOnline'].join('\n'),
};
const unescapeTpl = v => (typeof v === 'string' ? v.replace(/\\n/g, '\n') : v);
const TG_VARS = ['{title}', '{year}', '{runtime}', '{age}',
  '{genres}', '{audio}', '{qualities}', '{episode}', '{season_line}'];
const FB_VARS = ['{title}', '{year}', '{type}', '{rating}',
  '{genres}', '{language}', '{quality}', '{story}', '{url}'];
const ALERTS = ['Processing failed', 'Source broken', 'Site or API down',
  'Admin login from a new device', 'Too many attempts', 'New request'];
const ALERT_KEYS = { 'Processing failed': 'processing_failed',
  'Source broken': 'source_broken', 'Site or API down': 'site_down',
  'Admin login from a new device': 'new_device_login',
  'Too many attempts': 'too_many_attempts', 'New request': 'new_request' };

function AutoPost() {
  const { data, items, reload } = useResource('auto-post');
  // Telegram bot status comes from the SAME source as the API Keys
  // page (GET /admin/api-keys instances) — never a separate
  // hardcoded / not-connected derivation on this page.
  const keysRes = useResource('api-keys');
  const channels = {};
  (items || []).forEach(c => {
    let id = String(c.channel || c.id || '').toLowerCase();
    if (id === 'telegram') id = 'telegram_public';
    if (id === 'telegram_private' || id === 'telegram_alerts') id = 'telegram_admin';
    channels[id] = c;
  });
  // Alternate API shapes: data.telegram {public, admin} / data.bots /
  // top-level telegram_public + telegram_admin / channel_statuses.
  const tg = (data && (data.telegram || data.bots)) || {};
  if (tg.public && !channels.telegram_public) channels.telegram_public = tg.public;
  if ((tg.admin || tg.private) && !channels.telegram_admin) {
    channels.telegram_admin = tg.admin || tg.private;
  }
  if (data?.telegram_public && !channels.telegram_public) {
    channels.telegram_public = data.telegram_public;
  }
  if (data?.telegram_admin && !channels.telegram_admin) {
    channels.telegram_admin = data.telegram_admin;
  }
  const cs = (data && data.channel_statuses) || {};
  if (cs.telegram && !channels.telegram_public) channels.telegram_public = cs.telegram;
  if (cs.telegram_admin && !channels.telegram_admin) {
    channels.telegram_admin = cs.telegram_admin;
  }
  const [autoOn, setAutoOn] = useState({});
  const [triggers, setTriggers] = useState({ newTitle: true, newEpisode: true, comingSoon: true });
  const [trigDirty, setTrigDirty] = useState(false);
  // Dedicated tab link: /auto-post?tab=telegram|facebook — refresh stays.
  const [tab, setTab] = useUrlTab(['telegram', 'facebook']);
  const [templates, setTemplates] = useState({ ...DEFAULT_TEMPLATES });
  const [tplDirtyKeys, setTplDirtyKeys] = useState({});
  const [savingAll, setSavingAll] = useState(false);
  const [alerts, setAlerts] = useState({});
  const [alertDirty, setAlertDirty] = useState(false);
  const [confirmTest, setConfirmTest] = useState(false);
  const [tplKind, setTplKind] = useState('telegram'); // telegram | telegram_series
  const tplRef = useRef(null);

  useEffect(() => {
    if (!data) return;
    if (data.triggers) setTriggers(data.triggers);
    if (data.templates) {
      setTemplates(t => {
        const next = { ...t };
        for (const k of Object.keys(DEFAULT_TEMPLATES)) {
          // telegram template may arrive keyed telegram_public;
          // newlines are preserved verbatim (only literal \n and
          // CRLF are normalised to real newlines).
          const raw = data.templates[k]
            ?? (k === 'telegram' ? data.templates.telegram_public : undefined);
          const v = unescapeTpl(raw);
          if (v && String(v).trim()) next[k] = String(v).replace(/\r\n/g, '\n');
        }
        return next;
      });
    }
    if (data.alerts) setAlerts(data.alerts);
    const on = {};
    CHANNELS.forEach(([id]) => {
      // Saved On/Off preference, not the connected-gated autoPost —
      // a disconnected channel must not flip its saved toggle off.
      on[id] = (channels[id]?.autoPost_saved ?? channels[id]?.autoPost) !== false;
    });
    setAutoOn(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const recent = (data && Array.isArray(data.recent)) ? data.recent : [];
  // Not-connected channels: every control that would post is disabled
  // with the reason written next to it. Stored On/Off preferences are
  // kept, but nothing can send until a channel key is connected.
  const loading = items === undefined && keysRes.items === undefined;
  // API Keys instance truth, same rules as the API Keys page:
  // provider aliases, check result wins, placeholder rows with
  // nothing saved are not a saved instance.
  const keyStatusOf = providerStatusOf;
  const telegramKeyState = id => {
    if (keysRes.items === undefined) return null; // still loading
    const aliases = id === 'telegram_public'
      ? ['telegram_public', 'telegram', 'telegram-public',
        'telegram_bot', 'telegram-bot']
      : ['telegram_admin', 'telegram_private', 'telegram-admin',
        'telegram-private', 'telegram_alerts', 'telegram-alerts'];
    const list = keysRes.items.filter(k => [k.provider, k.provider_key,
      k.canonical_provider].some(v => aliases.includes(String(v || '').toLowerCase())));
    const real = list.filter(k => keyStatusOf(k) !== 'not-connected'
      || k.saved === true
      || (typeof k.masked === 'string' && k.masked)
      || (k.masked && typeof k.masked === 'object'
        && Object.values(k.masked).some(Boolean)));
    if (!real.length) return { saved: false, status: 'not-connected', note: '' };
    const rank = { ready: 3, unchecked: 2, failed: 1, 'not-connected': 0 };
    const best = [...real].sort((a, b) =>
      rank[keyStatusOf(b)] - rank[keyStatusOf(a)])[0];
    return { saved: true, status: keyStatusOf(best),
      note: providerCheckNote(best) };
  };
  const tgPublicKey = telegramKeyState('telegram_public');
  const tgAdminKey = telegramKeyState('telegram_admin');
  const channelConnected = id => !!(channels[id]?.connected
    || channels[id]?.status === 'ready'
    || (data && data.channels_connected
      && (data.channels_connected[id]
        || (id === 'telegram_public' && data.channels_connected.telegram))));
  const isConnected = id => {
    // Both payloads read the SAME saved instance, so either one
    // saying Ready is the truth. The old rule let the API Keys
    // copy veto the channel copy (and vice versa), which showed
    // a saved, working bot as "Not connected".
    const key = id === 'telegram_public' ? tgPublicKey
      : id === 'telegram_admin' ? tgAdminKey : null;
    if (key && key.status === 'ready') return true;
    return channelConnected(id);
  };
  // A saved channel/bot (even "Saved — not checked" or Failed)
  // can be tested: the test itself is the check. Only
  // nothing-saved disables it. The auto-post payload carries the
  // instance status even when the API Keys fetch failed, so a
  // saved bot never loses its test button to a second fetch.
  const isSaved = id => {
    const key = id === 'telegram_public' ? tgPublicKey
      : id === 'telegram_admin' ? tgAdminKey : null;
    if (key) return key.saved;
    const st = String(channels[id]?.status || '').toLowerCase();
    return channels[id]?.saved === true || isConnected(id)
      || ['unchecked', 'saved', 'failed', 'ready'].includes(st);
  };
  const isTestable = id => isConnected(id) || isSaved(id);
  const tabId = tab === 'telegram' ? 'telegram_public' : tab;
  const tabTestable = isTestable(tabId);
  const telegramAdminSaved = isSaved('telegram_admin');
  const telegramAdminTestable = isTestable('telegram_admin');
  const anyTestable = POST_CHANNELS.some(([id]) => isTestable(id));
  const tplKey = tab === 'telegram' ? tplKind : 'facebook';
  const previewText = (templates[tplKey] || '')
    .replaceAll('{title}', 'Title').replaceAll('{year}', '2026')
    .replaceAll('{type}', 'Movie').replaceAll('{rating}', '8.5/10')
    .replaceAll('{genres}', 'Drama').replaceAll('{quality}', '1080p')
    .replaceAll('{qualities}', '1080p · 720p')
    .replaceAll('{language}', 'Bangla').replaceAll('{audio}', 'Bangla')
    .replaceAll('{runtime}', '2h 5m').replaceAll('{age}', '13+')
    .replaceAll('{episode}', 'S01 E05')
    .replaceAll('{season_line}', 'Season 1 · Episode 5')
    .replaceAll('{story}', 'Story…').replaceAll('{sx_id}', 'SX1001')
    .replaceAll('{url}', 'mystreamx.site')
    .replaceAll('{link}', 'mystreamx.site');
  // Recent posts truth: the API sends ONE LOG ROW PER CHANNEL
  // ATTEMPT ({channel, kind, status, detail, created_at, title}),
  // not a {sent:{telegram:true}} map. The old UI read p.sent, so
  // every badge fell back to "Not connected" even under a
  // Connected card. Group attempts of the same post (same title +
  // kind + minute) and badge only the channels actually attempted.
  const recentGroups = (() => {
    const groups = [];
    const byKey = new Map();
    for (const p of recent) {
      if (p && (p.statuses || p.sent)) {
        // API grouped shape: statuses/details carry ONLY the
        // channels actually attempted; sent defaults false for
        // every channel, so reading sent alone re-invents
        // "Not connected" badges for channels never attempted.
        const statuses = p.statuses || {};
        const attempted = POST_CHANNELS.map(([id]) => id)
          .filter(id => statuses[id] !== undefined
            || (id === 'telegram_public' && statuses.telegram !== undefined));
        groups.push({ title: p.title, at: p.at || p.created_at,
          attempts: (attempted.length ? attempted
            : POST_CHANNELS.map(([id]) => id)
              .filter(id => p.sent && (p.sent[id]
                || (id === 'telegram_public' && p.sent.telegram))))
            .map(id => ({ channel: id,
              status: String(statuses[id]
                ?? (id === 'telegram_public' ? statuses.telegram : undefined)
                ?? ((p.sent?.[id]
                  || (id === 'telegram_public' && p.sent?.telegram))
                  ? 'sent' : 'not_connected')).toLowerCase(),
              detail: p.details?.[id]
                || (id === 'telegram_public' ? p.details?.telegram : '') || '' })) });
        continue;
      }
      const at = p.created_at || p.at;
      const minute = at ? Math.floor(new Date(at).getTime() / 60000) : 0;
      const key = `${p.title_id || p.title || ''}|${p.kind || ''}|${minute}`;
      let g = byKey.get(key);
      if (!g) {
        g = { title: p.title || (p.kind === 'test' ? 'Test post'
            : p.kind === 'alert' ? 'Test alert' : 'Post'),
          at, attempts: [] };
        byKey.set(key, g); groups.push(g);
      }
      const ch = String(p.channel || '').toLowerCase();
      g.attempts.push({
        channel: ch === 'telegram' ? 'telegram_public' : ch,
        status: String(p.status || '').toLowerCase(),
        detail: p.detail || '' });
    }
    return groups.slice(0, 12);
  })();
  const attemptBadge = a => {
    const name = (CHANNELS.find(([id]) => id === a.channel)?.[1]
      || a.channel).replace(' Public Bot', '').replace(' Private Admin Bot', ' Private');
    if (a.status === 'sent') return <Badge tone="green">{`${name} · Sent ✓`}</Badge>;
    if (a.status === 'failed') return <Badge tone="red">{`${name} · Failed`}</Badge>;
    return <Badge>{`${name} · Not connected`}</Badge>;
  };

  // ONE sticky Save bar for the whole page (prototype): the three
  // section saves (Post when / Template / Private alerts) keep
  // their exact handlers and run in order; only sections actually
  // edited are sent, a section's unsaved mark clears only on its
  // own success, and any failure is reported by name at the end.
  const tplDirtyList = Object.keys(tplDirtyKeys).filter(k => tplDirtyKeys[k]);
  const dirtySections = [trigDirty && 'Post when',
    tplDirtyList.length && 'Template',
    alertDirty && 'Private alerts'].filter(Boolean);
  const anyDirty = dirtySections.length > 0;
  const saveAll = async () => {
    if (!anyDirty || savingAll) return;
    setSavingAll(true);
    const failed = [];
    let saved = 0;
    if (trigDirty) {
      if (await saveTo('auto-post', { action: 'triggers', triggers }, 'Saved')) {
        setTrigDirty(false); saved++;
      } else failed.push('Post when');
    }
    for (const k of tplDirtyList) {
      if (await saveTo('auto-post',
        { action: 'template', channel: k, template: templates[k] },
        'Template saved')) {
        setTplDirtyKeys(st => ({ ...st, [k]: false })); saved++;
      } else failed.push('Template');
    }
    if (alertDirty) {
      if (await saveTo('auto-post', { action: 'alerts', alerts }, 'Alerts saved')) {
        setAlertDirty(false); saved++;
      } else failed.push('Private alerts');
    }
    setSavingAll(false);
    if (failed.length) {
      toast(`Not saved: ${[...new Set(failed)].join(', ')} — still unsaved below`, true);
    } else if (saved > 1) toast('All changes saved');
  };
  const unsavedBadge = on => (on
    ? <Badge tone="amber">Unsaved</Badge> : null);

  const sendTest = async () => {
    setConfirmTest(false);
    if (await saveTo('auto-post', { action: 'test-post', channel: tab === 'telegram' ? 'telegram_public' : tab }, 'Test post sent')) reload();
  };

  // ---- separate section pieces (Telegram / Facebook) ----
  const statusBadge = id => {
    const connected = isConnected(id);
    const saved = isSaved(id);
    return loading ? <Badge>Checking…</Badge>
      : connected ? <Badge tone="green">Connected ✓</Badge>
      : saved ? <Badge tone="amber">Saved — not checked</Badge>
      : <Badge>Not connected</Badge>;
  };
  // Small metadata card, same size as the API Keys cards
  // (.kcard in a 240-320px column) — never a full-width slab.
  const channelCard = (id, name, mark, color, role, provider) => (
    <div className="kcard">
      <span className="logo" style={{ background: color }}>{mark}</span>
      <b>{name}</b>
      <span className="small muted" style={{ display: 'block', margin: '3px 0 10px' }}>
        {role}</span>
      <span className="foot" style={{ flexWrap: 'wrap', rowGap: 8 }}>
        {statusBadge(id)}
        <Toggle on={autoOn[id] !== false} disabled={!isConnected(id)}
          label={`${name} auto post`}
          onChange={async v => { setAutoOn({ ...autoOn, [id]: v });
            if (!(await saveTo('auto-post', { action: 'channel-toggle', channel: id, on: v }, 'Saved')))
              setAutoOn(st => ({ ...st, [id]: !v })); }} />
        <Link className="go" style={{ flexBasis: '100%',
          textAlign: 'right', marginLeft: 0 }}
          href={`/api-keys?provider=${provider}`}>
          {isConnected(id) || isSaved(id) ? 'Configure →' : 'Connect →'}</Link>
      </span>
    </div>
  );
  // Channel card + Post-when side by side on desktop (channel
  // keeps its API Keys card width), stacked on mobile.
  const topGrid = channel => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14,
      alignItems: 'start', marginBottom: 14 }}>
      <div style={{ flex: '0 1 320px', minWidth: 'min(240px,100%)' }}>
        {channel}</div>
      <div style={{ flex: '1 1 300px', minWidth: 'min(300px,100%)' }}>
        {triggersCard}</div>
    </div>
  );
  const triggersCard = (
    <div className="card mb">
      <div className="chead"><h3>Post when</h3>
        <span className="sp" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {unsavedBadge(trigDirty)}
          <span className="small muted">All channels</span></span></div>
      {[['newTitle', 'New title published'], ['newEpisode', 'New episode'], ['comingSoon', 'Coming Soon']].map(([k, label]) => (
        <div className="rowline" key={k}><div className="grow"><b>{label}</b></div>
          <Toggle on={!!triggers[k]} disabled={!anyTestable} label={label}
            onChange={v => { setTriggers({ ...triggers, [k]: v }); setTrigDirty(true); }} /></div>
      ))}
    </div>
  );
  const templateCard = (
    <div className="card mb">
      <div className="chead"><h3>Template</h3>
        <span className="sp" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {unsavedBadge(tplDirtyList.length > 0)}
        {tab === 'telegram' ? (
          <span className="tabs">
            {[['telegram', 'Movie'], ['telegram_series', 'Series / Episode']].map(([id, name]) => (
              <button type="button" key={id} className={tplKind === id ? 'on' : ''}
                onClick={() => setTplKind(id)}>{name}</button>
            ))}
          </span>) : null}</span></div>
      <textarea ref={tplRef} className="inp mono"
        style={{ minHeight: 120, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}
        value={templates[tplKey] || ''} aria-label={`${tab} template`}
        onChange={e => { setTemplates({ ...templates, [tplKey]: e.target.value }); setTplDirtyKeys(st => ({ ...st, [tplKey]: true })); }} />
      <div className="chips" style={{ marginTop: 10 }}>
        {(tab === 'telegram' ? TG_VARS : FB_VARS).map(v => (
          <button type="button" key={v} className="chip mono" onClick={() => {
            const el = tplRef.current;
            const pos = el ? el.selectionStart : (templates[tplKey] || '').length;
            const cur = templates[tplKey] || '';
            setTemplates({ ...templates, [tplKey]: cur.slice(0, pos) + v + cur.slice(pos) });
            setTplDirtyKeys(st => ({ ...st, [tplKey]: true }));
            if (el) el.focus();
          }}>{v}</button>
        ))}
      </div>
    </div>
  );
  const logCard = channelId => {
    const rows = recentGroups
      .map(g => ({ ...g, attempts: g.attempts.filter(a => a.channel === channelId) }))
      .filter(g => g.attempts.length);
    return (
      <div className="card mb">
        <div className="chead"><h3>{tab === 'telegram' ? 'Telegram log' : 'Facebook log'}</h3></div>
        {rows.length === 0 ? <Empty text="No posts yet" /> : rows.map((g, i) => (
          <div className="rowline" key={i} style={{ flexWrap: 'wrap', rowGap: 8 }}>
            <div className="grow" style={{ minWidth: 160 }}><b>{g.title}</b>
              <div className="small muted" style={{ marginTop: 2 }}>{relTimeAgo(g.at)}</div>
              {g.attempts.filter(a => a.detail && a.status !== 'sent').map((a, j) => (
                <div className="small muted" key={j} style={{ marginTop: 2 }}>{a.detail}</div>
              ))}</div>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {g.attempts.map((a, j) => <span key={j}>{attemptBadge(a)}</span>)}
            </span>
          </div>
        ))}
      </div>
    );
  };
  const previewCard = (
    <div className="card mb">
      <div className="chead"><h3>Preview</h3></div>
      <div className="phone sxproto-phone">
        <div className="ph"><div className="mark" style={{ width: 34, height: 34, fontSize: 16 }}>S</div>
          <div><b style={{ fontSize: 13.5, display: 'block', lineHeight: 1.2 }}>StreamX</b>
            <span style={{ fontSize: 11, color: '#7f91a4' }}>
              {tab === 'telegram' ? 'Telegram channel' : 'Facebook Page'}</span></div></div>
        <div className="tgpost">
          <div className="bnr"><span className="badge b-orange" style={{ alignSelf: 'flex-start', marginBottom: 6 }}>NEW</span><b>Title</b></div>
          <div className="cap" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{previewText || 'Template preview'}</div>
          {tab === 'telegram' ? <span className="watch">▶️ Watch on StreamX</span> : null}
        </div>
      </div>
    </div>
  );

  return (
    <AdminShell active="auto-post" title="Auto Post"
      headRight={
        <button type="button" className="btn" disabled={!tabTestable}
          title={tabTestable ? 'Sends a real test post to this channel'
            : 'Not saved — add it in API Keys first'}
          onClick={() => setConfirmTest(true)}>Send test post</button>}>
      <div className="sxproto-ap">
      <div className="tabs" role="group" aria-label="Auto Post"
        style={{ marginBottom: 14, maxWidth: '100%', overflowX: 'auto' }}>
        {[['telegram', 'Telegram'], ['facebook', 'Facebook']].map(([id, name]) => (
          <button type="button" key={id} className={tab === id ? 'on' : ''}
            aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>
        ))}
      </div>

      {tab === 'telegram' ? (<>
        {topGrid(channelCard('telegram_public', 'Telegram Public Bot', 'TG', '#14506e',
          'Public channel post', 'telegram_public'))}
        <div className="grid g21">
          <div style={{ minWidth: 0 }}>{templateCard}{logCard('telegram_public')}</div>
          <div style={{ minWidth: 0 }}>{previewCard}</div>
        </div>
        <div className="card mb">
          <div className="chead"><h3>Private alerts</h3>
            <span className="sp" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {unsavedBadge(alertDirty)}{statusBadge('telegram_admin')}</span></div>
          <div className="small muted" style={{ marginBottom: 10 }}>
            Private Admin Bot — warnings only, only you.
            {' '}<Link href="/api-keys?provider=telegram_admin">Configure in API Keys</Link>
          </div>
          <div style={{ display: 'grid', gap: '0 28px',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(260px,100%),1fr))' }}>
          {ALERTS.map(label => (
            <div className="rowline" key={label}><div className="grow"><b>{label}</b></div>
              <Toggle on={(alerts[label] ?? alerts[ALERT_KEYS[label]]) !== false}
                disabled={!telegramAdminTestable} label={label}
                onChange={v => { setAlerts({ ...alerts, [label]: v }); setAlertDirty(true); }} /></div>
          ))}
          </div>
          <div style={{ display: 'flex', gap: 9, marginTop: 14, flexWrap: 'wrap' }}>
            <button type="button" className="btn" disabled={!telegramAdminTestable}
              title={telegramAdminTestable ? '' : 'Private bot not saved — add it in API Keys'}
              onClick={async () => {
                await saveTo('auto-post', { action: 'test-alert', channel: 'telegram_admin' }, 'Test admin alert sent');
              }}>Send test alert</button>
          </div>
        </div>
      </>) : (<>
        {topGrid(channelCard('facebook', 'Facebook Page', 'f', '#123a7a',
          'Facebook Page post', 'facebook'))}
        <div className="grid g21">
          <div style={{ minWidth: 0 }}>{templateCard}{logCard('facebook')}</div>
          <div style={{ minWidth: 0 }}>{previewCard}</div>
        </div>
      </>)}

      <div className="sxproto-savebar" role="region" aria-label="Save changes">
        <span className={`sxproto-dot${anyDirty ? ' on' : ''}`} aria-hidden="true" />
        <span className="sxproto-savetext" aria-live="polite">
          {anyDirty
            ? <>Unsaved changes <span className="muted">· {dirtySections.join(' · ')}</span></>
            : 'All changes saved'}</span>
        <button type="button" className="btn primary"
          disabled={!anyDirty || savingAll} onClick={saveAll}>
          {savingAll ? <span className="spin" /> : null}Save</button>
      </div>
      </div>

      {confirmTest ? (
        <Modal title="Send test post" onClose={() => setConfirmTest(false)} foot={<>
          <button type="button" className="btn ghost" onClick={() => setConfirmTest(false)}>Cancel</button>
          <button type="button" className="btn primary" onClick={sendTest}>Send</button></>}>
          <p className="muted" style={{ margin: 0 }}>The test post goes to the real {tab} channel.</p>
        </Modal>
      ) : null}
    </AdminShell>
  );
}

export default function Page() {
  return <Suspense fallback={<Skeleton variant="list" rows={4} label="Loading auto post…" />}><AutoPost /></Suspense>;
}
