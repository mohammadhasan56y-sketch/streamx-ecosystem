'use client';
import { useRef, useState } from 'react';
import { Badge, saveTo } from '@/components/ui';
import { MultiSelect } from './MultiSelect';
import { GENRES, OTT, LANGS, SPECIAL, COLLECTIONS, QUALITIES,
  COUNTRIES } from './constants';

// Phase 1 · Content Details — owner screenshot design
// (2026-12-27): one navy panel, 4-column field grid in the
// screenshot order, then Story, Cast and
// Screenshot links full width, Show in hero / Adult checkboxes
// and the Home row select. Every prior control stays: TMDB
// auto-fill, multiple-select boxes, cast photo slide, screenshot
// gallery (More section default open), collection create.
export function DetailsCard({ f, set, flag, field, isSeries,
  countryOther, setCountryOther, tmdbKind, originalLanguage,
  setOriginalLanguage, langs, setLangs, genres, setGenres, dubs,
  setDubs, special, setSpecial, collections, setCollections,
  part, setPart, ott, setOtt, qualities, setQualities, auto,
  autoRows, cast, shots, setShots, shotLink, setShotLink,
  hero, setHero, adult, setAdult, autoRowsList, manualRows,
  setManualRows }) {
  const [newCollection, setNewCollection] = useState(null);
  // Owner 2026-12-26: "More — screenshots…" section default ON
  // (open on entry, no click needed); owner can collapse/expand
  // anytime. Controlled so form re-renders never reopen it.
  const [moreOpen, setMoreOpen] = useState(true);
  const castRef = useRef(null);
  const slideCast = dir => castRef.current
    ?.scrollBy({ left: dir * 340, behavior: 'smooth' });
  const autoTag = setArr => setArr && setArr.length
    ? <span className="sxac-autotag">Metadata auto</span> : null;
  const msField = (label, hint, autoArr, node) => (
    <div className="field">
      <span>{label} <span className="hint bn">{hint}</span>{autoTag(autoArr)}</span>
      {node}
    </div>
  );
  const ratingInput = (key, placeholder) => (
    <input className="inp" inputMode="decimal" placeholder={placeholder}
      value={f[key] === '' || f[key] == null ? '' : f[key]}
      onChange={e => set(key,
        e.target.value.replace(/[^0-9.]/g, '').slice(0, 4))} />
  );
  const homeRow = (autoRowsList || [])[0] || '';
  return (
    <div className="card sx-details-card sxac-shotpanel">
      {flag('title') ? (
        <div className="sxac-warn bn" role="alert" style={{ marginBottom: 12 }}>
          <span><b>No title.</b> Add a title to save.</span>
        </div>
      ) : null}
      <div className="sxac-shotgrid">
        {field('Title', 'title', <input id="sxac-title"
          className={`inp${flag('title') ? ' flaginput sxac-shake' : ''}`}
          value={f.title} onChange={e => set('title', e.target.value)} />)}
        {field('Original title', null, <input className="inp"
          value={f.originalTitle}
          onChange={e => set('originalTitle', e.target.value)} />)}
        {field('Release date', 'releaseDate', <input type="date"
          className={`inp${flag('releaseDate') ? ' flaginput sxac-shake' : ''}`}
          value={f.releaseDate}
          onChange={e => set('releaseDate', e.target.value)} />)}
        {field(isSeries ? 'Runtime per episode' : 'Runtime',
          'runtime', <input inputMode="numeric"
            placeholder={isSeries ? 'Optional — e.g. 45' : ''}
            className={`inp${flag('runtime') ? ' flaginput sxac-shake' : ''}`}
            value={f.runtime}
            onChange={e => set('runtime', e.target.value.replace(/\D/g, ''))} />)}
        {field('Age rating', 'age', <select
          className={`inp${flag('age') ? ' flaginput sxac-shake' : ''}`}
          value={f.age} onChange={e => set('age', e.target.value)}>
          <option value="">Select</option>
          {f.age && !['7+', '13+', '16+', '18+'].includes(f.age)
            ? <option value={f.age}>{f.age} (saved)</option> : null}
          {['7+', '13+', '16+', '18+'].map(a => (
            <option key={a}>{a}</option>))}</select>)}
        <div className="field">
          <span>Original language
            {originalLanguage ? autoTag([originalLanguage]) : null}
            {flag('language') ? <span className="warnmark">Required</span> : null}</span>
          <select className={`inp${flag('language') ? ' flaginput sxac-shake' : ''}`}
            value={originalLanguage} aria-label="Original language"
            onChange={e => {
              setOriginalLanguage(e.target.value);
              autoRows(langs, genres, ott, dubs, undefined, e.target.value);
            }}>
            <option value="">Select</option>
            {originalLanguage && !LANGS.includes(originalLanguage)
              ? <option value={originalLanguage}>{originalLanguage}</option> : null}
            {LANGS.map(l => <option key={l}>{l}</option>)}
          </select>
        </div>
        <div className="field">
          <span>Country
            {f.country ? autoTag([f.country]) : null}
            {flag('country') ? <span className="warnmark">Required</span> : null}</span>
          <select className={`inp${flag('country') ? ' flaginput sxac-shake' : ''}`}
            value={f.country} aria-label="Country"
            onChange={e => {
              set('country', e.target.value);
              if (e.target.value !== 'Other' && setCountryOther) setCountryOther('');
            }}>
            <option value="">Select</option>
            {f.country && !COUNTRIES.includes(f.country)
              ? <option value={f.country}>{f.country}</option> : null}
            {COUNTRIES.map(c => <option key={c}>{c}</option>)}
          </select>
          {f.country === 'Other' ? (
            <input className="inp" style={{ marginTop: 8 }}
              placeholder="Country name (auto-filled or type it)"
              aria-label="Other country name" value={countryOther || ''}
              onChange={e => setCountryOther && setCountryOther(e.target.value)} />
          ) : null}
        </div>
        {msField('OTT platforms', '(multiple)', auto.ott,
          <MultiSelect options={OTT} value={ott} autoSet={auto.ott}
            ariaLabel="OTT platform"
            onChange={v => { setOtt(v); autoRows(langs, genres, v, dubs); }} />)}
        {msField('Dub languages', '(multiple)', auto.dubs,
          <MultiSelect options={LANGS} value={dubs} autoSet={auto.dubs}
            ariaLabel="Dub language"
            onChange={v => { setDubs(v); autoRows(langs, genres, ott, v); }} />)}
        {msField('Audio languages', '(multiple)', auto.langs,
          <MultiSelect options={LANGS} value={langs} autoSet={auto.langs}
            ariaLabel="Audio language"
            onChange={v => { setLangs(v); autoRows(v, genres, ott, dubs); }} />)}
        <div className="field">
          <span>Genres
            {autoTag(auto.genres)}
            {flag('genre') ? <span className="warnmark">Required</span> : null}</span>
          <MultiSelect options={GENRES} value={genres} autoSet={auto.genres}
            ariaLabel="Genre"
            onChange={v => { setGenres(v); autoRows(langs, v, ott, dubs); }} />
        </div>
        {field('TMDB ID', null, <>
          <input className="inp mono" inputMode="numeric" value={f.tmdbId}
            onChange={e => set('tmdbId', e.target.value.replace(/\D/g, ''))} />
          {tmdbKind && f.tmdbId && tmdbKind !== (isSeries ? 'series' : 'movie') ? (
            <span className="small" style={{ display: 'block', marginTop: 5, color: 'var(--amber-text)' }}>
              This ID was auto-filled as a {tmdbKind === 'series' ? 'Series' : 'Movie'} —
              TMDB IDs differ per type, search again as {isSeries ? 'Series' : 'Movie'}.
            </span>) : null}
        </>)}
        {field('IMDb ID', null, <input className="inp mono" placeholder="tt…"
          value={f.imdbId} onChange={e => set('imdbId', e.target.value)} />)}
        {field('TMDB rating', null, <>
          {ratingInput('tmdbRating', 'Not rated yet')}
          <span className="small faint" style={{ display: 'block', margin: '7px 0 4px' }}>
            IMDb rating{f.imdbRating ? ' · Auto-filled ✓' : ''}</span>
          {ratingInput('imdbRating',
            f.imdbId ? 'Auto-filling from OMDb…' : 'Fill IMDb ID first')}
        </>)}
        {msField('Special category', '', null,
          <MultiSelect options={SPECIAL} value={special}
            onChange={setSpecial} ariaLabel="Special category" />)}
        {msField('Quality', '', auto.qualities,
          <MultiSelect options={QUALITIES} value={qualities}
            autoSet={auto.qualities} onChange={setQualities}
            ariaLabel="Quality" />)}
        {msField('Collection', '', null, <>
          <MultiSelect options={[...new Set([...COLLECTIONS, ...collections])]}
            value={collections} onChange={setCollections}
            ariaLabel="Collection" />
          <input className="inp" style={{ marginTop: 8 }} inputMode="numeric"
            placeholder="Part number (optional) — e.g. 2"
            aria-label="Part number in collection" value={part}
            onChange={e => setPart(e.target.value.replace(/\D/g, ''))} />
        </>)}
        {/* Poster / banner / trailer live in ONE place only —
            PosterCard (single source of truth, audit fix). The
            duplicate link fields that sat here were removed;
            state + handlers are unchanged. */}
      </div>

      <div className="sxac-shotfull">
        {field('Story', 'story', <textarea
          className={`inp bn${flag('story') ? ' flaginput sxac-shake' : ''}`}
          value={f.story} onChange={e => set('story', e.target.value)} />)}
      </div>

      <div className="sxac-shotfull">
        <div className="field">
          <span>Cast
            {cast.length ? <Badge tone="green">Auto ✓ · {cast.length}</Badge> : null}
            <span className="sxac-castnav">
              <button type="button" aria-label="Previous cast"
                onClick={() => slideCast(-1)}>‹</button>
              <button type="button" aria-label="Next cast"
                onClick={() => slideCast(1)}>›</button>
            </span></span>
          {cast.length === 0 ? <div className="empty">No cast yet</div> : (
            <div className="sxac-caststrip" ref={castRef}
              aria-label="Cast and director">
              {cast.map((c, i) => {
                const isDir = !!c.isDirector
                  || /director/i.test(c.job || c.role || '');
                const role = isDir ? 'Director'
                  : (c.character || c.role || c.job || '');
                return (
                  <div className="sxac-castcard" key={i}>
                    <div className="sxac-castphoto">
                      {c.photo
                        ? <img src={c.photo} alt="" loading="lazy" decoding="async" />
                        : (c.name || '?')[0]}
                      {isDir ? <span className="dirtag">Director</span> : null}
                    </div>
                    <b>{c.name}</b><small>{role}</small>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <details className="sxac-shotfull" open={moreOpen}
        onToggle={e => setMoreOpen(e.currentTarget.open)}>
        <summary className="bn sxac-shotsummary">
          More — screenshots, collection, quality</summary>
        <div className="field" style={{ marginTop: 12 }}>
          <span>Screenshot links
            <span className="small muted"> · {shots.length}</span></span>
          <div className="gal5">
            {shots.map((s, i) => (
              <div className="shot" key={i}>
                <img className="fill-img" src={s.url} alt=""
                  width={640} height={360} loading="lazy" decoding="async" />
                <button type="button" className="x" aria-label="Remove screenshot"
                  onClick={() => setShots(shots.filter((_, j) => j !== i))}>✕</button>
                {s.source ? <span>{s.source}</span> : null}
              </div>
            ))}
            <label className="shotadd">Add image
              <input type="file" accept="image/*" hidden onChange={e => {
                const file = e.target.files[0]; e.target.value = '';
                if (!file) return;
                if (!/^image\//.test(file.type) || file.size > 1500 * 1024) return;
                const reader = new FileReader();
                reader.onload = () => setShots(s => [...s,
                  { url: String(reader.result), source: 'Upload' }]);
                reader.readAsDataURL(file);
              }} /></label>
          </div>
          <div style={{ display: 'flex', gap: 9, marginTop: 10, flexWrap: 'wrap' }}>
            <input className="inp" style={{ flex: 1, minWidth: 200 }}
              placeholder="Screenshot link…" value={shotLink}
              onChange={e => setShotLink(e.target.value)}
              aria-label="Screenshot link" />
            <button type="button" className="btn" disabled={!shotLink.trim()}
              onClick={() => {
                setShots([...shots, { url: shotLink.trim(), source: 'Link' }]);
                setShotLink('');
              }}>Add link</button>
          </div>
        </div>
        {newCollection !== null ? (
          <div className="field" style={{ marginTop: 12 }}>
            <span>New collection name</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="inp" autoFocus placeholder="e.g. Dune Collection"
                value={newCollection}
                onChange={e => setNewCollection(e.target.value)} />
              <button type="button" className="btn btn-primary"
                disabled={!newCollection.trim()} onClick={async () => {
                  const name = newCollection.trim(); setNewCollection(null);
                  if (await saveTo('rows', { action: 'new-collection', name },
                    'Collection created')) setCollections([...collections, name]);
                }}>Create</button>
              <button type="button" className="btn btn-ghost"
                onClick={() => setNewCollection(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn sm" style={{ marginTop: 12 }}
            onClick={() => setNewCollection('')}>+ New collection</button>
        )}
        <b className="bn" style={{ fontSize: 12.5, display: 'block',
          marginTop: 16 }}>Search names</b>
        <div className="field" style={{ marginTop: 8 }}>
          <span>Bangla name / aliases (optional)</span>
          <input className="inp" value={f.aliases}
            onChange={e => set('aliases', e.target.value)} />
        </div>
      </details>

      {/* Owner v1.0.49: small tick boxes only — Hero, Adult,
          Trailer, Subtitle Auto. No big display buttons. */}
      <div className="sxac-shotchecks">
        <label className="sxac-tickbox"><input type="checkbox" checked={!!hero}
          disabled={!setHero}
          onChange={e => setHero && setHero(e.target.checked)} />
          Show in hero</label>
        <label className="sxac-tickbox"><input type="checkbox" checked={!!adult}
          disabled={!setAdult}
          onChange={e => setAdult && setAdult(e.target.checked)} />
          Adult (hide everywhere)</label>
        <label className="sxac-tickbox"><input type="checkbox"
          checked={!!String(f.trailer || '').trim()} disabled readOnly />
          Trailer</label>
        <label className="sxac-tickbox"><input type="checkbox"
          checked disabled readOnly />
          Subtitle Auto</label>
      </div>

      <div className="sxac-shotfull">
        <div className="field">
          <span>Home row</span>
          <select className="inp" aria-label="Home row"
            value={homeRow ? `Auto: ${homeRow}` : ''}
            onChange={e => {
              const v = e.target.value.replace(/^Auto: /, '');
              if (v && setManualRows
                && !(manualRows || []).includes(v))
                setManualRows([...(manualRows || []), v]);
            }}>
            <option value="">Auto — rows appear automatically</option>
            {(autoRowsList || []).map(r => (
              <option key={r} value={`Auto: ${r}`}>Auto: {r}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
