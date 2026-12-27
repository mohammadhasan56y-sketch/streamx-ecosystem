'use client';
import Link from 'next/link';
import { Badge } from '@/components/ui';
import { StagesInline, STAGE_LABELS } from './ProcessingPhase';

// Phase 2 middle column: Watch Source (fixed beside the episode
// list). Embed / Direct Upload / Remote Link.
// - Direct: picking a file starts the upload — no licence tick, no
//   Submit wait; it goes straight to Processing.
// - Remote: Start Upload -> Pending -> Fetching (amber) ->
//   Downloading % → Processing → Ready, live in place.
// - Series embed: provider link builds itself for the selected
//   episode; whole-season tick applies it to the full season.
export function WatchSourceCard({ flag, f, isSeries, season, episode,
  sourceType, setSourceType, providers, provider, pickProvider,
  embedPreview, source, setSource, sourceReady, episodeLink,
  onEpisodeLink, wholeSeason, setWholeSeason, onAddEmbed, epAuto,
  addedSources, onRemoveSource, onRetryRemote, bunnyBusy,
  sendRemote, directFile, onDirectFile, checkResult,
  setCheckResult, sourceCheck, probe }) {
  const target = isSeries ? `S${season} · E${episode}` : 'Movie';
  const linkValue = isSeries ? episodeLink : source.link;
  const setLink = v => (isSeries
    ? onEpisodeLink(v)
    : setSource({ ...source, link: v, saved: true, error: '' }));
  return (
    <div className="card" id="watch-source">
      <div className="chead">
        <div><h3>Watch Source</h3>
          <p className="bn" style={{ color: 'var(--faint)', fontSize: 12, marginTop: 2 }}>
            You can add more than one source</p></div>
        <span className="sp">
          <Badge tone="grey">For: {target}</Badge>
          {flag('source') ? <span className="warnmark">Required</span> : null}
        </span>
      </div>
      {sourceCheck?.status === 'broken' ? (
        <div className="pp-note red" role="alert" style={{ marginBottom: 12 }}>
          <span><b>Broken link.</b> This embed does not work —
            the title is in Library → Broken, not live.
            Fix the link or provider, then add/publish again.</span>
        </div>
      ) : null}
      {!sourceReady && sourceType !== 'none' ? (
        <div className="sxac-warn bn" role="alert" style={{ marginBottom: 12 }}>
          <span><b>No watch source.</b> Without a source it stays
            in Draft.</span>
        </div>
      ) : null}
      <div className="sxac-seg full" role="tablist" aria-label="Source type">
        {[['embed', 'Embed'], ['direct', 'Direct Upload'],
          ['remote', 'Remote Link']].map(([id, label]) => (
          <button key={id} type="button" role="tab"
            aria-selected={sourceType === id}
            className={sourceType === id ? 'on' : ''}
            onClick={() => setSourceType(id)}>{label}</button>
        ))}
      </div>
      <button type="button" className="small muted bn"
        style={{ marginTop: 6, padding: '2px 0' }}
        onClick={() => setSourceType('none')}>
        {sourceType === 'none'
          ? '✓ No source yet — future date = Upcoming, otherwise Draft'
          : 'No source yet'}
      </button>

      {sourceType === 'embed' ? (
        <div style={{ marginTop: 12 }}>
          <span className="bn" style={{ fontSize: 12, fontWeight: 700,
            color: 'var(--muted)', display: 'block', marginBottom: 9 }}>
            Select a provider — the link fills in</span>
          <div className="provbtns">
            {providers.items === undefined && !providers.error
              ? <span className="small muted">Loading providers…</span>
              : providers.error
                ? <span className="small muted">
                    Providers could not be loaded — {providers.error}</span>
                : null}
            {(providers.items || [])
              .filter(p => !p.type || p.type === 'embed').map(p => (
                <button key={p.id ?? p.name} type="button"
                  className={`provbtn${provider === p.name ? ' on' : ''}`}
                  onClick={() => pickProvider(p.name)}>{p.name}</button>
              ))}
            <Link className="provbtn" href="/media-server"
              style={{ textDecoration: 'none', display: 'inline-flex',
                alignItems: 'center' }}>+ New provider</Link>
          </div>
          {isSeries && epAuto ? (
            <div className="small muted" style={{ marginTop: 10 }}>
              {epAuto.msg}</div>
          ) : null}
          <div className="field" style={{ marginTop: 12 }}>
            <span>Embed link{provider ? ` — ${provider}` : ''}
              {f.tmdbId ? ` · TMDB ${f.tmdbId}` : ''}
              {isSeries ? ` · ${target}` : ''}</span>
            <input className="inp mono"
              placeholder="Click a provider above — link builds itself from its template, or paste here"
              value={linkValue || ''}
              onChange={e => setLink(e.target.value)} />
          </div>
          {provider && !embedPreview ? (
            <div className="small muted" style={{ marginTop: 8 }}>
              This provider has no template yet — add one in Media
              Server, or paste the link.</div>
          ) : null}
          {linkValue && /\{[a-z_]+\}/i.test(linkValue) ? (
            <div className="pp-note red" style={{ marginTop: 8 }}>
              The link still has an unfilled placeholder — add the
              TMDB/IMDb ID in Content Details, or paste the full
              link. It is not a ready source yet.</div>
          ) : linkValue ? (
            <div className="rowline" style={{ marginTop: 6 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <b>{sourceCheck?.status === 'broken'
                  ? 'Link broken'
                  : sourceCheck?.status === 'ready'
                    && sourceCheck.link === linkValue
                    ? 'Link checked — working'
                    : 'Link added — not checked yet'}</b>
                <small className="mono" style={{ overflowWrap: 'anywhere' }}>
                  {linkValue}</small></div>
              {sourceCheck?.status === 'broken'
                ? <Badge tone="red">Broken</Badge>
                : sourceCheck?.status === 'ready'
                  && sourceCheck.link === linkValue
                  ? <Badge tone="green">Checked ✓</Badge>
                  : <Badge tone="grey">Not checked</Badge>}
            </div>
          ) : null}
          {isSeries ? (
            <label className="sxac-tickline bn">
              <input type="checkbox" checked={wholeSeason}
                onChange={e => setWholeSeason(e.target.checked)} />
              <span><b>Apply this provider to all of Season {season}</b>
                <small>Ticked: every episode. Unticked: only the
                  selected episode.</small></span>
            </label>
          ) : null}
          <button type="button" className="btn primary bn"
            style={{ marginTop: 12 }} disabled={!provider && !linkValue}
            onClick={onAddEmbed}>+ Add embed source</button>
        </div>
      ) : null}

      {sourceType === 'direct' ? (
        <div style={{ marginTop: 12 }}>
          <span className="bn" style={{ fontSize: 12, fontWeight: 700,
            color: 'var(--muted)', display: 'block', marginBottom: 9 }}>
            Upload to</span>
          <div className="provbtns">
            {[['bunny', 'Bunny Stream'], ['r2', 'Cloudflare R2 + Oracle']]
              .map(([id, label]) => (
                <button key={id} type="button"
                  className={`provbtn${source.dest === id ? ' on' : ''}`}
                  onClick={() => setSource({ ...source, dest: id })}>
                  {label}</button>
              ))}
          </div>
          <label className="sxac-drop bn" style={{ marginTop: 13 }}
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault();
              const file = e.dataTransfer?.files?.[0];
              if (file) onDirectFile(file);
            }}>
            <span style={{ display: 'block' }}>
              <b>{directFile
                ? `${directFile.name} · ${(directFile.size / 1048576).toFixed(1)} MB`
                : 'Choose a video file / drop it here'}</b><br />
              MP4 / MKV · upload starts automatically and goes to
              <b> Processing</b></span>
            <input type="file" hidden
              accept="video/*,.mkv,.avi,.mov,.webm,.ts,.m4v"
              onChange={e => {
                const file = e.target.files[0];
                e.target.value = '';
                if (file) onDirectFile(file);
              }} />
          </label>
        </div>
      ) : null}

      {sourceType === 'remote' ? (
        <div style={{ marginTop: 12 }}>
          <div className="sxac-fgrid">
            <div className="field">
              <span>File link
                <span className="hint"> (Drive, cloud server, any MKV/MP4)</span></span>
              <input className="inp mono" placeholder="https://…/movie.mkv"
                value={source.link}
                onChange={e => setSource({ ...source,
                  link: e.target.value, saved: false, error: '' })}
                onBlur={async e => {
                  if (e.target.value.trim())
                    setCheckResult(await probe(e.target.value.trim()));
                }} />
            </div>
            <div className="field"><span>Upload to</span>
              <select className="inp" value={source.dest}
                onChange={e => setSource({ ...source, dest: e.target.value })}>
                <option value="bunny">Bunny Stream</option>
                <option value="r2">Cloudflare R2 + Oracle</option>
              </select>
            </div>
          </div>
          <div style={{ marginTop: 13, display: 'flex', alignItems: 'center',
            gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn primary bn"
              disabled={bunnyBusy || !source.link.trim()}
              onClick={sendRemote}>
              {bunnyBusy ? <span className="spin" /> : null}Start Upload</button>
            <span className="bn" style={{ color: 'var(--faint)', fontSize: 12.5 }}>
              Then Pending → Fetching → Downloading % → Processing</span>
          </div>
          {checkResult ? (
            <div className="small muted" style={{ marginTop: 8 }}>{checkResult}</div>
          ) : null}
        </div>
      ) : null}

      {sourceType === 'none' ? (
        <div className="small muted bn" style={{ marginTop: 12 }}>
          No source: a future release date saves as Upcoming
          (Coming Soon); a past date saves as Draft. It never
          publishes without a source.
        </div>
      ) : null}
      {source.error ? (
        <div className="pp-note red" style={{ marginTop: 14 }}>{source.error}</div>
      ) : null}

      <div className="chead" style={{ margin: '17px 0 10px' }}>
        <h3 style={{ fontSize: 14 }}>Added sources</h3>
        <span className="sp"><Badge tone="grey">{addedSources.length}</Badge></span>
      </div>
      <div className="sxac-addedlist">
        {addedSources.length === 0 ? (
          <div className="empty">No sources yet. Add an embed
            link, or an upload — uploads go to Processing.</div>
        ) : addedSources.map(s => (
          <div className="sxac-added" key={s.key}>
            <div className="grow">
              <b>{s.label}</b>
              <small>{s.sub}</small>
              {s.kind !== 'embed' ? (
                <>
                  <div className="sxac-bar">
                    <i className={`${s.stage === 'ready' ? 'done'
                      : s.stage === 'failed' ? 'fail'
                      : s.stage === 'fetching' || s.stage === 'pending'
                        ? 'fetch' : s.stage === 'encoding' ? 'proc' : ''}${
                      s.progress == null && s.stage !== 'ready'
                        && s.stage !== 'failed' ? ' indet' : ''}`}
                      style={s.progress != null
                        ? { width: `${s.progress}%` } : undefined} />
                  </div>
                  <StagesInline kind={s.kind} stage={s.stage}
                    progress={s.progress} />
                </>
              ) : null}
              {s.note ? <small style={{ marginTop: 6 }}>{s.note}</small> : null}
            </div>
            <span style={{ display: 'flex', flexDirection: 'column',
              gap: 6, alignItems: 'flex-end', flex: 'none' }}>
              {s.stage === 'ready' ? <Badge tone="green">Ready ✓</Badge>
                : s.stage === 'broken' ? <Badge tone="red">Broken</Badge>
                : s.stage === 'failed' ? <Badge tone="red">Failed</Badge>
                : <Badge tone={s.stage === 'fetching' ? 'amber' : 'blue'}>
                    {STAGE_LABELS[s.stage] || 'Processing'}
                    {s.progress != null ? ` ${s.progress}%` : ''}</Badge>}
              {s.stage === 'failed' && s.kind === 'remote' ? (
                <button type="button" className="btn sm bn"
                  disabled={bunnyBusy} onClick={onRetryRemote}>Retry</button>
              ) : null}
              {s.removable ? (
                <button type="button" className="dots"
                  aria-label={`Remove ${s.label}`}
                  onClick={() => onRemoveSource(s.key)}>✕</button>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
