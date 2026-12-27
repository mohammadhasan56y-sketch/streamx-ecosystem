'use client';
import { useEffect, useRef, useState } from 'react';
import { I, Badge, Modal, Confirm, saveTo, toast } from '@/components/ui';
import { apiGetResult, apiSend } from '@/lib/api';

// Subtitles only for now: Add Audio Track is OFF (owner
// 2026-12-26) — no audio UI; saved audio tracks stay untouched
// in the payload. Add Subtitle / delete-source use custom
// preview-style popups — never browser prompt()/confirm().
//
// Add Subtitle = OpenSubtitles search popup (locked preview): title
// search + language select + result list; a subtitle already on the
// title shows ticked/disabled; Add puts it in the track list below
// (and saves it at once when the title already exists).
//
// API contract this UI calls (coordinator aligns apps/api):
//   GET  /v1/admin/subtitles/search?q=&language=bn&tmdbId=&imdbId=&year=
//        -> { items: [{ id|fileId, language, languageCode, release,
//                       downloads, rating, format, url? }] }
//   POST /v1/admin/subtitles/add { fileId, language, titleId?, tmdbId? }
//        -> { item: { language, url, source } }   (only needed when
//           a search result carries no direct url)
// A result WITH url is added through the existing titles
// add-subtitle action / the form's tracks payload — no new endpoint
// needed for that path. Until the search endpoint exists the popup
// says so honestly and the manual link field below still works.
const SUB_LANGS = [['bn', 'Bangla'], ['en', 'English'], ['hi', 'Hindi'],
  ['ur', 'Urdu'], ['ar', 'Arabic'], ['es', 'Spanish'], ['fr', 'French'],
  ['de', 'German'], ['pt', 'Portuguese'], ['ru', 'Russian'],
  ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'],
  ['ta', 'Tamil'], ['te', 'Telugu'], ['tr', 'Turkish']];
const langName = code => (SUB_LANGS.find(([c]) => c === String(code || '').toLowerCase()) || [])[1]
  || code || 'Bangla';

export function TrackManagerCard({ f, tracks, setTracks, editId, hasR2Source }) {
  const [subOpen, setSubOpen] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // OpenSubtitles search state
  const [subQ, setSubQ] = useState('');
  const [subLang, setSubLang] = useState('bn');
  const [subResults, setSubResults] = useState(null); // null = not searched
  const [subError, setSubError] = useState('');
  const [subBusy, setSubBusy] = useState(false);
  const [addingId, setAddingId] = useState(null);
  const [manualLang, setManualLang] = useState('Bangla');
  const searchSeq = useRef(0);

  const openSubtitle = () => {
    setSubQ(f.title || '');
    setSubResults(null); setSubError(''); setLink('');
    setSubOpen(true);
  };

  const searchSubs = async (q = subQ, lang = subLang) => {
    const query = String(q || '').trim();
    if (!query) { setSubError('Write the title first'); return; }
    const seq = ++searchSeq.current;
    setSubBusy(true); setSubError('');
    const year = f.releaseDate ? String(f.releaseDate).slice(0, 4) : '';
    const qs = new URLSearchParams({ q: query, language: lang });
    if (f.tmdbId) qs.set('tmdbId', String(f.tmdbId));
    if (f.imdbId) qs.set('imdbId', String(f.imdbId));
    if (year) qs.set('year', year);
    const r = await apiGetResult(`/admin/subtitles/search?${qs}`);
    if (seq !== searchSeq.current) return; // a newer search won
    setSubBusy(false);
    if (!r.ok) {
      setSubResults([]);
      setSubError(r.status === 404
        ? 'OpenSubtitles search is not connected on the API yet — add the subtitle link manually below.'
        : `Search failed — ${r.error}`);
      return;
    }
    const items = (r.data && (r.data.items || r.data.results)) || [];
    setSubResults(Array.isArray(items) ? items : []);
  };

  // Search as soon as the popup opens with a known title.
  useEffect(() => {
    if (subOpen && (f.title || '').trim()) searchSubs(f.title, subLang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subOpen]);

  const subKey = t => String(t.fileId ?? t.id ?? t.url ?? t.link ?? '');
  const isAdded = r => tracks.subs.some(t =>
    (subKey(r) && subKey(t) === subKey(r))
    || (r.url && (t.url === r.url || t.link === r.url)));

  const putTrack = track => setTracks(prev => ({
    ...prev,
    subs: prev.subs.some(t => subKey(t) && subKey(t) === subKey(track))
      ? prev.subs : [...prev.subs, track],
  }));

  // Persist at once for an existing title; for a new title the track
  // rides in the Submit payload (tracks.subs) — either way it shows
  // in the list immediately.
  const persistSub = async track => {
    if (!editId || !track.url) return true;
    return saveTo('titles', { action: 'add-subtitle', id: editId,
      link: track.url, language: track.language, tmdbId: f.tmdbId },
      'Subtitle added');
  };

  const addResult = async r => {
    if (addingId != null || isAdded(r)) return;
    const language = r.language && String(r.language).length > 3
      ? r.language : langName(r.languageCode || r.language || subLang);
    setAddingId(subKey(r) || 'x');
    let track = { language, url: r.url || r.link || '',
      source: 'OpenSubtitles', fileId: r.fileId ?? r.id ?? null,
      release: r.release || r.name || '' };
    if (!track.url) {
      // No direct link in the result: the API downloads/converts it.
      const res = await apiSend('/admin/subtitles/add', 'POST', {
        fileId: track.fileId, language, titleId: editId || undefined,
        tmdbId: f.tmdbId || undefined, imdbId: f.imdbId || undefined });
      if (!res.ok || !(res.data?.item?.url || res.data?.url)) {
        setAddingId(null);
        toast(res.status === 404
          ? 'OpenSubtitles download is not connected on the API yet'
          : `Subtitle not added — ${res.error || 'no file returned'}`, true);
        return;
      }
      track = { ...track, ...(res.data.item || {}),
        url: res.data.item?.url || res.data.url, language };
    }
    putTrack(track);
    const saved = await persistSub(track);
    setAddingId(null);
    if (saved && !editId) toast('Subtitle added — saves with Submit');
  };

  const addManual = async () => {
    if (!link.trim() || busy) return;
    setBusy(true);
    const track = { language: manualLang, url: link.trim(), source: 'Manual link' };
    putTrack(track);
    const saved = await persistSub(track);
    setBusy(false);
    if (saved) { setLink(''); if (!editId) toast('Subtitle added — saves with Submit'); }
  };

  return (
        <div className="card mt">
          <div className="chead"><h3>Subtitles</h3>
            <span className="small muted">{f.title || 'Untitled'}{f.sxId ? ` · ${f.sxId}` : ''}</span>
            <span className="sp"><Badge tone="green">Auto ✓</Badge></span></div>
          <div className="chead"><h3 style={{ fontSize: 14 }}>Subtitle tracks {tracks.subs.length}</h3>
            <span className="sp"><button type="button" className="btn primary sm"
              onClick={openSubtitle}>Add Subtitle</button></span></div>
          {tracks.subs.length === 0 ? <div className="empty compact">No subtitles yet</div> : tracks.subs.map((t, i) => (
            <div className="rowline" key={i}><div className="grow"><b>{t.language}</b>
              <div className="small muted">{['WebVTT', t.source || t.origin, t.storage, t.release].filter(Boolean).join(' · ')}</div></div>
              <button type="button" className="dots" aria-label="Delete subtitle" style={{ color: 'var(--danger-text)' }}
                onClick={() => setTracks({ ...tracks, subs: tracks.subs.filter((_, j) => j !== i) })}>{I.trash}</button></div>
          ))}
          {/* No source (or an embed/Bunny source) = nothing in R2
              to delete, so the button does not exist at all. */}
          {hasR2Source ? (
            <button type="button" className="btn danger sm" style={{ marginTop: 14 }}
              onClick={() => setConfirmDelete(true)}>Delete watch source from R2</button>
          ) : null}

          {subOpen ? (
            <Modal title="Add Subtitle" sub="OpenSubtitles" wide
              onClose={() => setSubOpen(false)} foot={<>
                <button type="button" className="btn ghost" onClick={() => setSubOpen(false)}>Close</button></>}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="inp" style={{ flex: 1, minWidth: 180 }} value={subQ}
                  placeholder="Title…" aria-label="Subtitle search title"
                  onChange={e => setSubQ(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') searchSubs(); }} />
                <select className="inp" style={{ width: 150 }} value={subLang}
                  aria-label="Subtitle language"
                  onChange={e => { setSubLang(e.target.value); searchSubs(subQ, e.target.value); }}>
                  {SUB_LANGS.map(([code, name]) => (
                    <option key={code} value={code}>{name}</option>))}
                </select>
                <button type="button" className="btn primary" disabled={subBusy || !subQ.trim()}
                  onClick={() => searchSubs()}>
                  {subBusy ? <span className="spin" /> : null}Search</button>
              </div>
              {subError ? <div className="pp-note red" style={{ marginTop: 12 }}>{subError}</div> : null}
              <div style={{ marginTop: 12 }}>
                {subBusy && subResults === null ? (
                  <div className="empty">Searching OpenSubtitles…</div>
                ) : subResults === null ? (
                  <div className="empty">Search by title</div>
                ) : subResults.length === 0 && !subError ? (
                  <div className="empty">No subtitles found</div>
                ) : subResults.map((r, i) => {
                  const added = isAdded(r);
                  const language = r.language && String(r.language).length > 3
                    ? r.language : langName(r.languageCode || r.language || subLang);
                  return (
                    <div className="rowline" key={subKey(r) || i}>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <b style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.release || r.name || r.title || 'Subtitle'}</b>
                        <div className="small muted">
                          {[language, r.format,
                            r.downloads != null ? `${r.downloads} downloads` : null,
                            r.rating != null ? `★ ${r.rating}` : null]
                            .filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      {added ? <Badge tone="green">Added ✓</Badge> : null}
                      <button type="button" className="btn primary sm" disabled={added || addingId != null}
                        onClick={() => addResult(r)}>
                        {addingId === subKey(r) ? <span className="spin" /> : null}
                        {added ? 'Added' : 'Add'}</button>
                    </div>
                  );
                })}
              </div>
              <div className="field" style={{ marginTop: 16 }}>
                <span>Or paste a subtitle link (WebVTT)</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select className="inp" style={{ width: 150 }} value={manualLang}
                    aria-label="Manual subtitle language"
                    onChange={e => setManualLang(e.target.value)}>
                    {SUB_LANGS.map(([, name]) => (
                      <option key={name} value={name}>{name}</option>))}
                  </select>
                  <input className="inp mono" style={{ flex: 1, minWidth: 180 }} value={link}
                    placeholder="https://…" aria-label="Subtitle file link"
                    onChange={e => setLink(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') addManual(); }} />
                  <button type="button" className="btn" disabled={!link.trim() || busy} onClick={addManual}>
                    {busy ? <span className="spin" /> : null}Add link</button>
                </div>
              </div>
            </Modal>
          ) : null}

          {confirmDelete && hasR2Source ? (
            <Confirm title="Delete watch source from R2" confirmLabel="Delete source"
              body="The watch source file will be permanently deleted from R2. This cannot be undone."
              onCancel={() => setConfirmDelete(false)}
              onConfirm={async () => {
                const ok = await saveTo('titles',
                  { action: 'delete-source-r2', tmdbId: f.tmdbId }, 'Source deleted');
                if (ok) setConfirmDelete(false);
              }} />
          ) : null}
        </div>
  );
}
