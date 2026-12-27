'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Modal, Confirm, Empty, Skeleton, LoadError, useResource, useUrlTab, saveTo, toast } from '@/components/ui';
import { apiSend } from '@/lib/api';
import { validateTemplate } from '@/lib/utils/embedTemplate';
import { dhakaDateTime } from '@/lib/utils/format';
import './media-server.css';

// Media Server = add/remove servers ONLY (owner 2026-12-26):
// Inbuilt Storage (Bunny Stream + Cloudflare R2), Worker &
// Encoding (Oracle/FFmpeg), Embed System (add/remove). No
// catalog data here — processing, broken sources and uploads
// live in Library; orphan/cache cleanup lives in Backup.
// Real data only, from GET /admin/media-providers. Each
// section has its own ?tab= link: refresh/back stay put.
const TABS = [
  ['storage', 'Inbuilt Storage'],
  ['worker', 'Worker & Encoding'],
  ['embed', 'Embed System'],
];
// New providers: inbuilt storage/worker + embed only.
const ADD_TYPES = ['embed', 'bunny', 'oracle_r2'];

// Which fields are templates/links, and how each is validated.
// An invalid template can never be saved — and an already-saved
// broken one shows its error as soon as Edit opens.
const FIELD_KIND = {
  movieTemplate: 'movie', episodeTemplate: 'episode', path: 'path',
  endpoint: 'endpoint', baseUrl: 'url', cdn: 'url', workerUrl: 'url',
  cdnHostname: 'host',
};

// Per-type Add Provider forms — only that type's real fields show.
// Legacy types (hls/api/upload) stay editable if already saved,
// but can no longer be added.
const TYPES = [
  ['embed', 'Embed', [['name', 'Provider name'],
    ['movieTemplate', 'Movie template — use {tmdb} / {imdb}'],
    ['episodeTemplate', 'Episode template — use {tmdb} {season} {episode}']]],
  ['hls', 'Direct / HLS', [['name', 'Provider name'], ['baseUrl', 'Base URL'],
    ['path', 'Path — use {tmdb} {season} {episode}'], ['format', 'Format (HLS / MP4)']]],
  ['api', 'API provider', [['name', 'Provider name'], ['baseUrl', 'Base URL'],
    ['authType', 'Auth (Bearer / API-key header / Basic)'],
    ['authHeader', 'Auth header name (optional)'], ['key', 'Key', 'password'],
    ['endpoint', 'Endpoint — use {tmdb} {season} {episode}']]],
  ['upload', 'Upload / Storage', [['name', 'Provider name'], ['endpoint', 'Endpoint'],
    ['accessKey', 'Access key ID', 'password'], ['secret', 'Secret access key', 'password'],
    ['bucket', 'Bucket'], ['cdn', 'CDN URL']]],
  ['oracle_r2', 'Oracle + R2', [['name', 'Provider name'],
    ['accountId', 'R2 Account ID', 'password'], ['endpoint', 'R2 S3 endpoint'],
    ['accessKey', 'Access key ID', 'password'], ['secret', 'Secret access key', 'password'],
    ['bucket', 'Bucket'], ['backupBucket', 'Backup bucket (optional)'],
    ['cdn', 'Public CDN URL'], ['workerUrl', 'Oracle worker URL'],
    ['workerToken', 'Oracle worker token', 'password']]],
  ['bunny', 'Bunny Stream', [['name', 'Provider name'], ['libraryId', 'Library ID', 'password'],
    ['apiKey', 'Library API key', 'password'],
    ['readOnlyApiKey', 'Read-only API key', 'password'],
    ['cdnHostname', 'CDN hostname'],
    ['webhookSecret', 'Webhook secret (optional)', 'password']]],
];
const TYPE_LABEL = { embed: 'Embed', hls: 'Direct-HLS', api: 'API provider', upload: 'Upload / Storage', oracle_r2: 'Oracle + R2', bunny: 'Bunny Stream' };

function MediaServer() {
  const { data, items, error: loadError, reload, setData } =
    useResource('media-providers');
  const [tab, setTab] = useUrlTab(TABS.map(([id]) => id));
  const providers = items || [];
  const [popup, setPopup] = useState(null); // {type, fields, editing}
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(null);
  const loading = items === undefined;
  const notConnected = data && data.connected === false;
  const storage = (data && data.storage) || {};
  const embedProviders = providers
    .filter(p => !['bunny', 'oracle_r2'].includes(p.type));
  const storageProviders = providers
    .filter(p => ['bunny', 'oracle_r2'].includes(p.type));
  const workerProviders = providers
    .filter(p => p.type === 'oracle_r2');

  const openAdd = () => { setError(''); setPopup({ type: 'embed', fields: {}, editing: null }); };
  const openEdit = p => {
    setError('');
    // Only this type's own fields enter the form, and every
    // secret/identifier field starts BLANK (masked placeholder) —
    // the old spread copied accessKey/apiKey/workerToken/… into
    // the form whenever the API sent them.
    const type = TYPES.find(([id]) => id === (p.type || 'embed')) || TYPES[0];
    const fields = {};
    for (const [k, , kind] of type[2]) {
      fields[k] = kind === 'password' ? '' : (p[k] ?? '');
    }
    setPopup({ type: type[0], fields, editing: p });
  };

  const fieldErrors = popup ? Object.fromEntries(
    (TYPES.find(([id]) => id === popup.type) || TYPES[0])[2]
      .map(([k]) => [k, FIELD_KIND[k]
        ? validateTemplate(popup.fields[k], FIELD_KIND[k]) : null])
      .filter(([, e]) => e)) : {};
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  // Embed needs at least one usable template; episode-only and
  // movie-only providers are both fine. Its exact host becomes
  // the allowlisted embed host (server-side, Security tab).
  const embedTemplateMissing = popup && popup.type === 'embed'
    && !String(popup.fields.movieTemplate || '').trim()
    && !String(popup.fields.episodeTemplate || '').trim();

  const saveProvider = async () => {
    if (hasFieldErrors || embedTemplateMissing) {
      setError('Fix the highlighted template/link fields first — an invalid template breaks every title from this provider.');
      return;
    }
    setBusy(true); setError('');
    const ok = await saveTo('media-providers',
      { action: popup.editing ? 'update' : 'create', id: popup.editing?.id, type: popup.type, ...popup.fields },
      'Provider saved');
    setBusy(false);
    if (ok) { setPopup(null); reload(); }
    else setError('Save failed — provider not checked. Check the fields and API connection.');
  };

  const statusBadge = p => (p.status === 'ready'
    ? <Badge tone="green">Ready ✓</Badge>
    : p.status === 'failed' ? <Badge tone="red">Failed</Badge>
    : <Badge>Not checked</Badge>);

  const lastCheckOf = p => p.last_checked_at || p.lastCheckedAt
    || p.last_check || null;
  const latencyOf = p => p.latency_ms ?? p.latencyMs ?? p.latency ?? null;
  const providerRow = p => (
    <div className="sxproto-ms-row" key={p.id}>
      <div className="sxproto-ms-name">
        <span className="sxproto-ms-logo" aria-hidden="true">{(p.name || '?')[0]}</span>
        <div style={{ minWidth: 0 }}>
          <b>{p.name}</b>
          {p.playsFirst ? <> <Badge tone="orange">Plays first</Badge></> : null}
          <span>{TYPE_LABEL[p.type] || p.type}</span>
        </div>
      </div>
      <div>{statusBadge(p)}</div>
      <div className="sxproto-ms-num">
        {p.titles != null ? p.titles : '—'}
        <span className="sxproto-ms-sub">titles</span>
      </div>
      <div className="sxproto-ms-cell">
        {lastCheckOf(p) ? dhakaDateTime(lastCheckOf(p)) : 'Not checked'}
        {latencyOf(p) != null
          ? <span className="sxproto-ms-sub">{latencyOf(p)} ms</span> : null}
      </div>
      <div className="sxproto-ms-cell">
        {p.health || (p.status === 'failed' ? 'Check failed' : '—')}
        {p.health_note
          ? <span className="sxproto-ms-sub">{p.health_note}</span>
          : p.broken_sources > 0
            ? <span className="sxproto-ms-sub">{p.broken_sources} broken source{p.broken_sources === 1 ? '' : 's'}</span>
            : null}
      </div>
      <div className="sxproto-ms-actions">
        <button type="button" className="btn sm" onClick={() => openEdit(p)}>Edit</button>
        <button type="button" className="btn ghost sm danger-quiet" onClick={() => setRemove(p)}>Remove</button>
      </div>
    </div>
  );
  const tableHead = (
    <div className="sxproto-ms-head" aria-hidden="true">
      <span>Provider</span><span>Status</span><span>Titles</span>
      <span>Last check</span><span>Health</span><span>Action</span>
    </div>
  );
  const storageStatusText = entry => loading ? '—'
    : entry && entry.status === 'ready' ? 'Connected'
    : entry && entry.status === 'failed' ? 'Check failed'
    : entry && entry.status !== 'not_connected' ? 'Saved — not checked'
    : 'Not connected';
  const failedProviders = providers.filter(p => p.status === 'failed').length;

  return (
    <AdminShell active="media-server" title="Media Server"
      headRight={<button type="button" className="btn primary" onClick={openAdd}>Add provider</button>}>
      <div className="tabs" role="group" aria-label="Media Server"
        style={{ marginBottom: 14, maxWidth: '100%', overflowX: 'auto' }}>
        {TABS.map(([id, label]) => (
          <button type="button" key={id}
            className={tab === id ? 'on' : ''}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {loading && loadError ? (
        <div className="card"><LoadError error={loadError}
          what="media providers" onRetry={reload} /></div>) : null}
      {notConnected ? (
        <div className="pp-note red" role="alert" style={{ marginBottom: 14 }}>
          Database is not connected — server status is unavailable,
          nothing below is sample data.
        </div>) : null}

      {/* Health summary strip: real status only, — while loading */}
      <div className="sxproto-ms-strip" aria-label="Server health">
        {[
          ['Bunny Stream', storageStatusText(storage.bunny),
            storage.bunny?.status === 'failed'],
          ['Cloudflare R2', storageStatusText(storage.r2),
            storage.r2?.status === 'failed'],
          ['Oracle Worker', loading ? '—'
            : workerProviders.some(x => x.status === 'ready') ? 'Connected'
            : workerProviders.length ? 'Saved — not checked'
            : storage.oracle ? storageStatusText(storage.oracle)
            : 'Not connected',
            workerProviders.some(x => x.status === 'failed')],
          ['Embed providers', loading ? '—'
            : `${embedProviders.length}${failedProviders ? ` · ${failedProviders} failed` : ''}`,
            failedProviders > 0],
        ].map(([label, value, bad]) => (
          <div className="sxproto-ms-stat" key={label}>
            <span className={`sxproto-ms-dot${bad ? ' bad' : value === 'Connected' ? ' ok' : ''}`} aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <b>{value}</b>
              <span>{label}</span>
            </div>
          </div>
        ))}
      </div>

      {tab === 'storage' ? (<>
        <div className="sxproto-ms-panel">
          <div className="chead"><h3>Inbuilt Storage</h3></div>
          {tableHead}
          {[
            ['Bunny Stream', 'B', storage.bunny, '/api-keys?provider=bunny'],
            ['Cloudflare R2', 'R2', storage.r2, '/api-keys?provider=r2'],
          ].map(([name, mark, entry, href]) => (
            <div className="sxproto-ms-row" key={name}>
              <div className="sxproto-ms-name">
                <span className="sxproto-ms-logo" aria-hidden="true">{mark}</span>
                <div style={{ minWidth: 0 }}><b>{name}</b>
                  <span>{loading ? 'Checking…' : storageStatusText(entry)}</span></div>
              </div>
              <div>{loading ? <Badge>Checking…</Badge>
                : entry?.status === 'ready' ? <Badge tone="green">Ready ✓</Badge>
                : entry?.status === 'failed' ? <Badge tone="red">Failed</Badge>
                : entry && entry.status !== 'not_connected'
                  ? <Badge tone="amber">Not checked</Badge>
                  : <Badge>Not connected</Badge>}</div>
              <div className="sxproto-ms-num">
                {loading || entry?.titles == null ? '—' : entry.titles}
                <span className="sxproto-ms-sub">titles</span>
              </div>
              <div className="sxproto-ms-cell">
                {entry?.last_checked_at ? dhakaDateTime(entry.last_checked_at) : '—'}
              </div>
              <div className="sxproto-ms-cell">
                {entry?.broken > 0
                  ? <>{entry.broken} broken<span className="sxproto-ms-sub">titles with broken sources</span></>
                  : loading ? '—' : '—'}
              </div>
              <div className="sxproto-ms-actions">
                <Link className="btn sm" href={href}>Details</Link>
              </div>
            </div>
          ))}
        </div>

        {loading ? <div className="mt"><Skeleton variant="list" rows={2} label="Loading saved storage…" /></div>
          : storageProviders.length ? (
            <div className="sxproto-ms-panel mt">
              <div className="chead"><h3>Saved storage</h3></div>
              {tableHead}
              {storageProviders.map(providerRow)}
            </div>) : null}
      </>) : null}

      {tab === 'worker' ? (
        <div className="sxproto-ms-panel">
          <div className="chead"><h3>Oracle Worker · FFmpeg</h3>
            <span className="sp">
              {workerProviders.some(x => x.status === 'ready')
                ? <Badge tone="green">Connected ✓</Badge>
                : workerProviders.length
                  ? <Badge tone="amber">Saved — not checked</Badge>
                  : <Badge>Not connected</Badge>}</span></div>
          <div className="small muted" style={{ lineHeight: 1.55, marginBottom: 10 }}>
            FFmpeg encoding runs here.
            {' '}<Link href="/api-keys?provider=oracle">Oracle in API Keys</Link>
          </div>
          {loading ? <Skeleton variant="list" rows={2} label="Loading worker…" />
            : workerProviders.length ? <>{tableHead}{workerProviders.map(providerRow)}</>
            : <Empty text="No Oracle worker saved yet" />}
        </div>
      ) : null}

      {tab === 'embed' ? (<>
        {loading ? <Skeleton variant="list" rows={3} label="Loading providers…" />
          : embedProviders.length === 0
            ? <div className="sxproto-ms-empty"><Empty text="No embed providers yet"
                action={<button type="button" className="btn primary" onClick={openAdd}>Add provider</button>} /></div>
            : <details className="sxproto-ms-panel sxproto-ms-advanced">
                <summary>
                  <span><b>Embed providers</b>
                    <span className="sxproto-ms-sub">
                      {embedProviders.length} saved · advanced — templates become allowlisted hosts</span></span>
                  <span className="sxproto-ms-chev" aria-hidden="true">▾</span>
                </summary>
                {tableHead}
                {embedProviders.map(providerRow)}
              </details>}
      </>) : null}

      {popup ? (
        <Modal title={popup.editing ? 'Edit provider' : 'Add provider'} wide onClose={() => setPopup(null)} foot={<>
          <button type="button" className="btn ghost" onClick={() => setPopup(null)}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy || !popup.fields.name || hasFieldErrors || embedTemplateMissing} onClick={saveProvider}>
            {busy ? <span className="spin" /> : null}Save</button></>}>
          <div className="sx3-seg" style={{ marginBottom: 16 }}>
            {TYPES.filter(([id]) => popup.editing
              ? id === popup.type : ADD_TYPES.includes(id)).map(([id, label]) => (
              <button type="button" key={id} className={popup.type === id ? 'on' : ''}
                onClick={() => setPopup({ ...popup, type: id })}>{label}</button>
            ))}
          </div>
          {popup.type === 'embed' ? (
            <div className="pp-note" style={{ marginBottom: 14 }}>
              The template&apos;s exact host becomes allowlisted:
              embed sources then save and play only from allowlisted
              hosts (https only). A subdomain does not match.
            </div>) : null}
          {(TYPES.find(([id]) => id === popup.type) || TYPES[0])[2].map(([k, label, kind]) => (
            <div className="field" key={k}><span>{label}{fieldErrors[k] ? <span className="warnmark">Invalid</span> : null}</span>
              <input className={`inp${fieldErrors[k] ? ' flaginput' : ''}`} type={kind || 'text'}
                name={`sx-provider-${popup.type}-${k}`}
                autoComplete={kind === 'password' ? 'new-password' : 'off'}
                autoCorrect="off" autoCapitalize="none" spellCheck={false}
                aria-invalid={!!fieldErrors[k]}
                placeholder={kind === 'password' && popup.editing ? '•••••••• (unchanged)' : ''}
                value={popup.fields[k] || ''}
                onChange={e => setPopup({ ...popup, fields: { ...popup.fields, [k]: e.target.value } })} />
              {fieldErrors[k] ? (
                <span className="small" role="alert" style={{ display: 'block', marginTop: 5, color: 'var(--danger-text)' }}>
                  {fieldErrors[k]}
                </span>) : null}</div>
          ))}
          {embedTemplateMissing ? (
            <div className="pp-note red" role="alert">
              Add a movie template and/or an episode template — an embed provider without one cannot build any link.
            </div>) : null}
          {error ? <div className="pp-note red">{error}</div> : null}
        </Modal>
      ) : null}

      {remove ? (
        <Confirm title="Remove provider" confirmLabel="Remove provider"
          body={remove.titles > 0
            ? `“${remove.name}” is used by ${remove.titles} title(s). Removing clears the provider link — their source links stay.`
            : `“${remove.name}” will be removed.`}
          onCancel={() => setRemove(null)}
          onConfirm={async () => {
            const p = remove; setRemove(null);
            // Instant: card leaves the list on confirm; rollback on failure.
            const prev = data;
            setData(d => (d && Array.isArray(d.items)
              ? { ...d, items: d.items.filter(x => x.id !== p.id) } : d));
            const r = await apiSend('/admin/media-providers', 'POST',
              { action: 'delete', id: p.id, force: true });
            if (r.ok) { toast('Provider removed'); reload(); }
            else { setData(prev); toast(r.error || 'Remove failed', true); }
          }} />
      ) : null}
    </AdminShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton variant="cards" rows={4}
      label="Loading media server…" />}>
      <MediaServer />
    </Suspense>
  );
}
