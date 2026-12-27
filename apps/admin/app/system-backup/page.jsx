'use client';
import './system-backup.css';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Modal, Confirm, Empty, Skeleton, LoadError, useResource, saveTo, SaveBtn, toast } from '@/components/ui';
import { apiSend, apiDownload } from '@/lib/api';
import { dhakaDate, dhakaDateTime, relTimeAgo } from '@/lib/utils/format';

// Backup only (preview-2 clean) — honest states:
// - "Back up now" creates the copy synchronously and reports where
//   it actually landed (private R2, or downloadable JSON when R2 is
//   not connected / the upload failed). No fake "started".
// - Download fetches the real JSON file
//   (GET /v1/admin/system/backup/:id/download) and saves it; a
//   failure is shown as a failure.
// - Restore calls the real API (POST .../backup/:id/restore with
//   confirm): pre-restore snapshot first, one transaction. A copy
//   that only exists as downloadable JSON cannot be restored from
//   here — the modal says so and offers the download instead.
// - Restore test validates export readability; the API note is
//   shown verbatim.
export default function Page() {
  const { data, items, error, reload } = useResource('system');
  const [interval, setIntervalDays] = useState('7');
  const [custom, setCustom] = useState('');
  const [dirty, setDirty] = useState(false);
  const [restore, setRestore] = useState(null);
  const [backing, setBacking] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [testing, setTesting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    // Hydrate once from the saved schedule; a background
    // revalidate must never overwrite an unsaved interval pick.
    if (data && data.backupInterval && !dirty) {
      setIntervalDays(String(data.backupInterval));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const loading = data === undefined && !error;
  // One truth only, from the API's r2Truth: r2_connected (verified
  // Ready + usable bucket) decides where NEW copies go;
  // r2_status says why not (not_connected / unchecked / failed).
  // A copy's own storage label is separate history — an old JSON
  // copy must not claim "R2 not connected" after R2 connects.
  const r2Connected = typeof data?.r2_connected === 'boolean'
    ? data.r2_connected
    : typeof data?.r2Connected === 'boolean' ? data.r2Connected
    : String(data?.backupDestination
        || data?.backup_destination || '').toLowerCase() === 'r2';
  const r2Status = String(data?.r2_status || '').toLowerCase();
  const r2SavedNotReady = !r2Connected
    && ['unchecked', 'failed', 'saved'].includes(r2Status);
  const backupNote = data?.backupNote
    && !(!r2Connected && /private r2|to r2|uploaded to r2/i.test(data.backupNote))
    ? data.backupNote : '';
  const copyStorageLabel = c => (
    c.storage === 'uploaded_r2' || c.storage === 'private_r2'
      ? 'private R2 ✓'
      : c.storage === 'r2_upload_failed'
        ? 'R2 upload failed — downloadable JSON'
        : 'downloadable JSON — not stored in R2');
  const copies = (data && Array.isArray(data.copies)) ? data.copies : (items || []);
  // One count truth: total from the API, listed = rows on screen
  // (API lists the latest 10), keep = the saved keep_copies.
  const copiesTotal = data?.copies_count ?? data?.copiesCount ?? copies.length;
  // Checksum/verified only when the API sends them (today it
  // sends neither, so the table shows —, never a made-up hash).
  const checksumOf = c => c.checksum || c.sha256
    || c.checksum_sha256 || null;
  const verifiedOf = c => c.verified === true
    || c.checksum_verified === true;
  const keepCopies = data?.keep_copies ?? data?.keepCopies ?? null;

  const downloadCopy = async c => {
    setDownloading(c.id);
    const r = await apiDownload(`/admin/system/backup/${encodeURIComponent(c.id)}/download`,
      `streamx-backup-${c.id}.json`);
    setDownloading(null);
    if (r.ok) toast(`Backup JSON downloaded (${r.name})`);
    else toast(r.error || 'Download failed — no file was saved', true);
  };

  const backupNow = async () => {
    setBacking(true); setNote('');
    const r = await apiSend('/admin/system', 'POST', { action: 'backup-now' });
    setBacking(false);
    if (!r.ok) { toast(`Backup not created — ${r.error}`, true); return; }
    const item = r.data?.item || {};
    const r2 = r.data?.r2 || {};
    const retention = r.data?.retention || {};
    const retentionNote = retention.pruned
      ? ` Retention removed ${retention.pruned} older ${retention.pruned === 1 ? 'copy' : 'copies'} — latest ${retention.keep_copies ?? '—'} kept, ${retention.copies_count ?? ''} total now.`
      : '';
    if (retentionNote) setNote(retentionNote.trim());
    const inR2 = item.storage === 'uploaded_r2' || item.storage === 'private_r2'
      || r2.status === 'uploaded_r2';
    if (inR2) {
      toast('Backup created — uploaded to private R2 ✓');
    } else {
      // Honest: the copy exists as downloadable JSON only.
      setNote((r2Connected
        ? 'Backup copy created, but the R2 upload did not complete — download the JSON below to keep it safe.'
        : 'Backup copy created as downloadable JSON only — R2 is not connected, so nothing was uploaded. Download the JSON below to keep it safe.') + retentionNote);
      toast('Backup copy created — downloadable JSON (not in R2)');
    }
    reload();
  };

  const restoreTest = async () => {
    setTesting(true); setNote('');
    const r = await apiSend('/admin/system', 'POST', { action: 'restore-test' });
    setTesting(false);
    if (!r.ok) { toast(`Restore test not run — ${r.error}`, true); return; }
    setNote(r.data?.note
      || 'Restore test recorded. Full restore drill is pending restore wiring.');
    toast('Restore test recorded');
    reload();
  };

  const restoreCopy = async c => {
    setRestoring(true);
    const r = await apiSend(
      `/admin/system/backup/${encodeURIComponent(c.id)}/restore`,
      'POST', { confirm: true });
    setRestoring(false);
    if (!r.ok) {
      toast(`Restore not done — ${r.error}`, true);
      return;
    }
    toast(`Restored ${r.data?.total_restored ?? ''} rows — pre-restore snapshot kept`);
    setRestore(null);
    reload();
  };

  // Storage cleanup: scan first (read-only), tick categories,
  // confirm, then the API re-scans and deletes only eligible
  // cache/orphan files + orphan data + old logs. Referenced
  // files and backup copies are never deleted; missing files
  // are reported only (Library > Broken fixes those).
  const [scan, setScan] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanPick, setCleanPick] = useState({});
  const [cleanConfirm, setCleanConfirm] = useState(false);
  const [historyConfirm, setHistoryConfirm] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const CLEAN_ROWS = [
    ['cache_files', 'Cache / temp files',
      'Unreferenced files under cache/, tmp/, temp/ in R2'],
    ['orphan_files', 'Orphan R2 files',
      'In R2 but no title/source/backup uses them (older than 24h)'],
    ['orphan_upload_data', 'Orphan upload data',
      'Upload records with no title (old failed/stale rows)'],
    ['old_logs', 'Old logs (30+ days)',
      'Audit, login, auto-post and presence logs'],
  ];
  const fmtBytes = (n) => {
    const v = Number(n) || 0;
    if (v >= 1073741824) return `${(v / 1073741824).toFixed(2)} GB`;
    if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
    if (v >= 1024) return `${Math.round(v / 1024)} KB`;
    return v ? `${v} B` : '';
  };
  const runScan = async () => {
    setScanning(true);
    const r = await apiSend('/admin/system', 'POST',
      { action: 'cleanup-scan' });
    setScanning(false);
    if (!r.ok) { toast(`Cleanup scan failed — ${r.error}`, true); return; }
    const c = r.data?.cleanup || {};
    setScan({ ...c, r2_connected: r.data?.r2_connected,
      r2_reason: r.data?.r2_reason });
    const pick = {};
    for (const [id] of CLEAN_ROWS)
      pick[id] = (c.categories?.[id]?.count || 0) > 0;
    setCleanPick(pick);
  };
  const pickedCats = CLEAN_ROWS.map(([id]) => id)
    .filter(id => cleanPick[id]
      && (scan?.categories?.[id]?.count || 0) > 0);
  const runCleanup = async () => {
    setCleanConfirm(false); setCleaning(true);
    const r = await apiSend('/admin/system', 'POST',
      { action: 'cleanup-run', confirm: true,
        categories: pickedCats });
    setCleaning(false);
    if (!r.ok) { toast(`Cleanup not done — ${r.error}`, true); return; }
    const d = r.data?.cleanup?.deleted || {};
    const total = Object.values(d).reduce((a, n) => a + n, 0);
    const freed = fmtBytes(r.data?.cleanup?.bytes_freed);
    toast(`Cleanup done — ${total} item(s) removed${freed ? `, ${freed} freed` : ''}`);
    if (r.data?.cleanup?.errors?.length)
      setNote(`Cleanup finished with notes: ${r.data.cleanup.errors.join('; ')}`);
    runScan();
  };

  return (
    <AdminShell active="system-backup" title="Backup" headRight={<>
      <button type="button" className="btn primary" disabled={backing || loading} onClick={backupNow}>
        {backing ? <span className="spin" /> : null}Back up now</button>
    </>}>
      <div className="sxproto-bk">
      {error && data === undefined ? (
        <div className="card"><LoadError error={error} what="backup" onRetry={reload} /></div>
      ) : (
      <div className="card">
          <div className="chead"><h3>Database backup</h3>
            <span className="sp">{loading
              ? <Badge>Checking…</Badge>
              : r2Connected
                ? <Badge tone="green">To private R2 ✓</Badge>
                : r2SavedNotReady
                  ? <Badge tone="amber">{`R2 saved — not verified (${r2Status})`}</Badge>
                  : <Badge tone="amber">R2 not connected — downloadable JSON only</Badge>}</span></div>
          {loading ? <Skeleton variant="list" rows={3} label="Loading backup status…" /> : <>
          {backupNote ? <div className="small muted" style={{ marginBottom: 12, lineHeight: 1.55 }}>{backupNote}</div> : null}
          {!r2Connected ? (
            <div className="small muted" style={{ marginBottom: 12 }}>
              {r2SavedNotReady
                ? <>R2 saved — not verified. Check <Link href="/api-keys?provider=r2">API Keys → Cloudflare R2</Link>.</>
                : <>Add <Link href="/api-keys?provider=r2">Cloudflare R2</Link> for automatic copies. Until then, download the JSON.</>}
            </div>
          ) : null}
          {note ? <div className="pp-note" style={{ marginBottom: 12 }}>{note}</div> : null}
          <div className="small muted" style={{ marginBottom: 12 }}>
            {copies.length
              ? `Last backup ${relTimeAgo(copies[0].at || copies[0].created_at)} · keeps latest ${keepCopies ?? 4}`
              : 'No backup yet.'}
          </div>
          <div className="field" style={{ marginBottom: 14 }}><span>Backup interval</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {['1', '5', '7', '30'].map(d => (
                <button type="button" key={d} className={`chip${interval === d && !custom ? ' on' : ''}`}
                  onClick={() => { setIntervalDays(d); setCustom(''); setDirty(true); }}>{d}-day</button>
              ))}
              <input className="inp" style={{ width: 88 }} inputMode="numeric" placeholder="Custom"
                aria-label="Custom days" value={custom}
                onChange={e => { setCustom(e.target.value.replace(/\D/g, '')); setDirty(true); }} />
              <span className="small muted">days</span>
            </div></div>
          <SaveBtn dirty={dirty} label="Save" onSave={async () => {
            const days = Number(custom || interval);
            if (await saveTo('system', { action: 'backup-interval', days }, 'Schedule saved')) setDirty(false);
          }} />
          <div className="rowline" style={{ marginTop: 16 }}>
            <div className="grow"><b>Current schedule</b>
              <div className="small muted" style={{ marginTop: 3, lineHeight: 1.55 }}>
                {`Every ${data?.backupInterval ?? interval} days`
                  + (data?.nextBackup ? ` · next ${dhakaDate(data.nextBackup)}` : '')
                  + (dirty ? ' · unsaved change above' : '')}</div></div>
          </div>
          <div className="rowline">
            <div className="grow"><b>Monthly restore test</b>
              <div className="small muted">
                {data?.lastRestoreTest ? `Last test: ${dhakaDate(data.lastRestoreTest)} ✓` : 'Not tested yet'}</div></div>
            <button type="button" className="btn sm" disabled={testing || copies.length === 0}
              title={copies.length === 0 ? 'Create a backup copy first' : undefined}
              onClick={restoreTest}>
              {testing ? <span className="spin" /> : null}Test now</button>
          </div>
          <div className="chead" style={{ marginTop: 18 }}><h3 style={{ fontSize: 14 }}>Copies</h3>
            <span className="sp small muted">
              {copies.length
                ? `Showing latest ${copies.length} of ${copiesTotal} cop${copiesTotal === 1 ? 'y' : 'ies'} · keeps latest ${keepCopies ?? 4}${copiesTotal > (keepCopies ?? 4) ? ' · older copies removed on the next backup' : ''}`
                : `Keeps latest ${keepCopies ?? 4}`}</span></div>
          {copies.length === 0 ? (
            <Empty text="No backups yet" action={<button type="button" className="btn primary" disabled={backing} onClick={backupNow}>Back up now</button>} />
          ) : (
            <div className="sxproto-bk-scroll">
              <table className="sxproto-bk-table">
                <thead><tr>
                  <th scope="col">Created</th>
                  <th scope="col">Size</th>
                  <th scope="col">Contents</th>
                  <th scope="col">Storage</th>
                  <th scope="col">Checksum</th>
                  <th scope="col" aria-label="Actions" />
                </tr></thead>
                <tbody>
                  {copies.map((c, i) => {
                    const sum = checksumOf(c);
                    return (
                    <tr key={c.id ?? i}>
                      <td><b>{dhakaDateTime(c.at || c.created_at)}</b>
                        {i === 0 ? <> <Badge tone="green">Latest</Badge></> : null}
                        <span className="sxproto-bk-sub">{relTimeAgo(c.at || c.created_at)}</span></td>
                      <td>{c.size || fmtBytes(c.size_bytes) || '—'}</td>
                      <td>{c.titles != null
                        ? `${c.titles} title${c.titles === 1 ? '' : 's'}` : '—'}</td>
                      <td>{copyStorageLabel(c)}</td>
                      <td>{sum ? (<>
                          <span className="sxproto-bk-checksum mono" title={sum}>
                            {String(sum).slice(0, 12)}…</span>
                          {verifiedOf(c)
                            ? <span className="sxproto-bk-sub">
                                <Badge tone="green">Verified ✓</Badge></span>
                            : null}
                        </>) : '—'}</td>
                      <td className="sxproto-bk-actions">
                        <button type="button" className="btn sm" disabled={downloading === c.id}
                          onClick={() => downloadCopy(c)}>
                          {downloading === c.id ? <span className="spin" /> : null}Download JSON</button>
                        <button type="button" className="btn danger-quiet sm"
                          title="Danger zone — restore this copy"
                          onClick={() => setRestore(c)}>Restore</button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </>}
        </div>

      )}

      <div className="card mt">
        <div className="chead"><h3>Storage cleanup</h3>
          <span className="sp">
            <button type="button" className="btn danger sm"
              disabled={historyBusy || loading}
              onClick={() => setHistoryConfirm(true)}>
              {historyBusy ? <span className="spin" /> : null}
              Clear history logs</button>{' '}
            <button type="button" className="btn sm"
              disabled={scanning || cleaning || loading}
              onClick={runScan}>
              {scanning ? <span className="spin" /> : null}
              {scan ? 'Scan again' : 'Scan'}</button></span></div>
        {!scan ? (
          <div className="small muted" style={{ lineHeight: 1.55 }}>
            Scan first — nothing is deleted by scanning. Only
            cache/temp and orphan files, orphan upload data and
            30+ day logs can be cleaned. Files a title, source
            or backup still uses are never touched.
          </div>
        ) : (<>
          {scan.r2_scanned ? (
            <div className="small muted" style={{ marginBottom: 10 }}>
              R2 scanned: {scan.objects_total} file(s)
              {fmtBytes(scan.objects_bytes) ? ` · ${fmtBytes(scan.objects_bytes)}` : ''}
              {' · '}{scan.referenced_kept} in use, kept
              {scan.recent_kept ? ` · ${scan.recent_kept} recent, kept` : ''}
              {scan.r2_truncated ? ' · list truncated — clean, then scan again' : ''}
            </div>
          ) : (
            <div className="pp-note" style={{ marginBottom: 10 }}>
              {scan.r2_error || scan.r2_reason
                || 'R2 not connected — file cleanup unavailable; data/log cleanup below still works.'}
            </div>
          )}
          {CLEAN_ROWS.map(([id, label, hint]) => {
            const c = scan.categories?.[id] || { count: 0 };
            return (
              <div className="rowline" key={id}
                style={{ flexWrap: 'wrap', rowGap: 6 }}>
                <label style={{ display: 'flex', gap: 10,
                  alignItems: 'flex-start', flex: '1 1 220px',
                  minWidth: 0, cursor: c.count ? 'pointer' : 'default' }}>
                  <input type="checkbox"
                    style={{ width: 18, height: 18, marginTop: 2,
                      accentColor: 'var(--red)', flex: 'none' }}
                    checked={!!cleanPick[id] && c.count > 0}
                    disabled={!c.count || cleaning}
                    aria-label={label}
                    onChange={e => setCleanPick(
                      { ...cleanPick, [id]: e.target.checked })} />
                  <span style={{ minWidth: 0 }}><b>{label}</b>
                    <span className="small muted"
                      style={{ display: 'block', marginTop: 2 }}>{hint}</span>
                    {(c.sample || []).slice(0, 3).map((f, i) => (
                      <span key={i} className="small muted mono"
                        style={{ display: 'block', wordBreak: 'break-all' }}>
                        {f.key}</span>
                    ))}
                  </span>
                </label>
                <span style={{ textAlign: 'right' }}>
                  <b>{c.count}</b>
                  {c.bytes ? <span className="small muted"
                    style={{ display: 'block' }}>{fmtBytes(c.bytes)}</span> : null}
                </span>
              </div>
            );
          })}
          {(scan.categories?.missing_files?.count || 0) > 0 ? (
            <div className="pp-note" style={{ marginTop: 12 }}>
              {scan.categories.missing_files.count} referenced
              file(s) are missing from R2 — reported only, nothing
              deleted. Fix them in{' '}
              <Link href="/library/broken">Library &gt; Broken</Link>.
              {(scan.categories.missing_files.sample || [])
                .slice(0, 3).map((f, i) => (
                  <span key={i} className="small mono"
                    style={{ display: 'block', wordBreak: 'break-all' }}>
                    {f.key}</span>
                ))}
            </div>
          ) : null}
          <div style={{ marginTop: 14 }}>
            <button type="button" className="btn danger"
              disabled={!pickedCats.length || cleaning}
              onClick={() => setCleanConfirm(true)}>
              {cleaning ? <span className="spin" /> : null}
              Clean selected</button>
          </div>
        </>)}
      </div>

      </div>

      {historyConfirm ? (
        <Confirm title="Clear history logs" confirmLabel="Clear history"
          body="All audit, login, auto-post and presence history will be removed. Backup copies and movie/content data are never touched. This cannot be undone."
          onCancel={() => setHistoryConfirm(false)}
          onConfirm={async () => {
            setHistoryConfirm(false); setHistoryBusy(true);
            const r = await apiSend('/admin/system', 'POST',
              { action: 'clear-history-logs', confirm: true });
            setHistoryBusy(false);
            if (!r.ok) { toast(`History not cleared — ${r.error}`, true); return; }
            toast(`History cleared — ${r.data?.cleared ?? 0} entries removed`);
          }} />
      ) : null}

      {cleanConfirm ? (
        <Confirm title="Clean storage" confirmLabel="Clean now"
          body={`Remove ${pickedCats.map(id => {
            const row = CLEAN_ROWS.find(([k]) => k === id);
            return `${scan?.categories?.[id]?.count || 0} ${row ? row[1].toLowerCase() : id}`;
          }).join(', ')}? Files still used by a title, source or backup are never deleted. This cannot be undone.`}
          onCancel={() => setCleanConfirm(false)}
          onConfirm={runCleanup} />
      ) : null}

      {restore ? (() => {
        const inR2 = restore.storage === 'uploaded_r2'
          || restore.storage === 'private_r2';
        return (
        <Modal title="Restore backup" onClose={() => setRestore(null)} foot={<>
          <button type="button" className="btn ghost" onClick={() => setRestore(null)}>Cancel</button>
          <button type="button" className="btn" disabled={downloading === restore.id}
            onClick={() => downloadCopy(restore)}>Download this JSON</button>
          {inR2 ? (
            <button type="button" className="btn danger" disabled={restoring}
              onClick={() => restoreCopy(restore)}>
              {restoring ? <span className="spin" /> : null}Restore this copy</button>
          ) : null}</>}>
          <p className="muted" style={{ marginTop: 0, lineHeight: 1.6 }}>
            Restore the backup from <b>{dhakaDate(restore.at || restore.created_at)}</b>
            {' '}({copyStorageLabel(restore)})?
          </p>
          {inR2 ? (
            <p className="muted" style={{ marginBottom: 0, lineHeight: 1.6 }}>
              A snapshot of the current database is taken first, then the
              copy is merged back by ID in one transaction — newer rows
              not in the file are kept, and API keys/secrets are never
              touched. If anything fails, nothing is changed.
            </p>
          ) : (
            <p className="muted" style={{ marginBottom: 0, lineHeight: 1.6 }}>
              This copy is not stored in R2, so it cannot be restored
              from here. Download its JSON and keep it safe; one-click
              restore works for copies stored in private R2.
            </p>
          )}
        </Modal>
        );
      })() : null}
    </AdminShell>
  );
}
