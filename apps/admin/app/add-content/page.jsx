'use client';
import './add-content.css';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import AdminShell from '@/components/shell/AdminShell';
import { toast, useResource, Confirm, Skeleton, Modal,
  invalidateResources } from '@/components/ui';
import { apiGet, apiGetResult, apiSend, itemsOf, API_BASE }
  from '@/lib/api';
import { detectAutoRows,
  normalizeCountry, mapGenres, mapOtt, mapLangs,
  normalizeAge } from '@/features/content/add-content/constants';
import { PhaseStepper, PhaseSummary }
  from '@/features/content/add-content/PhaseStepper';
import { SearchCard } from '@/features/content/add-content/SearchCard';
import { DetailsCard } from '@/features/content/add-content/DetailsCard';
import { PosterCard } from '@/features/content/add-content/PosterCard';
import { RowsCard } from '@/features/content/add-content/RowsCard';
import { EpisodesCard } from '@/features/content/add-content/EpisodesCard';
import { WatchSourceCard }
  from '@/features/content/add-content/WatchSourceCard';
import { MediaDownloadCard }
  from '@/features/content/add-content/MediaDownloadCard';
import { ProcessingPhase }
  from '@/features/content/add-content/ProcessingPhase';
import { TrackManagerCard }
  from '@/features/content/add-content/TrackManagerCard';
import { SkipMarkerCard }
  from '@/features/content/add-content/SkipMarkerCard';
import { StreamxIdCard }
  from '@/features/content/add-content/StreamxIdCard';
import { fillEmbedTemplate, providerTemplate }
  from '@/lib/utils/embedTemplate';
import { signalOf, stageOfSignal, sendRemoteUpload, uploadDirectFile }
  from '@/features/content/upload-signal';
import { forgetAuth, clearDashboardCache }
  from '@/components/shell/authCache';

// Add Content — 3 phases, one page, live switching (no reload):
//   1 Content Details → Save & Continue →
//   2 Media & Watch Source → 3 Processing (last; no Preview
//   phase — owner v1.0.42, publish/save from Processing).
// The phase lives in the URL (?phase=2, hash #media also read),
// so refresh stays on the same phase; switching phase only
// replaceState()s the URL — form state never reloads.
// Draft auto-save: every edit debounce-saves the draft, so
// closing (✕) always files the title somewhere known —
// Draft / Processing / Published — and the close sheet says where.
//
// Draft autosave endpoint (live in apps/api). UI calls:
//   POST /v1/admin/titles {action:'draft-autosave', id?, phase,
//     ...same payload as publish:false save...}
//   -> {ok, item:{id, sxId, status:'draft'}}
// A draft_key minted here rides every autosave, so the
// pagehide keepalive flush + the debounced save can never
// create two drafts for one title. Payload fields the API
// persists: originalLanguage
// (single), languages = audio languages (multiple),
// manualRows + rows (auto ∪ manual), downloadMode
// (off|auto|manual), downloadQualities (auto mode ticks).

const cleanRating = v => {
  const n = Number(v);
  return v === '' || v == null || v === 'N/A' || !Number.isFinite(n) || n <= 0
    ? '' : Math.round(n * 10) / 10;
};
const imdbRatingOf = r => cleanRating(r?.imdbRating ?? r?.imdb_rating
  ?? r?.ratings?.imdb ?? r?.imdb?.rating ?? r?.imdb?.score);
// Old ?phase=4 / #preview links land on Processing (3).
const HASH_PHASE = { '#content': 1, '#media': 2, '#processing': 3,
  '#preview': 3, '#phase1': 1, '#phase2': 2, '#phase3': 3, '#phase4': 3 };
const phaseFromParam = v => {
  const n = parseInt(v, 10);
  return n >= 4 ? 3 : n >= 1 ? n : 1;
};

function AddContent() {
  const params = useSearchParams();
  const router = useRouter();
  const [phase, setPhase] = useState(() => phaseFromParam(params.get('phase')));
  const [maxPhase, setMaxPhase] = useState(
    () => phaseFromParam(params.get('phase')));
  const [type, setType] = useState(() => {
    const t = String(params.get('type') || '').toLowerCase();
    return t.startsWith('animation') ? 'Animation'
      : t === 'series' ? 'Series' : 'Movie';
  });
  const [animKind, setAnimKind] = useState(
    () => (String(params.get('type') || '') === 'animation_series'
      ? 'Animation Series' : 'Animation Movie'));
  const [query, setQuery] = useState(params.get('q') || '');
  const [year, setYear] = useState(params.get('year') || '');
  const [suggest, setSuggest] = useState(null);
  const [detect, setDetect] = useState('');
  const [f, setF] = useState({ title: '', originalTitle: '', releaseDate: '', runtime: '', age: '', country: '', story: '', tmdbId: '', imdbId: '', tmdbRating: '', imdbRating: '', aliases: '', poster: '', banner: '', trailer: '', sxId: '' });
  const dirtyRef = useRef(false);
  const dirtyCountRef = useRef(0);
  const markDirty = () => { dirtyRef.current = true; dirtyCountRef.current += 1; };
  const set = (k, v) => { markDirty(); setF(p => ({ ...p, [k]: v })); };
  const wrap = fn => v => { markDirty(); fn(v); };
  const [originalLanguage, setOriginalLanguage] = useState('');
  const [langs, setLangs] = useState([]); const [genres, setGenres] = useState([]);
  const [dubs, setDubs] = useState([]); const [special, setSpecial] = useState([]);
  const [collections, setCollections] = useState([]); const [part, setPart] = useState('');
  const [ott, setOtt] = useState([]); const [qualities, setQualities] = useState([]);
  const [auto, setAuto] = useState({ langs: [], genres: [], ott: [], dubs: [], qualities: [], rows: [] });
  const [cast, setCast] = useState([]); const [shots, setShots] = useState([]); const [shotLink, setShotLink] = useState('');
  const [autoRowsList, setAutoRowsList] = useState([]);
  const [manualRows, setManualRows] = useState([]);
  const [customRows, setCustomRows] = useState([]);
  // The New row is gone (v1.0.25): an old saved manual pick of
  // it never rides back into the payload.
  const rowsOn = [...new Set([...autoRowsList, ...manualRows])]
    .filter(r => !/^new( on streamx| animation)?$/i.test(String(r).trim()));
  const [episodes, setEpisodes] = useState([]);
  const [sourceType, setSourceType] = useState('embed');
  const [provider, setProvider] = useState('');
  // No licence tick anymore (owner): picking a file / pressing
  // Start Upload IS the confirmation — own_or_licensed rides true.
  const [source, setSource] = useState({ link: '', dest: 'bunny', autoSubs: true, saved: false, error: '', rightsConfirmed: true });
  const [directFile, setDirectFile] = useState(null);
  const [tracks, setTracks] = useState({ audio: [], subs: [] });
  const [skip, setSkip] = useState({ introStart: '', introEnd: '', recapEnd: '' });
  const [downloadMode, setDownloadMode] = useState('off');
  const [downloadQualities, setDownloadQualities] = useState(['480p', '720p', '1080p']);
  const [downloads, setDownloads] = useState([
    { quality: '480p', link: '' }, { quality: '720p', link: '' },
    { quality: '1080p', link: '' }]);
  const [checkLink, setCheckLink] = useState(''); const [checkResult, setCheckResult] = useState('');
  const [adult, setAdultState] = useState(false); const [hero, setHeroState] = useState(false);
  const setAdult = v => { markDirty(); setAdultState(v); if (v) setHeroState(false); };
  const setHero = v => { markDirty(); setHeroState(v); if (v) setAdultState(false); };
  const [missing, setMissing] = useState([]);
  const [countryOther, setCountryOther] = useState('');
  const [tmdbKind, setTmdbKind] = useState('');
  const [pubState, setPubState] = useState(null);
  const [pubError, setPubError] = useState('');
  const busyRef = useRef(false);
  const [confirmNoSource, setConfirmNoSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hydrating, setHydrating] = useState(
    () => !!(params.get('edit') || params.get('tmdbId') || params.get('imdbId')));
  const [editError, setEditError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [editId, setEditId] = useState('');
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [epAuto, setEpAuto] = useState(null);
  const [wholeSeason, setWholeSeason] = useState(false);
  const loadedSourceRef = useRef('');
  const [signal, setSignal] = useState(null);
  const [bunnyBusy, setBunnyBusy] = useState(false);
  const [published, setPublished] = useState(false);
  const [publishQueued, setPublishQueued] = useState(false);
  const [autosave, setAutosave] = useState('');
  // Embed Ready/Broken truth from the server check (Add embed
  // source / Publish): {status:'ready'|'broken'|'unknown',
  // broken, ready, link}. A broken embed is Broken, not Ready.
  const [sourceCheck, setSourceCheck] = useState(null);
  const draftKeyRef = useRef('');
  if (!draftKeyRef.current && typeof crypto !== 'undefined'
      && crypto.randomUUID)
    draftKeyRef.current = `draft-${crypto.randomUUID()}`;
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeNote, setCloseNote] = useState('');
  const providers = useResource('media-providers');
  const isSeries = type === 'Series'
    || (type === 'Animation' && animKind === 'Animation Series');
  const typeLabel = type === 'Animation' ? animKind : type;

  // Phase in URL: read hash on mount (refresh keeps the phase),
  // replaceState on switch (no reload, no history spam), and
  // follow back/forward if the URL phase changes outside.
  useEffect(() => {
    if (!params.get('phase') && HASH_PHASE[window.location.hash]) {
      const n = HASH_PHASE[window.location.hash];
      setPhase(n); setMaxPhase(m => Math.max(m, n));
    }
    const onPop = () => {
      const p = new URLSearchParams(window.location.search).get('phase');
      const n = p ? phaseFromParam(p) : HASH_PHASE[window.location.hash];
      if (n) { setPhase(n); setMaxPhase(m => Math.max(m, n)); }
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const goPhase = n => {
    setPhase(n);
    setMaxPhase(m => Math.max(m, n));
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('phase', String(n));
      url.hash = '';
      window.history.replaceState(null, '', url);
    } catch { /* URL unavailable — phase still switches live */ }
    window.scrollTo({ top: 0 });
  };

  const imdbTried = useRef(new Set());
  const fetchImdbRating = async imdbId => {
    const id = String(imdbId || '').trim();
    if (!/^tt\d+$/i.test(id) || imdbTried.current.has(id.toLowerCase())) return;
    imdbTried.current.add(id.toLowerCase());
    const d = await apiGet(`/admin/discover?source=omdb&q=${encodeURIComponent(id)}`);
    const items = itemsOf(d) || [];
    const hit = items.find(x => String(x.imdbId || x.imdb_id || '')
      .toLowerCase() === id.toLowerCase()) || items[0];
    const rating = imdbRatingOf(hit);
    if (rating) {
      setF(prev => (String(prev.imdbId || '').toLowerCase() === id.toLowerCase()
        ? { ...prev, imdbRating: rating } : prev));
    }
  };

  useEffect(() => {
    try {
      const stashed = sessionStorage.getItem('sx-discover-item');
      if (stashed) {
        sessionStorage.removeItem('sx-discover-item');
        const item = JSON.parse(stashed);
        if (item && (String(item.tmdbId || '') === params.get('tmdbId')
            || String(item.imdbId || '') === params.get('imdbId')))
          applyResult(item, true);
      }
    } catch { /* storage unavailable */ }
    const tmdbId = params.get('tmdbId');
    const imdbId = params.get('imdbId');
    if (tmdbId || imdbId) {
      const typeParam = String(params.get('type') || '').includes('series') ? 'series' : 'movie';
      if (String(params.get('type') || '') === 'animation_series') setAnimKind('Animation Series');
      if (String(params.get('type') || '') === 'animation_movie') setAnimKind('Animation Movie');
      if (!String(params.get('type') || '').startsWith('animation')) {
        setType(typeParam === 'series' ? 'Series' : 'Movie');
      }
      const qs = tmdbId ? `tmdbId=${encodeURIComponent(tmdbId)}`
        : `imdbId=${encodeURIComponent(imdbId)}`;
      apiGet(`/admin/discover/detail?${qs}&type=${typeParam}`).then(d => {
        setHydrating(false);
        if (d && d.item) applyResult(d.item, true);
        else setDetect('Could not load that title from TMDB — search above');
      });
      return;
    }
    const edit = params.get('edit');
    if (!edit) return;
    try {
      const stashed = sessionStorage.getItem('sx-edit-item');
      if (stashed) {
        sessionStorage.removeItem('sx-edit-item');
        const item = JSON.parse(stashed);
        if (item && (String(item.id ?? '') === String(edit)
            || String(item.sxId ?? '') === String(edit))) {
          const ty0 = String(item.type || '').toLowerCase();
          setType(ty0.startsWith('animation') ? 'Animation'
            : ty0 === 'series' ? 'Series' : 'Movie');
          if (ty0 === 'animation_series') setAnimKind('Animation Series');
          setF(prev => ({ ...prev, title: item.title || prev.title,
            poster: item.poster || prev.poster,
            sxId: item.sxId || prev.sxId }));
          setDetect(`Editing ${item.title}${item.sxId ? ` (${item.sxId})` : ''}`);
        }
      }
    } catch { /* storage unavailable — detail fetch still runs */ }
    setEditError('');
    apiGetResult(`/admin/titles/${encodeURIComponent(edit)}`).then(r => {
      setHydrating(false);
      const d = r.ok ? r.data : null;
      const t = d && (d.item || d);
      if (!t || !t.title) {
        setEditError(r.ok
          ? 'Could not load that title — it may have been deleted.'
          : `Could not load that title — ${r.error}`);
        setDetect('Could not load that title — press Retry');
        return;
      }
      setEditId(t.id || edit);
      const ty = String(t.type || 'movie').toLowerCase();
      const loadedType = ty.startsWith('animation') ? 'Animation'
        : ty === 'series' ? 'Series' : 'Movie';
      setType(loadedType);
      if (ty === 'animation_series') setAnimKind('Animation Series');
      if (ty === 'animation_movie') setAnimKind('Animation Movie');
      setPublished(['published', 'live'].includes(
        String(t.status || '').toLowerCase()));
      setF(p => ({ ...p, title: t.title || '', originalTitle: t.originalTitle || '',
        releaseDate: t.releaseDate ? String(t.releaseDate).slice(0, 10) : '',
        runtime: t.runtime || '', age: normalizeAge(t.ageRating) || t.ageRating || '',
        country: normalizeCountry(t.country).country || t.country || '',
        story: t.story || '', tmdbId: t.tmdbId || '', imdbId: t.imdbId || '',
        tmdbRating: cleanRating(t.tmdb_rating ?? t.tmdbRating),
        imdbRating: imdbRatingOf(t),
        aliases: t.bangla_aliases || '',
        poster: t.poster || '', banner: t.banner || '',
        trailer: t.trailer || '', sxId: t.sxId || t.sx_id || '', slug: t.slug || '' }));
      setCountryOther(normalizeCountry(t.country).other || t.countryOther || '');
      setTmdbKind(t.tmdbId ? (ty === 'series' || ty === 'animation_series' ? 'series' : 'movie') : '');
      const l = mapLangs(t.languages); const g = mapGenres(t.genres);
      const o = mapOtt(t.ott);
      const dub = mapLangs(t.dubLanguages || t.dub_languages || []);
      const orig = mapLangs([t.originalLanguage || t.original_language]
        .filter(Boolean))[0] || l[0] || '';
      setOriginalLanguage(orig);
      setLangs(l); setGenres(g); setOtt(o); setDubs(dub);
      setSpecial(t.special || []);
      setCollections(t.collections || []);
      setPart(t.part != null ? String(t.part) : '');
      setQualities(t.qualities || []);
      const autoOn = autoRows(l, g, o, dub, loadedType, orig, {
        country: normalizeCountry(t.country).country || t.country || '',
        countryOther: normalizeCountry(t.country).other
          || t.countryOther || '',
        special: t.special || [],
        releaseDate: t.releaseDate
          ? String(t.releaseDate).slice(0, 10) : '',
        rating: cleanRating(t.tmdb_rating ?? t.tmdbRating)
          || cleanRating(t.imdbRating ?? t.imdb_rating),
        animKind: ty === 'animation_series'
          ? 'Animation Series' : 'Animation Movie',
      });
      setManualRows((t.manualRows || t.rows || [])
        .filter(r => !autoOn.includes(r)));
      setCustomRows(t.customRows || []);
      setAdultState(!!t.adult); setHeroState(!!t.hero && !t.adult);
      setCast(t.cast || []);
      setShots((t.screenshots || []).map(x => ({ url: x, source: 'Saved' })));
      setEpisodes((d.episodes || t.episodes || []).map(e => ({
        season: e.season, episode: e.episode, name: e.name,
        link: e.link || e.sourceUrl || e.url || '',
        provider: e.provider || '',
        airDate: e.airDate || e.air_date || e.releaseDate || e.release_date || '',
        status: e.status === 'no_source' ? 'no-source' : e.status })));
      setTracks({ audio: t.audioTracks || [], subs: t.subtitles || [] });
      if (Array.isArray(t.downloads) && t.downloads.length) {
        setDownloads(t.downloads);
        setDownloadMode(t.downloadMode || 'manual');
      } else if (t.downloadMode) setDownloadMode(t.downloadMode);
      if (Array.isArray(t.downloadQualities) && t.downloadQualities.length)
        setDownloadQualities(t.downloadQualities);
      setSkip({ introStart: t.skip?.introStart ?? '', introEnd: t.skip?.introEnd ?? '',
        recapEnd: t.skip?.recapEnd ?? '' });
      const srcRow = (Array.isArray(d.sources) && d.sources.length)
        ? d.sources[d.sources.length - 1] : null;
      const srcLink = t.source?.link || srcRow?.url || t.sourceUrl || t.source_url || '';
      const kindMap = { direct_upload: 'direct', remote_link: 'remote', embed: 'embed' };
      setSourceType(t.sourceType || kindMap[srcRow?.kind] || (srcLink ? 'embed' : 'none'));
      setProvider(t.provider || srcRow?.provider_name || t.provider_name || '');
      loadedSourceRef.current = srcLink;
      setSource(s0 => ({ ...s0, link: srcLink, error: '',
        dest: t.source?.dest || (srcRow?.storage === 'bunny' ? 'bunny' : 'r2'),
        rightsConfirmed: true,
        saved: !!srcLink }));
      const sig = signalOf(t);
      if (sig.hasSignal) setSignal({ ...sig, id: t.id || edit, at: Date.now() });
      setDetect(`Editing ${t.title}${t.sxId ? ` (${t.sxId})` : ''}`);
      dirtyRef.current = false;
      if (t.imdbId && !imdbRatingOf(t)) fetchImdbRating(t.imdbId);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryKey]);

  const suggestCache = useRef(new Map());
  useEffect(() => {
    if (query.trim().length < 2) { setSuggest(null); return; }
    const cacheKey = `${type}|${year}|${query.trim().toLowerCase()}`;
    const hit = suggestCache.current.get(cacheKey);
    if (hit && Date.now() - hit.at < 60000) { setSuggest(hit.items); return; }
    let alive = true;
    const id = setTimeout(async () => {
      const d = await apiGet(`/admin/discover?q=${encodeURIComponent(query.trim())}${year ? `&year=${year}` : ''}&type=${type}`);
      if (!alive) return;
      const items = itemsOf(d) || [];
      if (suggestCache.current.size > 40) suggestCache.current.clear();
      suggestCache.current.set(cacheKey, { at: Date.now(), items });
      setSuggest(items);
    }, 400);
    return () => { alive = false; clearTimeout(id); };
  }, [query, year, type]);

  const detectKind = q => {
    if (/themoviedb\.org/.test(q) || /^\d+$/.test(q.trim())) return 'TMDB';
    if (/imdb\.com/.test(q) || /^tt\d+$/i.test(q.trim())) return 'IMDb';
    if (/omdb/i.test(q)) return 'OMDb';
    return 'Name';
  };

  // System row placement: detectAutoRows reads type, genre,
  // original + audio language, country, OTT, dub, special
  // category and release date (future = Upcoming). Trending
  // comes from views, rating never invents a row, and there
  // is no New row. Manual rows ride on top (RowsCard). Callers
  // that just received fresh metadata pass it in `opts`, since
  // the matching state has not landed yet.
  const autoRows = (l, g, o, dub, t = type, orig = originalLanguage,
    opts = {}) => {
    const on = detectAutoRows({
      type: t,
      animKind: opts.animKind ?? animKind,
      langs: l, genres: g, ott: o, dubs: dub,
      country: opts.country ?? f.country,
      countryOther: opts.countryOther ?? countryOther,
      original: orig,
      rating: opts.rating ?? (f.tmdbRating || f.imdbRating),
      special: opts.special ?? special,
      releaseDate: opts.releaseDate ?? f.releaseDate,
    });
    setAutoRowsList(on);
    setAuto(a => ({ ...a, rows: on }));
    return on;
  };
  // Country / rating / special / release date have no row
  // handler of their own in DetailsCard — recompute the auto
  // rows whenever any of them changes.
  useEffect(() => {
    autoRows(langs, genres, ott, dubs, type, originalLanguage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.country, countryOther, f.releaseDate, f.tmdbRating,
    f.imdbRating, special]);

  const applyResult = async (r, isDetail = false) => {
    setSuggest(null);
    // Already in Library (owner v1.0.42): never blocked as
    // "already exists" — this becomes an edit of that title,
    // the fresh metadata below fills whatever was missing
    // (screenshot/cast/...), Save & Continue / Publish saves
    // it onto the same title.
    if (r.libraryId) setEditId(String(r.libraryId));
    if (!isDetail && (r.tmdbId || r.imdbId) && !r.cast) {
      setHydrating(true);
      const qs = r.tmdbId ? `tmdbId=${encodeURIComponent(r.tmdbId)}`
        : `imdbId=${encodeURIComponent(r.imdbId)}`;
      const d = await apiGet(
        `/admin/discover/detail?${qs}&type=${r.type === 'series' ? 'series' : 'movie'}`);
      setHydrating(false);
      if (d && d.item) { applyResult(d.item, true); return; }
    }
    // Animation auto-detect: an Animation genre (or an animation
    // type from the API) makes it Animation Movie / Animation
    // Series by the TMDB kind. Inside the Animation tab the kind
    // always follows the result; otherwise Movie/Series follows.
    const rKind = String(r.type || '').includes('series') ? 'series' : 'movie';
    const g = mapGenres(
      (Array.isArray(r.genres) && r.genres.length ? r.genres : null)
      || r.genre || r.genres);
    const animated = g.includes('Animation')
      || String(r.type || '').startsWith('animation') || !!r.animation;
    let nextType = type;
    if (animated) {
      nextType = 'Animation';
      setType('Animation');
      setAnimKind(rKind === 'series' ? 'Animation Series' : 'Animation Movie');
    } else if (type === 'Animation') {
      setAnimKind(rKind === 'series' ? 'Animation Series' : 'Animation Movie');
    } else {
      nextType = rKind === 'series' ? 'Series' : 'Movie';
      setType(nextType);
    }
    setTmdbKind(r.tmdbId || r.id ? rKind : '');
    const countryHit = normalizeCountry(
      r.country || r.countries || r.production_countries
      || r.originCountry || r.origin_country || '');
    setCountryOther(countryHit.other);
    const runtimeVal = r.runtime
      || (Array.isArray(r.episode_run_time) ? r.episode_run_time[0] : r.episode_run_time)
      || r.episodeRuntime || r.episode_runtime || '';
    const releaseDate = r.releaseDate
      ? String(r.releaseDate).slice(0, 10)
      : (r.year ? `${r.year}-01-01` : '');
    if (releaseDate) setYear(releaseDate.slice(0, 4));
    setF(p => ({ ...p, title: r.title || p.title, originalTitle: r.originalTitle || '',
      releaseDate,
      runtime: runtimeVal ? String(runtimeVal) : '',
      story: r.story || r.overview || '', tmdbId: r.tmdbId || r.id || '', imdbId: r.imdbId || '',
      tmdbRating: cleanRating(r.tmdbRating ?? r.rating),
      imdbRating: imdbRatingOf(r),
      poster: r.poster || '', banner: r.banner || r.backdrop || '', trailer: r.trailer || '',
      country: countryHit.country,
      age: normalizeAge(r.ageRating || r.certification || r.rated || r.age_rating) || p.age }));
    // Metadata auto-select: original language ONE, audio
    // languages / dub / OTT / genre multiple — all ticked from
    // the metadata, all still editable. Unmapped values stay
    // visible as AUTO-FILLED (MultiSelect), never dropped.
    let l = mapLangs(
      (Array.isArray(r.languages) && r.languages.length ? r.languages : null)
      || r.spoken_languages || r.spokenLanguages
      || r.audioLanguages || r.audio_languages
      || (r.language ? [r.language] : [])
      || (r.original_language ? [r.original_language] : []));
    const orig = mapLangs([r.original_language || r.originalLanguage
      || r.language].filter(Boolean))[0] || l[0] || '';
    if (orig && !l.includes(orig)) l = [orig, ...l];
    const o = mapOtt(
      (Array.isArray(r.ott) && r.ott.length ? r.ott : null)
      || r.platforms || r.networks || r.ott);
    const dub = mapLangs(r.dubLanguages || r.dub_languages || r.dubs || []);
    setOriginalLanguage(orig);
    setDubs(dub); setSpecial([]);
    setGenres(g); setLangs(l); setOtt(o); setQualities(r.qualities || []);
    setAuto({ langs: l, genres: g, ott: o, dubs: dub,
      qualities: r.qualities || [], rows: [] });
    setCast(r.cast || []);
    setShots((r.screenshots || []).map(s => ({ url: s, source: 'TMDB' })));
    if (r.episodes) {
      setEpisodes(r.episodes.map(e => ({
        ...e, airDate: e.airDate || e.air_date || e.releaseDate || '',
        status: isUnaired(e) ? 'coming-soon'
          : e.status === 'ready' ? 'ready' : 'coming-soon' })));
      setEpAuto({ state: 'pending',
        msg: 'Tick seasons and apply a provider — ticked seasons get links, the rest stay Coming Soon.' });
    }
    if (r.imdbId && !imdbRatingOf(r)) fetchImdbRating(r.imdbId);
    setDetect(`${r.title || ''}${r.year ? ` (${r.year})` : ''} — ${animated
      ? (rKind === 'series' ? 'Animation Series' : 'Animation Movie')
      : nextType} — platform, dub, audio, genre and cast auto-filled from metadata${!r.releaseDate && r.year ? ` · release date set to 1 Jan ${r.year} (only the year is known — fix the exact date if you have it)` : ''}${countryHit.other ? ` · country “${countryHit.other}” kept under Other` : ''}`);
    autoRows(l, g, o, dub, nextType, orig, {
      country: countryHit.country, countryOther: countryHit.other,
      special: [], releaseDate,
      rating: cleanRating(r.tmdbRating ?? r.rating)
        || imdbRatingOf(r),
      animKind: rKind === 'series'
        ? 'Animation Series' : 'Animation Movie',
    });
    markDirty(); // metadata filled = draft auto-saves itself
  };

  const runSearch = async () => {
    setDetect(`Detected: ${detectKind(query)}`);
    const d = await apiGet(`/admin/discover?q=${encodeURIComponent(query.trim())}${year ? `&year=${year}` : ''}&type=${type}`);
    const items = itemsOf(d) || [];
    if (items.length === 1) applyResult(items[0]);
    else if (items.length > 1) setSuggest(items);
    else { setSuggest([]); setDetect('No results — enter details manually'); }
  };

  const isUnaired = e => {
    const st = String(e.status || '').toLowerCase();
    if (['unaired', 'upcoming'].includes(st)) return true;
    const air = e.airDate || e.air_date || e.releaseDate || e.release_date || '';
    return !!air && String(air).slice(0, 10) > new Date().toLocaleDateString('en-CA');
  };
  const buildEpisodeSources = (providerName, eps, ids = f) => {
    const p = (providers.items || []).find(x => x.name === providerName);
    const template = providerTemplate(p, true);
    return (eps || []).map(e => {
      if (isUnaired(e)) {
        return { ...e, provider: providerName, link: '', status: 'coming-soon',
          airDate: e.airDate || e.air_date || e.releaseDate || e.release_date || '' };
      }
      const link = template ? fillEmbedTemplate(template, {
        tmdbId: ids.tmdbId, imdbId: ids.imdbId,
        season: e.season, episode: e.episode }) : '';
      const ready = !!link && !/\{[a-z_]+\}/i.test(link);
      return { ...e, provider: providerName,
        link: ready ? link : '',
        status: ready ? 'ready' : 'coming-soon' };
    });
  };

  // Episode sources save in ONE call for an existing title; a
  // new title carries them in the draft autosave / publish
  // payload. Contract: POST /v1/admin/titles
  // {action:'save-episode-sources', id, provider,
  //  sourceType:'embed', episodes:[{season,episode,link,status}]}
  const autoSaveEpisodes = async (eps, providerName) => {
    const ready = eps.filter(e => e.status === 'ready' && e.link);
    // New series: mint the Draft first so episode links save
    // AND get the Ready/Broken check now, not only at Publish.
    let titleId = editId;
    if (!titleId) {
      const saved = await autosaveDraft(true);
      titleId = saved.id || '';
    }
    if (!titleId) {
      setEpAuto({ state: 'pending',
        msg: `${ready.length}/${eps.length} episodes with links — auto-saved to Draft, sent together on publish.` });
      return true;
    }
    setEpAuto({ state: 'saving', msg: 'Saving episode sources…' });
    const r = await apiSend('/admin/titles', 'POST', {
      action: 'save-episode-sources', id: titleId, provider: providerName,
      sourceType: 'embed', check_source: true,
      episodes: eps.map(e => ({ season: e.season, episode: e.episode,
        name: e.name, link: e.link || '', status: e.status, airDate: e.airDate || undefined })),
    });
    if (r.ok) {
      const d = r.data || {};
      const readyCount = typeof d.ready === 'number' ? d.ready : ready.length;
      if (Array.isArray(d.episodes) && d.episodes.length) {
        const byKey = new Map(d.episodes.map(e =>
          [`${e.season}-${e.episode}`, e]));
        setEpisodes(prev => prev.map(e => {
          const hit = byKey.get(`${e.season}-${e.episode}`);
          return hit ? { ...e,
            status: hit.broken ? 'broken'
              : hit.status === 'ready' ? 'ready' : e.status } : e;
        }));
      }
      if (d.source_check)
        setSourceCheck({ ...d.source_check,
          link: eps.find(e => e.link)?.link || '' });
      invalidateResources(['titles', 'discover', 'rows', 'dashboard']);
      window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
      setEpAuto({ state: d.broken ? 'error' : 'saved',
        msg: d.broken
          ? `Broken — ${d.broken} episode link(s) do not work, ${readyCount}/${eps.length} Ready. Broken episodes are not live; fix the provider/link.`
          : `Saved automatically — ${readyCount}/${eps.length} episodes Ready, ${eps.length - readyCount} Coming Soon.${d.playable ? ' The series is live now — Play works.' : ''}${d.status_note ? ` ${d.status_note}` : ' No re-publish needed.'}${Array.isArray(d.warnings) && d.warnings.length ? ` ${d.warnings.join(' ')}` : ''}` });
      return true;
    }
    setEpAuto({ state: 'error',
      msg: `Episode sources built but not saved — ${r.error}. They will go again on Draft auto-save / Publish.` });
    return false;
  };

  // Season tick → provider auto-fills EVERY episode of the
  // ticked seasons (unaired stay Coming Soon). Live in place.
  const applySeasons = async (seasonsList, providerName) => {
    if (!providerName) { toast('Select a provider first', true); return; }
    const built = buildEpisodeSources(providerName,
      episodes.filter(e => seasonsList.includes(e.season)));
    const byKey = new Map(built.map(e => [`${e.season}-${e.episode}`, e]));
    const all = episodes.map(e => byKey.get(`${e.season}-${e.episode}`) || e);
    setEpisodes(all);
    setProvider(providerName);
    setSourceType('embed');
    markDirty();
    const firstReady = all.find(e => e.link && !/\{[a-z_]+\}/i.test(e.link));
    if (firstReady) {
      setSource(s0 => ({ ...s0, link: firstReady.link, saved: false, error: '' }));
    }
    const ok = await autoSaveEpisodes(all, providerName);
    if (ok) toast(`${providerName} applied — Season ${seasonsList.join(', ')}`);
  };

  const pickProvider = name => {
    if (provider !== name && !isSeries) {
      setSource(s0 => ({ ...s0, link: '', saved: false, error: '' }));
    }
    setProvider(name);
    markDirty();
  };

  const embedPreview = useMemo(() => {
    const p = (providers.items || []).find(x => x.name === provider);
    const template = providerTemplate(p, isSeries);
    if (!template) return '';
    return fillEmbedTemplate(template,
      { tmdbId: f.tmdbId, imdbId: f.imdbId, season, episode });
  }, [providers.items, provider, f.tmdbId, f.imdbId, isSeries, season, episode]);

  // Movie embed: provider click / TMDB ID change rebuilds the
  // link itself. A saved or hand-pasted link is authoritative.
  useEffect(() => {
    if (isSeries || sourceType !== 'embed' || !provider || !embedPreview) return;
    setSource(s0 => (s0.link === embedPreview || (s0.saved && s0.link) ? s0
      : { ...s0, link: embedPreview, saved: false }));
  }, [embedPreview, provider, sourceType, isSeries]);

  const currentEpisode = episodes.find(
    e => e.season === season && e.episode === episode);
  const episodeLink = currentEpisode?.link || embedPreview || '';
  const onEpisodeLink = v => {
    markDirty();
    setEpisodes(eps => eps.map(e => (e.season === season
      && e.episode === episode
      ? { ...e, link: v, provider,
          status: v && !/\{[a-z_]+\}/i.test(v) ? 'ready' : 'coming-soon' }
      : e)));
  };
  const onAddEmbed = async () => {
    markDirty();
    if (isSeries) {
      if (wholeSeason) { await applySeasons([season], provider); return; }
      const link = episodeLink;
      if (!link || /\{[a-z_]+\}/i.test(link)) {
        toast('Select a provider or paste the full link first', true);
        return;
      }
      const all = episodes.map(e => (e.season === season
        && e.episode === episode
        ? { ...e, link, provider, status: 'ready' } : e));
      setEpisodes(all);
      await autoSaveEpisodes(all, provider);
      toast(`S${season} · E${episode} link added ✓`);
      return;
    }
    const link = (source.link || '').trim() || embedPreview;
    if (!link || /\{[a-z_]+\}/i.test(link)) {
      toast('Select a provider or paste the full link first', true);
      return;
    }
    setSource(s0 => ({ ...s0, link, saved: true, error: '' }));
    markDirty();
    const saved = await autosaveDraft(true);
    const titleId = saved.id || editId;
    if (!saved.ok || !titleId) {
      toast('Embed link kept in the form — Draft save failed, press Save draft to retry', true);
      return;
    }
    // Ready/Broken truth now, not at the next scheduled check.
    const chk = await apiSend('/admin/titles', 'POST',
      { action: 'recheck', id: titleId });
    const d = chk.data || {};
    if (chk.ok && d.broken > 0 && !d.okCount && !d.unknown) {
      setSourceCheck({ status: 'broken', broken: d.broken,
        ready: 0, link });
      toast('Embed link is Broken — title is in Library → Broken, not live. Fix the link/provider.', true);
    } else {
      setSourceCheck({ status: d.okCount ? 'ready' : 'unknown',
        broken: d.broken || 0, ready: d.okCount || 0, link });
      toast(readyGate
        ? 'Embed source added — Ready ✓. Close without publishing and it stays in Draft'
        : 'Embed source added ✓ — not ready to publish yet, finish the checklist. It stays in Draft');
    }
    invalidateResources(['titles', 'dashboard']);
    window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
  };

  const rawSourceLink = (source.link || '').trim()
    || (sourceType === 'embed' && !isSeries ? embedPreview : '');
  const sourceReady = sourceType !== 'none' && !!rawSourceLink
    && !/\{[a-z_]+\}/i.test(rawSourceLink);
  const seriesSourceReady = isSeries && episodes.some(e =>
    e.link && !/\{[a-z_]+\}/i.test(e.link));
  const anySourceReady = isSeries ? seriesSourceReady : sourceReady;
  const futureRelease = !!f.releaseDate
    && f.releaseDate > new Date().toLocaleDateString('en-CA');
  const comingSoon = futureRelease && !anySourceReady;
  // Where closing files this title right now.
  const embedBroken = !published && sourceCheck?.status === 'broken'
    && sourceCheck.link === rawSourceLink;
  const dest = published ? 'published'
    : signal && (signal.state === 'processing' || signal.state === 'failed')
      ? 'processing' : embedBroken ? 'broken' : 'draft';
  // Ready gate (audit fix): nothing may call this title Ready
  // until title + poster artwork + a usable watch source all
  // pass. An upload still processing/failed is not Ready; a
  // future-dated title with no source is Upcoming, not Ready.
  const sourceGate = comingSoon ? false
    : (sourceType === 'direct' || sourceType === 'remote')
      ? signal?.state === 'ready'
      : anySourceReady;
  const readyGate = !!f.title.trim() && !!f.poster && sourceGate
    && !embedBroken;

  const addedSources = useMemo(() => {
    const rows = [];
    if (isSeries) {
      const bySeason = new Map();
      for (const e of episodes) {
        if (e.status !== 'ready' && e.status !== 'processing') continue;
        const key = `${e.provider || provider || 'Embed'}-${e.season}`;
        const cur = bySeason.get(key) || { ready: 0, total: 0,
          provider: e.provider || provider || 'Embed', season: e.season };
        cur.total += 1;
        if (e.status === 'ready') cur.ready += 1;
        bySeason.set(key, cur);
      }
      for (const [key, v] of bySeason) {
        const seasonTotal = episodes.filter(e => e.season === v.season).length;
        rows.push({ key, kind: 'embed', removable: false,
          label: `${v.provider} · Season ${v.season}`,
          sub: `${v.ready}/${seasonTotal} episodes with a link — Embed`,
          stage: v.ready && readyGate ? 'ready' : 'pending',
          progress: null,
          note: v.ready && !readyGate
            ? 'Not ready to publish — finish the checklist (title, poster, details)'
            : '' });
      }
    } else if (sourceType === 'embed' && sourceReady) {
      rows.push({ key: 'embed', kind: 'embed', removable: true,
        label: `${provider || 'Embed'} · Embed`,
        sub: rawSourceLink,
        stage: embedBroken ? 'broken' : readyGate ? 'ready' : 'pending',
        progress: embedBroken || !readyGate ? null : 100,
        note: embedBroken
          ? 'Broken link — in Library → Broken, not live'
          : !readyGate
            ? 'Link added — not ready to publish until title, poster and details pass'
            : '' });
    }
    if (signal && (sourceType === 'direct' || sourceType === 'remote'
        || signal.state !== 'none')) {
      const kind = sourceType === 'direct' ? 'direct' : 'remote';
      rows.push({ key: kind, kind, removable: !isSeries,
        label: kind === 'direct'
          ? `Direct Upload · ${source.dest === 'bunny' ? 'Bunny Stream' : 'R2 + Oracle'}`
          : `Remote Link · ${source.dest === 'bunny' ? 'Bunny Stream' : 'R2 + Oracle'}`,
        sub: directFile ? directFile.name : (source.link || f.title || ''),
        stage: stageOfSignal(signal, kind),
        progress: signal.state === 'ready' ? 100 : signal.progress,
        note: signal.note || '' });
    } else if (!isSeries && sourceType === 'remote' && source.link.trim()) {
      rows.push({ key: 'remote', kind: 'remote', removable: true,
        label: 'Remote Link — Start Upload pending', sub: source.link,
        stage: 'pending', progress: null, note: '' });
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSeries, episodes, provider, sourceType, sourceReady, rawSourceLink,
    signal, source.dest, source.link, directFile, f.title,
    embedBroken, readyGate]);

  const removeSource = key => {
    markDirty();
    if (key === 'embed') {
      setSource(s0 => ({ ...s0, link: '', saved: false, error: '' }));
      toast('Embed source removed');
    } else if (key === 'direct') {
      setDirectFile(null); setSignal(null);
      directStartedRef.current = '';
      setSource(s0 => ({ ...s0, link: '', saved: false, error: '' }));
      toast('Direct upload source removed');
    } else if (key === 'remote') {
      setSignal(null);
      setSource(s0 => ({ ...s0, link: '', saved: false, error: '' }));
      toast('Remote source removed');
    }
  };

  const clearForm = () => {
    setF({ title: '', originalTitle: '', releaseDate: '', runtime: '', age: '',
      country: '', story: '', tmdbId: '', imdbId: '', tmdbRating: '',
      imdbRating: '', aliases: '', poster: '', banner: '', trailer: '', sxId: '' });
    setOriginalLanguage('');
    setLangs([]); setGenres([]); setDubs([]); setSpecial([]);
    setCollections([]); setPart(''); setOtt([]); setQualities([]);
    setAuto({ langs: [], genres: [], ott: [], dubs: [], qualities: [], rows: [] });
    setCast([]); setShots([]); setShotLink(''); setEpisodes([]);
    setAutoRowsList([]); setManualRows([]);
    setSourceType('embed'); setProvider('');
    setSource({ link: '', dest: 'bunny', autoSubs: true, saved: false, error: '', rightsConfirmed: true });
    setDirectFile(null);
    setTracks({ audio: [], subs: [] });
    setSkip({ introStart: '', introEnd: '', recapEnd: '' });
    setDownloadMode('off'); setDownloadQualities(['480p', '720p', '1080p']);
    setDownloads([{ quality: '480p', link: '' },
      { quality: '720p', link: '' }, { quality: '1080p', link: '' }]);
    setCheckLink(''); setCheckResult('');
    setAdultState(false); setHeroState(false); setMissing([]);
    setCountryOther(''); setTmdbKind(''); setEditId('');
    setSuggest(null); setDetect(''); setEpAuto(null);
    setSignal(null); setSeason(1); setEpisode(1); setPubError('');
    setPublished(false); setPublishQueued(false); setAutosave('');
    setSourceCheck(null);
    draftKeyRef.current = typeof crypto !== 'undefined'
      && crypto.randomUUID ? `draft-${crypto.randomUUID()}` : '';
    setPhase(1); setMaxPhase(1);
    dirtyRef.current = false;
    directStartedRef.current = '';
    imdbTried.current.clear();
  };
  const typeUrl = slug => router.replace(`/add-content?type=${slug}`,
    { scroll: false });
  const switchType = t => {
    if (t === type) return;
    clearForm();
    setType(t);
    typeUrl(t === 'Animation'
      ? (animKind === 'Animation Series' ? 'animation_series' : 'animation_movie')
      : t.toLowerCase());
    autoRows([], [], [], [], t, '', { country: '', countryOther: '',
      special: [], releaseDate: '', rating: '' });
  };
  const switchAnimKind = k => {
    if (k === animKind) return;
    clearForm();
    setAnimKind(k);
    typeUrl(k === 'Animation Series' ? 'animation_series' : 'animation_movie');
    autoRows([], [], [], [], 'Animation', '', { country: '',
      countryOther: '', special: [], releaseDate: '', rating: '',
      animKind: k });
  };

  const requiredMissing = () => {
    const m = [];
    if (!f.title.trim()) m.push('title');
    if (!f.releaseDate) m.push('releaseDate');
    if (!comingSoon && !isSeries && !f.runtime) m.push('runtime');
    if (!f.story.trim()) m.push('story');
    if (!f.poster) m.push('poster');
    if (!originalLanguage && !langs.length) m.push('language');
    if (!genres.length) m.push('genre');
    if (!f.country) m.push('country');
    if (!f.age) m.push('age');
    return m;
  };
  const MISSING_NAMES = { title: 'Title', releaseDate: 'Release date',
    runtime: 'Runtime', story: 'Story', poster: 'Poster',
    language: 'Language', genre: 'Genre', country: 'Country',
    age: 'Age rating' };
  // Publish checklist (prototype panel + sticky footer): every
  // required item with its reason, computed live from the same
  // state Publish validates — no second source of truth.
  const missingNow = requiredMissing();
  const processingNow = signal
    && (signal.state === 'processing' || signal.state === 'pending');
  const publishBlockers = [
    ...missingNow.map(k => MISSING_NAMES[k] || k),
    ...(embedBroken ? ['Watch source link is broken']
      : !anySourceReady && !comingSoon && !processingNow
        ? ['Watch source'] : []),
  ];
  const canPublish = !busy && publishBlockers.length === 0;
  const publishChecklist = [
    ['Title', !!f.title.trim()],
    ['Release date', !!f.releaseDate],
    ...(!comingSoon && !isSeries ? [['Runtime', !!f.runtime]] : []),
    ['Story', !!f.story.trim()],
    ['Poster', !!f.poster],
    ['Banner (optional)', !!f.banner],
    ['Language', !!(originalLanguage || langs.length)],
    ['Genre', !!genres.length],
    ['Country', !!f.country],
    ['Age rating', !!f.age],
    ['Trailer (optional)', !!String(f.trailer || '').trim()],
    [comingSoon ? 'Watch source — Upcoming, none needed yet'
      : processingNow ? 'Watch source — processing, publish queues'
      : 'Watch source',
     comingSoon || processingNow || (anySourceReady && !embedBroken)],
  ];

  // One payload for draft autosave + Save draft + Publish, so
  // what auto-saves is exactly what publishes.
  const buildPayload = () => ({
    id: editId || undefined,
    type, animKind: type === 'Animation' ? animKind : undefined, ...f,
    tmdbRating: cleanRating(f.tmdbRating),
    imdbRating: cleanRating(f.imdbRating),
    poster: String(f.poster || '').startsWith('blob:') ? '' : f.poster,
    banner: String(f.banner || '').startsWith('blob:') ? '' : f.banner,
    countryOther: f.country === 'Other' ? countryOther.trim() : undefined,
    tmdbKind: f.tmdbId ? (isSeries ? 'series' : 'movie') : undefined,
    originalLanguage: originalLanguage || undefined,
    languages: langs, genres, dubLanguages: dubs, special, collections, part,
    ott, qualities, rows: rowsOn, manualRows, episodes,
    cast, screenshots: shots.map(s => s.url).filter(u => u && !u.startsWith('blob:')),
    sourceType: isSeries ? (seriesSourceReady ? 'embed' : 'none') : sourceType,
    provider: isSeries ? provider : sourceType === 'embed' ? provider : '',
    own_or_licensed: (sourceType === 'direct' || sourceType === 'remote')
      ? true : undefined,
    source: { ...source, rightsConfirmed: true,
      fileName: sourceType === 'direct' ? (directFile?.name || source.link || '') : undefined,
      fileSize: sourceType === 'direct' ? (directFile?.size || undefined) : undefined,
      link: isSeries
        ? (episodes.find(e => e.link && !/\{[a-z_]+\}/i.test(e.link))?.link || '')
        : sourceType === 'none' ? ''
        : sourceReady ? rawSourceLink
        : /\{[a-z_]+\}/i.test(rawSourceLink) ? '' : rawSourceLink },
    tracks, skip, adult, hero,
    downloadMode,
    downloadQualities: downloadMode === 'auto' ? downloadQualities : [],
    downloads: downloadMode === 'manual'
      ? downloads.filter(d => String(d.link || '').trim()) : [],
  });

  // Draft auto-save (contract at top of file). Debounced by the
  // effect below; force=true for Save & Continue / close.
  const autosaveInFlightRef = useRef(null);
  const autosaveFailAtRef = useRef(0);
  const autosaveDraft = async (force = false) => {
    if (!f.title.trim()) return { ok: false, skipped: true };
    // A published title is never auto-saved as Draft — that
    // would unpublish it. Edits wait for the Publish button.
    if (published) return { ok: false, skipped: true, published: true };
    if (autosaveInFlightRef.current) {
      const prev = await autosaveInFlightRef.current;
      if (!force || !dirtyRef.current) return prev;
    }
    if (!dirtyRef.current && editId && !force)
      return { ok: true, id: editId };
    const counter = dirtyCountRef.current;
    setAutosave('Saving draft…');
    const run = (async () => {
      const payload = buildPayload();
      let r = await apiSend('/admin/titles', 'POST', {
        action: 'draft-autosave', phase, ...payload,
        draft_key: draftKeyRef.current || undefined,
        publish: false, status: 'draft' });
      const processingNow = signal && (signal.state === 'processing'
        || signal.state === 'pending');
      if (!r.ok && [400, 404, 422].includes(r.status) && !processingNow) {
        // Autosave endpoint not there yet — existing draft save.
        // Skipped while processing: re-sending the remote/direct
        // source through the plain save could restart the fetch.
        // TODO(api-contract): draft-autosave must never restart
        // an upload that is already processing.
        r = await apiSend('/admin/titles', 'POST', {
          ...payload, publish: false });
      }
      if (!r.ok) {
        autosaveFailAtRef.current = Date.now();
        setAutosave('Auto-save failed — will retry');
        if (r.status === 401) {
          forgetAuth(); clearDashboardCache();
          window.location.assign('/login');
        }
        return { ok: false, error: r.error };
      }
      const item = r.data?.item || r.data || {};
      const savedId = item.id || r.data?.id || editId || null;
      if (savedId && savedId !== editId) {
        setEditId(savedId);
        try {
          const url = new URL(window.location.href);
          if (!url.searchParams.get('edit')) {
            url.searchParams.set('edit', String(savedId));
            window.history.replaceState(null, '', url);
          }
        } catch { /* refresh still keeps the phase */ }
      }
      if (item.sxId || item.sx_id)
        setF(p => ({ ...p, sxId: item.sxId || item.sx_id || p.sxId }));
      if (dirtyCountRef.current === counter) dirtyRef.current = false;
      setAutosave(`Draft auto-save ✓ ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
      invalidateResources(['titles', 'dashboard']);
      window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
      return { ok: true, id: savedId };
    })();
    autosaveInFlightRef.current = run;
    try { return await run; }
    finally {
      if (autosaveInFlightRef.current === run)
        autosaveInFlightRef.current = null;
    }
  };
  // Debounce: any edit re-arms the timer; save lands ~1.5s after
  // the owner stops typing/tapping. No title = nothing to file.
  useEffect(() => {
    if (!dirtyRef.current || !f.title.trim() || hydrating
        || busyRef.current || published) return undefined;
    // Failed autosave backs off 15s — never a 1.5s retry loop
    // hammering the API (egress) while it is down.
    const wait = Math.max(1500,
      15000 - (Date.now() - autosaveFailAtRef.current));
    const id = setTimeout(() => { autosaveDraft(); }, wait);
    return () => clearTimeout(id);
  });
  // Browser close / tab hide inside the debounce window must
  // not lose the title: flush the draft with a keepalive
  // request the browser finishes after the page is gone.
  // keepalive bodies cap ~64KB — a huge payload (data-URL
  // screenshots) falls back to the title-only draft, which
  // the server merges over the saved row. draft_key makes
  // this + the debounced save one draft, never two.
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current || !f.title.trim() || published
          || hydrating) return;
      const full = { action: 'draft-autosave', phase,
        ...buildPayload(),
        draft_key: draftKeyRef.current || undefined,
        publish: false, status: 'draft' };
      let body = JSON.stringify(full);
      if (body.length > 60000)
        body = JSON.stringify({ action: 'draft-autosave', phase,
          id: editId || undefined, title: f.title, type,
          animKind: type === 'Animation' ? animKind : undefined,
          draft_key: draftKeyRef.current || undefined,
          publish: false, status: 'draft' });
      try {
        fetch(`${API_BASE}/v1/admin/titles`, { method: 'POST',
          credentials: 'include', keepalive: true,
          headers: { 'content-type': 'application/json' }, body })
          .catch(() => {});
      } catch { /* browser gone — debounced save already ran */ }
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  });

  const directStartedRef = useRef('');
  const startDirectUpload = async (titleId, file, uploadId) => {
    const key = `${file.name}|${file.size}|${file.lastModified}`;
    if (directStartedRef.current === key) return null;
    directStartedRef.current = key;
    setSignal({ state: 'processing', stage: 'uploading', progress: 0,
      hasSignal: true, id: titleId, at: Date.now(),
      note: `Direct upload: uploading ${file.name}…` });
    const up = await uploadDirectFile({
      titleId, uploadId, file, dest: source.dest, rightsConfirmed: true,
      season: isSeries ? season : undefined,
      episode: isSeries ? episode : undefined,
      onProgress: (pct, note) => setSignal({
        state: 'processing', stage: 'uploading', progress: pct,
        hasSignal: true, note, id: titleId, at: Date.now() }) });
    const sig = { ...up.signal, id: titleId, at: Date.now() };
    setSignal(sig);
    invalidateResources(['titles', 'dashboard']);
    window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
    if (up.ok && sig.state === 'ready') toast('Upload complete ✓');
    else if (sig.state === 'failed') {
      directStartedRef.current = '';
      toast(`Upload Failed — ${sig.note}`, true);
    } else toast('Uploaded — Processing, Ready when complete.');
    return sig;
  };
  // Picking a file auto-starts: save the draft first if the title is
  // new (that mints the id), then the upload starts by itself
  // and the flow moves to Processing. No licence tick, no Submit.
  const onDirectFile = async file => {
    setDirectFile(file);
    setSourceType('direct');
    setSource(s0 => ({ ...s0, link: file.name, saved: false, error: '' }));
    markDirty();
    if (!f.title.trim()) {
      toast('Add a Title first — then the file uploads automatically', true);
      goPhase(1);
      setTimeout(() => document.getElementById('sxac-title')?.focus(), 60);
      return;
    }
    goPhase(3);
    setSignal({ state: 'pending', stage: 'pending', progress: null,
      hasSignal: true, at: Date.now(),
      note: 'Saving draft, starting upload…' });
    const saved = await autosaveDraft(true);
    const titleId = saved.id || editId;
    if (!saved.ok || !titleId) {
      setSignal({ state: 'failed', stage: 'failed', progress: null,
        hasSignal: true, at: Date.now(),
        note: `Upload not started — draft save failed: ${saved.error || 'try again'}` });
      return;
    }
    // The draft save above raced the file-pick state update;
    // re-mark dirty so the corrected source payload auto-saves.
    markDirty();
    await startDirectUpload(titleId, file);
  };
  // A file picked before the title existed starts itself once
  // Save & Continue has minted the draft id.
  useEffect(() => {
    if (editId && directFile && phase >= 2
        && directStartedRef.current
          !== `${directFile.name}|${directFile.size}|${directFile.lastModified}`
        && f.title.trim()) {
      goPhase(3);
      startDirectUpload(editId, directFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, directFile]);

  // Remote link: Start Upload -> Pending -> Fetching (amber) ->
  // Downloading % → Processing → Ready, live on phase 3.
  const startRemoteUpload = async () => {
    const remoteUrl = (source.link || '').trim();
    if (!/^https?:\/\//i.test(remoteUrl)) {
      setSource(s0 => ({ ...s0,
        error: 'Paste a full http(s) file link first (MP4 / MKV / Drive / Dropbox) — nothing was sent.' }));
      return;
    }
    if (!f.title.trim()) {
      toast('Add a Title first — then Start Upload', true);
      goPhase(1);
      setTimeout(() => document.getElementById('sxac-title')?.focus(), 60);
      return;
    }
    setBunnyBusy(true);
    goPhase(3);
    setSignal({ state: 'pending', stage: 'pending', progress: null,
      hasSignal: true, at: Date.now(),
      note: 'Pending — saving draft, starting Fetching…' });
    const saved = await autosaveDraft(true);
    const titleId = saved.id || editId;
    if (!saved.ok || !titleId) {
      setBunnyBusy(false);
      setSignal({ state: 'failed', stage: 'failed', progress: null,
        hasSignal: true, at: Date.now(),
        note: `Fetching not started — draft save failed: ${saved.error || 'try again'}` });
      return;
    }
    setSignal({ state: 'processing', stage: 'fetching', progress: null,
      hasSignal: false, id: titleId, at: Date.now(),
      note: 'Fetching — the server is downloading the file…' });
    const r = await sendRemoteUpload({
      id: titleId, title: f.title || undefined, remoteUrl,
      dest: source.dest, rightsConfirmed: true,
      season: isSeries ? season : undefined,
      episode: isSeries ? episode : undefined });
    setBunnyBusy(false);
    const sig = { ...r.signal, id: r.signal.id || titleId, at: Date.now() };
    setSignal(sig);
    invalidateResources(['titles', 'dashboard']);
    window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
    if (!r.ok) toast(`Remote upload failed — ${r.error}`, true);
    else if (sig.state === 'ready') toast('Upload complete ✓');
    else if (sig.state === 'failed') toast(`Upload Failed — ${sig.note}`, true);
    else toast('Fetching / Processing — watch it live on this page.');
  };

  // Light poll while Processing: 10s, hidden tab skipped, stops
  // on Ready/Failed or after ~5 minutes (Library keeps the
  // live signal after that). Phase/source changes never reload.
  useEffect(() => {
    const watching = signal?.state === 'processing'
      || signal?.state === 'pending'
      || (phase === 3 && editId
        && (sourceType === 'direct' || sourceType === 'remote')
        && signal?.state !== 'ready' && signal?.state !== 'failed');
    if (!watching || !editId) return undefined;
    let polls = 0;
    const id = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      polls += 1;
      // Upload status is the live truth: stage
      // Pending→Fetching→Downloading %→Encoding→Ready, and
      // Bunny is re-read server-side on each poll.
      const uploadId = signal?.uploadId;
      if (uploadId) {
        const u = await apiGet(
          `/admin/uploads/${encodeURIComponent(uploadId)}/status`);
        if (u && (u.stage || u.item)) {
          const sig = { ...signalOf(u), uploadId,
            stage: u.stage || u.item?.stage || '',
            progress: u.progress ?? u.item?.progress ?? null,
            note: u.item?.note || u.error || '',
            hasSignal: true, id: editId, at: Date.now() };
          if (u.stage === 'ready') sig.state = 'ready';
          else if (u.stage === 'failed') sig.state = 'failed';
          else if (u.stage) sig.state = 'processing';
          setSignal(prev => ({ ...sig,
            note: sig.note || prev?.note || '' }));
          if (sig.state === 'ready') {
            toast('Upload complete ✓');
            if (u.title_status === 'published') {
              setPublished(true); setPublishQueued(false);
            }
          }
          if (sig.state === 'failed')
            toast(`Upload Failed — ${sig.note || 'see Library'}`, true);
          return;
        }
      }
      const d = await apiGet(`/admin/titles/${encodeURIComponent(editId)}`);
      const t = d && (d.item || d);
      if (t) {
        const sig = signalOf(t);
        if (sig.hasSignal) {
          setSignal(prev => ({ ...sig, id: editId, at: Date.now(),
            note: sig.note || prev?.note || '' }));
          if (sig.state === 'ready') toast('Upload complete ✓');
          if (sig.state === 'failed')
            toast(`Upload Failed — ${sig.note || 'see Library'}`, true);
          return;
        }
      }
      if (polls >= 30) {
        clearInterval(id);
        setSignal(prev => (prev ? { ...prev,
          note: 'Still no final signal after 5 minutes — check Library → Draft / Processing for the live status.' } : prev));
      }
    }, 10000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal?.state, signal?.uploadId, editId, phase, sourceType]);

  const doSubmit = async (publish, statusOverride, okMsg) => {
    if (busyRef.current) return { ok: false };
    busyRef.current = true;
    setBusy(true); setPubError('');
    const label = statusOverride === 'upcoming' ? 'Saving as Upcoming'
      : publish ? 'Publishing' : 'Saving draft';
    const started = Date.now();
    setPubState({ label, secs: 0 });
    toast(`${label} “${f.title || 'title'}”…`, false,
      { sticky: true, id: 'publish' });
    const tick = setInterval(() => {
      const secs = Math.round((Date.now() - started) / 1000);
      setPubState({ label, secs });
      if (secs === 15) toast(`${label}… still working (${secs}s) — server is processing, please wait.`, false, { sticky: true, id: 'publish' });
      if (secs === 35) toast(`${label}… taking long (${secs}s). Do not press again — it finishes or errors clearly.`, false, { sticky: true, id: 'publish' });
    }, 1000);
    const finish = () => {
      clearInterval(tick); busyRef.current = false;
      setBusy(false); setPubState(null);
    };
    // Publish while a remote/direct upload is processing
    // queues the publish server-side (live when complete) —
    // the API never restarts the same fetch/upload. Publish
    // with an embed checks the link now: working = Ready
    // directly, broken = Broken (not live).
    const r = await apiSend('/admin/titles', 'POST', {
      ...buildPayload(),
      check_source: publish && !statusOverride
        && (isSeries ? seriesSourceReady
          : sourceType === 'embed' && sourceReady) ? true : undefined,
      publish: statusOverride ? false : publish,
      status: statusOverride || undefined,
    }, { timeoutMs: 90000 });
    if (!r.ok) {
      finish();
      setPubError(`Not saved — ${r.error}`);
      toast(`Not saved — ${r.error}`, true, { id: 'publish' });
      if (r.status === 401) {
        forgetAuth(); clearDashboardCache();
        window.location.assign('/login');
      }
      return { ok: false };
    }
    const savedId = r.data?.item?.id || r.data?.id || editId || null;
    if (savedId && savedId !== editId) setEditId(savedId);
    const item = r.data?.item || {};
    if (item.sxId || item.sx_id)
      setF(p => ({ ...p, sxId: item.sxId || item.sx_id || p.sxId }));
    if (editId && !isSeries && sourceType === 'embed' && sourceReady
        && rawSourceLink !== loadedSourceRef.current) {
      const sr = await apiSend('/admin/titles', 'POST', {
        action: 'save-source', id: editId, check_source: publish,
        provider: sourceType === 'embed' ? provider : '',
        sourceType, link: rawSourceLink, dest: source.dest });
      if (!sr.ok) {
        finish();
        setPubError(`Title saved, but the new watch source was NOT saved — ${sr.error}. Press Publish again to retry the source save.`);
        toast(`New watch source not saved — ${sr.error}`, true, { id: 'publish' });
        return { ok: false };
      }
      loadedSourceRef.current = rawSourceLink;
    }
    const check = r.data?.source_check || null;
    if (check)
      setSourceCheck({ ...check, link: rawSourceLink });
    // Publish demoted by the server (broken embed / no playable
    // source) is NOT Published — say where it actually landed.
    const effStatus = item.effective_status
      || r.data?.effective_status || '';
    const demoted = publish && !statusOverride
      && item.status && item.status !== 'published'
      && item.processing_status !== 'processing';
    const brokenNow = check?.status === 'broken'
      || effStatus === 'broken';
    invalidateResources(['titles', 'discover', 'rows', 'dashboard']);
    try { sessionStorage.removeItem('sx-discover-rows'); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
    dirtyRef.current = false;
    let sig = signalOf(r.data || {});
    if (sig.hasSignal) setSignal({ ...sig, id: savedId, at: Date.now() });
    // Direct file that has not auto-started yet (picked before
    // the title existed): send the bytes now, live %.
    if (sourceType === 'direct' && directFile && savedId
        && directStartedRef.current
          !== `${directFile.name}|${directFile.size}|${directFile.lastModified}`) {
      finish();
      const upSig = await startDirectUpload(
        savedId, directFile, r.data?.upload?.upload_id);
      sig = upSig || sig;
      if (publish && sig.state === 'ready') setPublished(true);
      if (publish && sig.state === 'processing') setPublishQueued(true);
      toast(sig.state === 'ready' ? 'Upload complete ✓' : okMsg,
        sig.state === 'failed', { id: 'publish' });
      return { ok: true, savedId, sig };
    }
    if (!sig.hasSignal && sourceType === 'remote' && source.link.trim()
        && !isSeries) {
      sig = { state: 'processing', stage: 'fetching', progress: null,
        hasSignal: false, id: savedId, at: Date.now(),
        note: 'Fetching — the server is downloading the file…' };
      setSignal(sig);
    }
    finish();
    if (publish && sig.state !== 'processing' && sig.state !== 'failed'
        && !statusOverride && !demoted) setPublished(true);
    if (demoted) setPublished(false);
    if (publish && sig.state === 'processing') setPublishQueued(true);
    toast(sig.state === 'failed'
      ? `Upload Failed — ${sig.note || 'see Processing phase'}`
      : brokenNow
        ? 'Embed link is Broken — title is in Library → Broken, not live. Fix the link/provider and publish again.'
      : demoted
        ? `Not published — saved as ${item.status === 'upcoming' ? 'Upcoming' : 'Draft'} (no playable source yet).`
      : sig.state === 'processing'
        ? 'Processing — Ready when complete.'
        : okMsg,
      sig.state === 'failed' || brokenNow || demoted,
      { id: 'publish' });
    if (brokenNow || demoted)
      setPubError(brokenNow
        ? 'Embed link is Broken — the title is in Library → Broken, not live. Fix the link/provider in Watch Source, then Publish again.'
        : 'Not published — no playable watch source yet, so it stays in Draft.');
    return { ok: true, savedId, sig, demoted, broken: brokenNow };
  };

  // Publish was pressed while processing: the moment the signal
  // turns Ready, publish completes by itself (live, no reload).
  const autoPublishRef = useRef(false);
  useEffect(() => {
    if (signal?.state === 'ready' && publishQueued && !published
        && !busyRef.current && !autoPublishRef.current) {
      autoPublishRef.current = true;
      (async () => {
        const res = await doSubmit(true, undefined, 'Published ✓');
        if (res.ok) { setPublishQueued(false); goPhase(3); }
        autoPublishRef.current = false;
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signal?.state, publishQueued, published]);

  const submit = async publish => {
    if (publish) {
      const m = requiredMissing();
      setMissing(m);
      if (m.length) {
        setPubError(`Cannot publish yet — missing: ${m.map(k => MISSING_NAMES[k] || k).join(', ')}. The fields are highlighted in Content Details.`);
        toast(`Missing: ${m.map(k => MISSING_NAMES[k] || k).join(', ')}`, true);
        goPhase(1);
        setTimeout(() => document.querySelector('.flaginput')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
        return;
      }
      setPubError('');
      if (!anySourceReady && !comingSoon
          && !(signal && signal.state === 'processing')) {
        setMissing(['source']);
        setConfirmNoSource(true);
        return;
      }
      if (comingSoon) {
        const res = await doSubmit(true, 'upcoming',
          'Saved as Upcoming — Coming Soon (no source yet)');
        if (res.ok) goPhase(3);
        return;
      }
    }
    const res = await doSubmit(publish, undefined,
      publish ? 'Published ✓' : 'Draft saved');
    if (!res.ok) return;
    if (res.broken || res.demoted) { goPhase(2); return; }
    if (res.sig && (res.sig.state === 'processing'
        || res.sig.state === 'failed')) goPhase(3);
    else if (publish) goPhase(3);
  };

  const warnTitle = () => {
    setMissing(['title']);
    toast('No title — add a Title to save', true);
    goPhase(1);
    setTimeout(() => {
      const el = document.getElementById('sxac-title');
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }, 60);
  };
  const saveContinue = async () => {
    if (!f.title.trim()) { warnTitle(); return; }
    setMissing([]);
    if (published) { goPhase(2); return; }
    const saved = await autosaveDraft(true);
    if (!saved.ok) {
      setPubError(`Draft save failed — ${saved.error || 'try again'}. Fix it, then press Save & Continue again.`);
      return;
    }
    setPubError('');
    goPhase(2);
  };
  const saveDraftStay = async () => {
    if (!f.title.trim()) { warnTitle(); return; }
    if (published) {
      toast('Already Published — changes go live on Publish, it will not move to Draft');
      return;
    }
    const saved = await autosaveDraft(true);
    if (saved.ok) toast('Saved to Draft — it stays in Draft if you close');
    else toast(`Draft save failed — ${saved.error}`, true);
  };

  // Close ✕: flush the draft first, then say exactly where the
  // title is filed — Draft / Processing / Published.
  const onClose = async () => {
    setCloseNote('');
    if (dirtyRef.current && f.title.trim() && published) {
      setCloseNote('Latest changes are not Published yet — closing discards them; the current Published version stays live.');
    } else if (dirtyRef.current && f.title.trim()) {
      const saved = await autosaveDraft(true);
      if (!saved.ok)
        setCloseNote(`Latest change not saved — ${saved.error}. Stay here and try again.`);
    }
    setCloseOpen(true);
  };
  const closeHeading = !f.title.trim() && !editId
    ? 'Nothing saved'
    : dest === 'published' ? 'Published'
    : dest === 'processing' ? 'In Processing'
    : dest === 'broken' ? 'Broken'
    : 'Saved to Draft';
  const closeBody = !f.title.trim() && !editId
    ? 'No title was given, so nothing was saved. It will not be in the Library.'
    : dest === 'published'
      ? `“${f.title}” is Published — live on the website. It stays Published if you close.`
      : dest === 'processing' && signal?.state === 'failed'
        ? `“${f.title}” failed Processing and is in Library → Draft / Processing — reason: ${signal.note || 'not given by the server'}. It stays there if you close.`
      : dest === 'broken'
        ? `“${f.title}” has a broken embed link — it is in Library → Broken, not live and not in Draft. Fix the link/provider to make it Ready.`
      : dest === 'processing'
        ? `“${f.title}” is in Processing${publishQueued ? ' — Publish is queued, it goes live when complete' : ''}. Processing continues if you close; find it in Library → Draft / Processing.`
        : `“${f.title}” is auto-saved in Draft. It stays in Draft if you close or close the browser — reopen it from the Library Draft tab.`;

  const createRow = async name => {
    setCustomRows(rows => [...new Set([...rows, name])]);
    setManualRows(rows => [...new Set([...rows, name])]);
    markDirty();
    // TODO(api-contract): POST /v1/admin/rows
    // {action:'new-row', name, type} -> {ok, item:{name}}.
    // Until it exists the row still rides in the title payload
    // (rows + manualRows), so the title files under it either way.
    const r = await apiSend('/admin/rows', 'POST',
      { action: 'new-row', name, type });
    if (r.ok) {
      invalidateResources(['rows']);
      toast(`Row created — “${name}”`);
    } else {
      toast(`Row added — “${name}” will save with the title`);
    }
  };

  // Original language is also an audio language — picking it
  // ticks it in the audio box too (still untickable there).
  const setOriginal = v => {
    markDirty();
    setOriginalLanguage(v);
    if (v && !langs.includes(v)) setLangs([v, ...langs]);
  };
  const flag = k => missing.includes(k);
  const field = (label, k, child) => {
    const req = / \*$/.test(label);
    return (
      <div className="field"><span>{req ? label.slice(0, -2) : label}
        {req ? <span className="reqstar" aria-hidden="true">*</span> : null}
        {k && flag(k) ? <span className="warnmark">Required</span> : null}</span>{child}</div>
    );
  };
  const addSeason = () => {
    markDirty();
    const next = episodes.reduce((m, e) => Math.max(m, e.season || 0), 0) + 1;
    setEpisodes([...episodes, { season: next, episode: 1, status: 'no-source', autoAdd: true }]);
    setSeason(next); setEpisode(1);
  };
  const removeSeason = s => {
    markDirty();
    setEpisodes(episodes.filter(e => e.season !== s));
    setEpAuto({ state: 'pending',
      msg: `Season ${s} removed — the removal saves on Draft auto-save / Publish.` });
    toast(`Season ${s} removed`);
  };
  const probe = async link => {
    const r = await apiSend('/admin/titles/probe', 'POST', { link });
    if (!r.ok) return `Check failed — ${r.error}`;
    const d = r.data || {};
    return `${d.container || 'Unknown container'}${d.quality ? ` · ${d.quality}` : ''}${d.container === 'MKV' ? ' · iPhone cannot play MKV' : ''}`;
  };

  // Prototype right panel (phase 1): live preview + publish
  // checklist + actions, sticky beside the form. Publish is
  // the only gradient primary here; Save draft / Save &
  // Continue stay secondary. Publish is disabled with the
  // reasons listed until the checklist passes (processing and
  // Upcoming keep their existing publish paths).
  const publishReasons = publishBlockers.length
    ? `Still needed: ${publishBlockers.join(', ')}`
    : processingNow
      ? 'Processing — Publish now and it goes live when complete.'
      : comingSoon
        ? 'Future release, no source — Publish saves it as Upcoming (Coming Soon).'
        : readyGate ? 'Ready to publish ✓'
        : 'Checklist complete — Publish to go live.';
  const panelStatus = published ? ['Published ✓', 'pub']
    : dest === 'processing' ? ['Processing', 'proc']
    : dest === 'broken' ? ['Broken', 'bad']
    : comingSoon ? ['Upcoming', 'warn']
    : readyGate ? ['Ready to publish', 'pub']
    : ['Draft — not ready', 'warn'];
  const previewMeta = [
    f.releaseDate ? String(f.releaseDate).slice(0, 4) : '',
    typeLabel,
    f.runtime ? `${f.runtime} min` : '',
    f.age || '',
    f.tmdbRating ? `TMDB ${f.tmdbRating}` : '',
    f.imdbRating ? `IMDb ${f.imdbRating}` : '',
  ].filter(Boolean).join(' · ');
  const sidePanel = (
    <aside className="sxproto-ac-side" aria-label="Live preview and publish checklist">
      <div className="card sxproto-ac-panel">
        <div className="sxproto-ac-preview">
          {f.banner
            ? <img className="sxproto-ac-banner" src={f.banner} alt="" />
            : <span className="sxproto-ac-banner sxproto-ac-noart" aria-hidden="true" />}
          <div className="sxproto-ac-pvhead">
            {f.poster
              ? <img className="sxproto-ac-poster" src={f.poster} alt="" />
              : <span className="sxproto-ac-poster sxproto-ac-noart" aria-hidden="true" />}
            <div className="sxproto-ac-pvtitle">
              <b>{f.title || 'Untitled'}</b>
              <small>{previewMeta || 'Details appear here as you type'}</small>
              <span className={`sxproto-ac-pill ${panelStatus[1]}`}>
                {panelStatus[0]}</span>
            </div>
          </div>
          {genres.length ? (
            <div className="sxproto-ac-chips">
              {genres.slice(0, 5).map(g => <span key={g}>{g}</span>)}
            </div>) : null}
          {f.story ? <p className="sxproto-ac-story">{f.story}</p> : null}
          {rowsOn.length ? (
            <div className="sxproto-ac-chips">
              {rowsOn.slice(0, 4).map(r => (
                <span key={r} className="row">{r}</span>))}
            </div>) : null}
          {(hero || adult) ? (
            <div className="sxproto-ac-chips">
              {hero ? <span>Show in hero</span> : null}
              {adult ? <span>Adult — hidden</span> : null}
            </div>) : null}
        </div>
        <h3 className="sxproto-ac-checkhead">Publish checklist</h3>
        <ul className="sxproto-ac-checklist">
          {publishChecklist.map(([label, ok]) => (
            <li key={label} className={ok ? 'ok' : 'todo'}>
              <span aria-hidden="true">{ok ? '✓' : '○'}</span>{label}
            </li>
          ))}
        </ul>
        <div className="sxproto-ac-actions">
          <button type="button" className="btn bn" disabled={busy}
            onClick={saveDraftStay}>Save draft</button>
          <button type="button" className="btn bn" disabled={busy}
            onClick={saveContinue}>Save &amp; Continue ›</button>
          <button type="button" className="btn primary bn"
            disabled={!canPublish} aria-busy={busy}
            aria-describedby="sxproto-ac-reasons"
            title={canPublish ? undefined : publishReasons}
            onClick={() => submit(true)}>
            {busy ? <span className="spin" /> : null}
            {busy && pubState ? `${pubState.label}… ${pubState.secs}s`
              : published ? 'Publish again'
              : comingSoon ? 'Save as Upcoming' : 'Publish'}
          </button>
        </div>
        <p className="sxproto-ac-reasons" id="sxproto-ac-reasons"
          role={publishBlockers.length ? 'note' : undefined}>
          {publishReasons}</p>
        <p className="sxproto-ac-autosave">
          <b>Draft auto-save</b> is on.{autosave ? ` ${autosave}` : ''}</p>
      </div>
    </aside>
  );

  return (
    <AdminShell active="add-content" title="Add Content" hideHead wide>
      <PhaseStepper phase={phase} maxPhase={maxPhase} goPhase={goPhase}
        dest={dest} onClose={onClose}
        autosave={published ? 'Changes go live on Publish' : autosave} />
      {pubError ? (
        <div className="pp-note red" role="alert" style={{ marginBottom: 14 }}>
          <span>{pubError}</span>
          <button type="button" className="btn sm" style={{ marginLeft: 'auto' }}
            onClick={() => setPubError('')}>Dismiss</button>
        </div>) : null}
      {editError ? (
        <div className="pp-note red" role="alert" style={{ marginBottom: 14 }}>
          <span>{editError}</span>
          <button type="button" className="btn sm" style={{ marginLeft: 10 }}
            onClick={() => { setHydrating(true); setRetryKey(k => k + 1); }}>Retry</button>
        </div>
      ) : null}

      {phase === 1 ? (
        <div className="sxproto-ac-layout">
        <div className="sxproto-ac-main">
          <SearchCard type={type} switchType={switchType}
            animKind={animKind} switchAnimKind={switchAnimKind}
            query={query} setQuery={setQuery} year={year} setYear={setYear}
            runSearch={runSearch} suggest={suggest}
            applyResult={applyResult} detect={detect} />
          {hydrating && !f.title ? (
            <div className="card" aria-busy="true">
              <Skeleton variant="form" rows={6}
                label="Loading title details — the form fills in one go…" />
            </div>
          ) : (
            <div className="sxac-grid sxac-g-details">
              <div className="sxac-col">
                <DetailsCard f={f} set={set} flag={flag} field={field}
                  isSeries={isSeries}
                  countryOther={countryOther}
                  setCountryOther={wrap(setCountryOther)}
                  tmdbKind={tmdbKind}
                  originalLanguage={originalLanguage}
                  setOriginalLanguage={setOriginal}
                  langs={langs} setLangs={wrap(setLangs)}
                  genres={genres} setGenres={wrap(setGenres)}
                  dubs={dubs} setDubs={wrap(setDubs)}
                  special={special} setSpecial={wrap(setSpecial)}
                  collections={collections}
                  setCollections={wrap(setCollections)}
                  part={part} setPart={wrap(setPart)}
                  ott={ott} setOtt={wrap(setOtt)}
                  qualities={qualities} setQualities={wrap(setQualities)}
                  auto={auto} autoRows={autoRows} cast={cast}
                  shots={shots} setShots={wrap(setShots)}
                  shotLink={shotLink} setShotLink={setShotLink}
                  hero={hero} setHero={setHero}
                  adult={adult} setAdult={setAdult}
                  autoRowsList={autoRowsList}
                  manualRows={manualRows}
                  setManualRows={wrap(setManualRows)} />
              </div>
              <div className="sxac-col">
                <PosterCard f={f} set={set} flag={flag} />
                <RowsCard type={type} autoRowsList={autoRowsList}
                  manualRows={manualRows}
                  setManualRows={wrap(setManualRows)}
                  customRows={customRows} onCreateRow={createRow} />
              </div>
            </div>
          )}
          {hydrating && f.title ? (
            <div className="pp-note blue" style={{ marginTop: 12 }}>
              <span className="spin" /><span>Loading full details…</span>
            </div>
          ) : null}
        </div>
        {sidePanel}
        </div>
      ) : null}

      {phase === 2 ? (
        <>
          <PhaseSummary f={f} typeLabel={typeLabel} dest={dest} />
          <div className={`sxac-grid sxac-g-source${isSeries ? '' : ' movie'}`}>
            {isSeries ? (
              <div className="sxac-col sxac-epcol">
                <EpisodesCard episodes={episodes} addSeason={addSeason}
                  removeSeason={removeSeason} epAuto={epAuto}
                  provider={provider} providers={providers}
                  season={season} setSeason={setSeason}
                  episode={episode} setEpisode={setEpisode}
                  onApplySeasons={applySeasons} />
              </div>
            ) : null}
            <div className="sxac-col sxac-fixedcol">
              <WatchSourceCard flag={flag} f={f} isSeries={isSeries}
                season={season} episode={episode}
                sourceType={sourceType}
                setSourceType={wrap(setSourceType)}
                providers={providers} provider={provider}
                pickProvider={pickProvider} embedPreview={embedPreview}
                source={source} setSource={wrap(setSource)}
                sourceReady={anySourceReady}
                episodeLink={episodeLink} onEpisodeLink={onEpisodeLink}
                wholeSeason={wholeSeason} setWholeSeason={setWholeSeason}
                onAddEmbed={onAddEmbed} epAuto={epAuto}
                addedSources={addedSources} onRemoveSource={removeSource}
                onRetryRemote={startRemoteUpload} bunnyBusy={bunnyBusy}
                sendRemote={startRemoteUpload} directFile={directFile}
                onDirectFile={onDirectFile}
                checkResult={checkResult} setCheckResult={setCheckResult}
                sourceCheck={sourceCheck}
                probe={probe} />
            </div>
            <div className="sxac-col sxac-fixedcol">
              <MediaDownloadCard f={f} />
              <TrackManagerCard f={f} tracks={tracks}
                setTracks={wrap(setTracks)} editId={editId}
                hasR2Source={!!editId && sourceReady
                  && ((sourceType === 'direct' || sourceType === 'remote')
                    && source.dest === 'r2')} />
              <SkipMarkerCard f={f} skip={skip} setSkip={wrap(setSkip)} />
            </div>
          </div>
          <div className="sxac-actionbar">
            <button type="button" className="btn bn"
              onClick={() => goPhase(1)}>‹ Back</button>
            <p className="hint bn">{published
              ? <b>Published ✓</b>
              : dest === 'processing'
                ? <>Processing — <b>Publish</b> now and it stays in
                    <b> Processing</b> until complete, then goes live.</>
                : publishBlockers.length
                  ? <>{publishReasons} — or leave it in
                      <b> Draft</b>.</>
                  : readyGate
                    ? <><b>Ready to publish</b> — Publish to go live.
                        Close without publishing and it stays in
                        <b> Draft</b>.</>
                    : <>{publishReasons}</>}
              {busy && pubState
                ? ` ${pubState.label}… ${pubState.secs}s` : ''}</p>
            <button type="button" className="btn bn" disabled={busy}
              onClick={saveDraftStay}>Save draft</button>
            {dest === 'processing' ? (
              <button type="button" className="btn bn"
                onClick={() => goPhase(3)}>View Processing</button>
            ) : null}
            <button type="button" className="btn primary bn"
              disabled={!canPublish}
              aria-busy={busy} title={canPublish ? undefined : publishReasons}
              onClick={() => submit(true)}>
              {busy ? <span className="spin" /> : null}
              {busy && pubState ? `${pubState.label}… ${pubState.secs}s`
                : published ? 'Publish again'
                : comingSoon ? 'Save as Upcoming' : 'Publish'}
            </button>
          </div>
        </>
      ) : null}

      {phase === 3 ? (
        <>
          <PhaseSummary f={f} typeLabel={typeLabel} dest={dest}
            note={dest === 'processing' ? 'Processing' : undefined} />
          <ProcessingPhase f={f} sourceType={sourceType} source={source}
            signal={signal} sourceCheck={sourceCheck}
            publishQueued={publishQueued}
            published={published} dest={dest}
            publishReady={readyGate} publishBlockers={publishBlockers}
            onRetry={startRemoteUpload} retryBusy={bunnyBusy} />
          <div className="sxac-actionbar">
            <button type="button" className="btn bn"
              onClick={() => goPhase(2)}>‹ Watch Source</button>
            <p className="hint bn">{published
              ? <b>Published ✓ — live on the website.</b>
              : publishReasons}</p>
            <button type="button" className="btn bn"
              onClick={() => router.push(dest === 'processing'
                ? '/library/processing' : '/library')}>
              View in Library</button>
            <button type="button" className="btn bn" disabled={busy}
              onClick={saveDraftStay}>Save draft</button>
            <button type="button" className="btn primary bn"
              disabled={!canPublish} aria-busy={busy}
              title={canPublish ? undefined : publishReasons}
              onClick={() => submit(true)}>
              {busy ? <span className="spin" /> : null}
              {busy && pubState ? `${pubState.label}… ${pubState.secs}s`
                : published ? 'Publish again'
                : comingSoon ? 'Save as Upcoming' : 'Publish now'}
            </button>
          </div>
        </>
      ) : null}

      {phase === 3 ? (
        <div style={{ marginTop: 14 }}>
          <StreamxIdCard f={f} type={type} />
        </div>
      ) : null}

      {confirmNoSource ? (
        <Confirm title="No watch source" confirmLabel="Save as Draft"
          body={isSeries
            ? 'No episode has a watch source yet, so this series cannot publish as playable. Save it as Draft instead, or cancel and tick a season + provider in Media & Watch Source. (A future release date would save as Upcoming / Coming Soon.)'
            : sourceType === 'embed' && provider && !sourceReady
            ? `Provider "${provider}" is selected but no embed link was built yet (missing template or TMDB/IMDb ID), so publishing now would drop the source. Save as Draft instead, or cancel and fix the link in Watch Source.`
            : 'This title has no watch source yet, so it cannot publish as playable. Save it as Draft instead, or cancel and add a source. (A future release date would save as Upcoming / Coming Soon.)'}
          onCancel={() => setConfirmNoSource(false)}
          onConfirm={async () => {
            setConfirmNoSource(false);
            await saveDraftStay();
          }} />
      ) : null}
      {closeOpen ? (
        <Modal title={closeHeading} onClose={() => setCloseOpen(false)}
          foot={<>
            <button type="button" className="btn primary bn"
              onClick={() => router.push(dest === 'processing'
                ? '/library/processing'
                : dest === 'broken' ? '/library/broken' : '/library')}>
              View in Library</button>
            <button type="button" className="btn bn"
              onClick={() => setCloseOpen(false)}>Stay here</button>
          </>}>
          <p className="bn" style={{ color: 'var(--muted)', lineHeight: 1.6 }}>
            {closeBody}</p>
          {closeNote ? (
            <div className="sxac-warn bn" role="alert"
              style={{ marginTop: 12 }}><span>{closeNote}</span></div>
          ) : null}
          {autosave ? (
            <p className="small faint bn" style={{ marginTop: 10 }}>{autosave}</p>
          ) : null}
        </Modal>
      ) : null}
    </AdminShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={
      <Skeleton variant="form" rows={6} label="Loading…" />}>
      <AddContent />
    </Suspense>
  );
}
