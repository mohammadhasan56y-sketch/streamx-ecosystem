'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Badge, Confirm } from '@/components/ui';

// Phase 2 left column (Series / Animation Series only): season
// tick → provider auto-fills every episode of the ticked
// seasons; or episode-by-episode manual. ONLY this episode list
// scrolls in its own box — watch source + media stay fixed
// beside it. Partial publish: ready now, rest Coming Soon.
export function EpisodesCard({ episodes, addSeason, removeSeason,
  epAuto, provider, providers, season, setSeason, episode,
  setEpisode, onApplySeasons }) {
  const [mode, setMode] = useState('season'); // season|episode
  const [ticked, setTicked] = useState(null); // null = all seasons
  const [bulkProvider, setBulkProvider] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);
  const seasons = [...new Set(episodes.map(e => e.season))]
    .sort((a, b) => a - b);
  const tickedSeasons = ticked === null ? seasons
    : ticked.filter(s => seasons.includes(s));
  const ready = episodes.filter(e => e.status === 'ready').length;
  const seasonEps = episodes.filter(e => e.season === season);
  const embedProviders = (providers.items || [])
    .filter(p => !p.type || p.type === 'embed');
  const toggleSeason = s => {
    const cur = tickedSeasons;
    setTicked(cur.includes(s) ? cur.filter(x => x !== s) : [...cur, s]);
  };
  return (
    <div className="card sxac-epcard">
      <div className="chead">
        <div><h3>Episodes</h3>
          <p className="bn" style={{ color: 'var(--faint)', fontSize: 12, marginTop: 2 }}>
            Auto by season, or manual by episode</p></div>
        <span className="sp">
          <Badge tone="blue">{ready} / {episodes.length} ready</Badge></span>
      </div>
      <div className="sxac-seg sm full" role="tablist"
        aria-label="Source mode">
        <button type="button" role="tab" aria-selected={mode === 'season'}
          className={mode === 'season' ? 'on' : ''}
          onClick={() => setMode('season')}>Auto by season</button>
        <button type="button" role="tab" aria-selected={mode === 'episode'}
          className={mode === 'episode' ? 'on' : ''}
          onClick={() => setMode('episode')}>Manual by episode</button>
      </div>
      {epAuto ? (
        <div className={`pp-note${epAuto.state === 'saved' ? ' green'
          : epAuto.state === 'error' ? ' red' : ' blue'}`}
          style={{ marginTop: 12 }}>
          {epAuto.state === 'saving' ? <span className="spin" /> : null}
          <span>{epAuto.msg}</span>
        </div>
      ) : null}
      {mode === 'season' ? (
        <div>
          <div className="sxac-seasonchecks">
            {seasons.map(s => {
              const eps = episodes.filter(e => e.season === s);
              const r = eps.filter(e => e.status === 'ready').length;
              return (
                <label key={s} className="sxac-seasoncheck">
                  <input type="checkbox"
                    checked={tickedSeasons.includes(s)}
                    onChange={() => toggleSeason(s)} />
                  <span>Season {s}
                    <small>{eps.length} episodes</small></span>
                  <span className="st">
                    <Badge tone={r === eps.length && eps.length ? 'green'
                      : r ? 'blue' : 'grey'}>{r} / {eps.length} ready</Badge>
                  </span>
                </label>
              );
            })}
          </div>
          <span className="bn" style={{ fontSize: 12, fontWeight: 700,
            color: 'var(--muted)', display: 'block', marginBottom: 8 }}>
            Select a provider — it fills every ticked season</span>
          <div className="provbtns">
            {providers.items === undefined && !providers.error
              ? <span className="small muted">Loading providers…</span>
              : providers.error
                ? <span className="small muted">
                    Providers could not be loaded — {providers.error}</span>
                : null}
            {embedProviders.map(p => (
              <button key={p.id ?? p.name} type="button"
                className={`provbtn${(bulkProvider || provider) === p.name ? ' on' : ''}`}
                onClick={() => setBulkProvider(p.name)}>{p.name}</button>
            ))}
            <Link className="provbtn" href="/media-server"
              style={{ textDecoration: 'none', display: 'inline-flex',
                alignItems: 'center' }}>+ New provider</Link>
          </div>
          <button type="button" className="btn primary bn"
            style={{ marginTop: 12, width: '100%' }}
            disabled={!tickedSeasons.length || !(bulkProvider || provider)}
            onClick={() => onApplySeasons(tickedSeasons,
              bulkProvider || provider)}>
            ✓ Apply provider to ticked seasons</button>
        </div>
      ) : (
        <p className="bn" style={{ margin: '11px 0 0', color: 'var(--faint)',
          fontSize: 12.5 }}>
          Click a season, then an episode — the watch source
          goes to that episode.</p>
      )}
      <div className="sxac-epscroll"
        aria-label="Episode list">
        {episodes.length === 0 ? <div className="empty">No episodes yet</div> : (
          <>
            <div className="sxac-seasons">
              {seasons.map(s => (
                <button key={s} type="button"
                  className={season === s ? 'on' : ''}
                  onClick={() => { setSeason(s); setEpisode(1); }}>
                  Season {s}</button>
              ))}
            </div>
            <div className="sxac-eplist">
              {seasonEps.map(e => (
                <button type="button" key={`${e.season}-${e.episode}`}
                  className={`sxac-ep${season === e.season
                    && episode === e.episode ? ' sel' : ''}`}
                  onClick={() => {
                    setSeason(e.season); setEpisode(e.episode);
                    setMode('episode');
                  }}>
                  <span className="n">E{e.episode}</span>
                  <span style={{ minWidth: 0 }}>
                    <b>{e.name || `Episode ${e.episode}`}</b>
                    <small>{e.status === 'ready' ? 'Ready'
                      : e.status === 'broken' ? 'Broken link — fix provider/link'
                      : e.status === 'processing' ? 'Processing'
                      : `No source — Coming Soon${e.airDate || e.air_date
                        ? ` · airs ${String(e.airDate || e.air_date).slice(0, 10)}` : ''}`}</small>
                  </span>
                  <span className="st">
                    <span className={`sxac-dotst${e.status === 'ready'
                      ? ' ready' : e.status === 'processing' ? ' proc' : ''}`} />
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <p className="bn" style={{ margin: '12px 0 0', color: 'var(--faint)',
        fontSize: 12.5 }}>
        Publish works even if some episodes are not ready — the
        rest show <b style={{ color: 'var(--muted)' }}>Coming Soon</b>.
      </p>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm" onClick={addSeason}>
          Add season</button>
        {seasons.length ? (
          <button type="button" className="btn danger sm"
            onClick={() => setRemoveTarget(season)}>
            Remove Season {season}</button>
        ) : null}
      </div>
      {removeTarget != null ? (
        <Confirm title={`Remove Season ${removeTarget}`}
          confirmLabel="Remove season"
          body={`Season ${removeTarget} and its ${episodes.filter(e => e.season === removeTarget).length} episode(s) will be removed from this title. Other seasons stay.`}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => {
            const s = removeTarget; setRemoveTarget(null);
            removeSeason(s);
          }} />
      ) : null}
    </div>
  );
}
