'use client';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { recordWatch } from '@/lib/personal';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiGet, apiGetStatus, apiSend, itemsOf } from '@/lib/api';
import { toast } from '@/lib/utils/events';
import { DetailSkeleton, EmptyState, Icon, Modal } from '@/components/ui';
import { artStyle, tmdbSrcSet } from '@/lib/utils/art';
import { Card } from '@/components/catalog/Card';

/* Player (26KB source: hls controls, subtitles, gestures) loads
   as its own chunk on first Play instead of riding in every
   detail-popup bundle. React.lazy, not next/dynamic: measured
   under Turbopack, next/dynamic preloads its chunk in the
   page's initial <script> tags, so nothing is saved. */
const Player = lazy(
  () => import('@/components/player/Player')
    .then((m) => ({ default: m.Player })),
);
/* Warm the Player chunk before the click (detail open / Play
   hover): the first episode click used to wait for the chunk
   AND the play API with no feedback, so it looked dead and
   needed a second click. */
let playerChunkWarmed = false;
function warmPlayerChunk() {
  if (playerChunkWarmed || typeof window === 'undefined') return;
  playerChunkWarmed = true;
  import('@/components/player/Player').catch(() => {
    playerChunkWarmed = false;
  });
}
/* One episode-ready truth for the list, the count and Play:
   a real source flag or Ready status, aired, title released. */
function episodeReady(ep, title) {
  return (ep.status === 'ready' || ep.ready === true
      || ep.has_source === true)
    && !isFutureRelease(ep.air_date || ep.airDate || ep.release_date)
    && !title?.unreleased;
}
function firstPlayableEpisode(title) {
  return [...(title?.episodes || [])]
    .filter((ep) => episodeReady(ep, title))
    .sort((a, b) => (Number(a.season) || 1) - (Number(b.season) || 1)
      || (Number(a.episode ?? a.number) || 0)
        - (Number(b.episode ?? b.number) || 0))[0] || null;
}
import {
  episodeName, isFutureRelease, normList, normTitle,
  truncateWords, typeLabel,
} from '@/lib/utils/title';
import { peekDetail, peekSeed, storeDetailPayload } from './detail-cache';
import { safeCtaUrl } from '@/lib/utils/safe-url';
import { tmdbSized } from '@/lib/utils/art';
import { ottStyle } from '@/lib/utils/ott';

function buildTitle(data) {
  const raw = data ? data.title : null;
  /* Manual Adult titles are hidden everywhere (v1.0.26, no user
     gate): the detail page refuses one outright, exactly like
     a removed title. */
  if (!raw || raw.adult === true) return null;
  return normTitle({
    ...raw,
    episodes: data.episodes || raw.episodes || [],
    cast_members: (data.cast && data.cast.length ? data.cast : raw.cast_members) || [],
    screenshots: (data.screenshots && data.screenshots.length
      ? data.screenshots : raw.screenshots) || [],
    trailer_url: raw.trailer_url || data.trailer_url || data.trailer || null,
    /* Download system is OFF for now (owner v1.0.30): the detail
       page shows no Download option at all, whatever download
       rows the payload still carries. */
    has_source: typeof data.has_source === 'boolean' ? data.has_source
      : raw.has_source,
  });
}

export default function TitleView({ id }) {
  const router = useRouter();
  /* Full detail PAGE (owner v1.0.29): a poster/card click lands
     here as its own page — no popup/modal over the catalog.
     Back returns to the previous page (browser/Next restores
     its scroll place as far as the cached catalog allows); a
     direct visit with no history goes Home. The page itself
     scrolls normally — no scroll lock, no Escape-to-close. */
  const goBack = useCallback(() => {
    if (window.history.length > 1) router.back();
    else router.push('/');
  }, [router]);
  /* Instant page: a prefetched full payload (module/session cache)
     or the clicked card's seed paints the complete page on the
     first frame; the network refresh then fills/updates silently
     inside it. No loading -> title -> popup steps. */
  /* Hydration-safe (v1.0.31 React console error): the server and
     the first client render both show the detail skeleton; the
     prefetched payload / clicked-card seed paints in the mount
     effect below, a frame later, with no hydration mismatch. */
  const [state, setState] = useState(
    { loaded: false, title: null, status: 0, partial: false });
  const [related, setRelated] = useState([]);
  const [seasonSel, setSeasonSel] = useState(null);
  const [synOpen, setSynOpen] = useState(false);
  /* Ad slots: real placement creatives from ads-config only,
     locked once per mount. No premium/coin/guest-window gate
     (no accounts) and no house 'Subscribe' creative. */
  const [adPlacements, setAdPlacements] = useState(null);
  const [player, setPlayer] = useState(null); // {source, episode}
  const [playBusy, setPlayBusy] = useState(null); // 'title' | episode id
  const playBusyRef = useRef(false);
  const [loadTick, setLoadTick] = useState(0); // manual detail retry
  const [popup, setPopup] = useState(null); // 'trailer' only — download is off
  const [copied, setCopied] = useState(false);
  const autoPlayed = useRef(false);

  useEffect(() => {
    let live = true;
    /* Instant paint from the prefetch/seed cache (post-mount). */
    const cachedNow = peekDetail(id);
    const cachedTitle = cachedNow ? buildTitle(cachedNow.data) : null;
    if (cachedTitle) {
      setState({ loaded: true, title: cachedTitle, status: 200, partial: false });
      setRelated((normList(cachedNow.data, ['related']) || [])
        .filter((x) => x.id !== cachedTitle.id
          && x.isAnim === cachedTitle.isAnim && x.adult !== true).slice(0, 6));
    } else {
      const seed = peekSeed(id);
      if (seed && seed.adult !== true) {
        setState({ loaded: true, title: seed, status: 200, partial: true });
      }
    }
    // Ad placements load in parallel from the first frame.
    (async () => {
      const adsCfg = await apiGet('/public/ads-config');
      if (!live) return;
      setAdPlacements(itemsOf(adsCfg, ['placements']) || []);
    })();
    (async () => {
      /* v1.0.40: a fresh prefetched copy paints instantly but
         never skips the network — always revalidate behind it,
         so a title deleted/trashed in admin 404s here instead
         of living on from cache. Failures keep the paint. */
      /* Detail first load (owner v1.0.15: প্রথম load-এ couldn't
         load): a cold/slow API (network, timeout, 5xx) retries
         with backoff before any error state — the skeleton stays
         up meanwhile. 404 is final (removed title), never retried.
         A seed/cached page stays on screen through every retry. */
      let r = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt > 0) {
          await new Promise((res) => { setTimeout(res, attempt * 900); });
          if (!live) return;
        }
        r = await apiGetStatus(`/public/title/${encodeURIComponent(id)}`,
          { force: true });
        if (!live) return;
        if (buildTitle(r.data) || r.status === 404
          || (r.status >= 400 && r.status < 500)) break;
      }
      if (!live || !r) return;
      const t = buildTitle(r.data);
      if (t) {
        storeDetailPayload(id, r.data);
        setState({ loaded: true, title: t, status: r.status, partial: false });
        setRelated((normList(r.data, ['related']) || [])
          .filter((x) => x.id !== t.id && x.isAnim === t.isAnim && x.adult !== true).slice(0, 6));
      } else {
        // Keep a seed/cached page on screen if the refresh fails
        // (network/5xx); only a cold visit shows the error state.
        // A 404 is different: the title was trashed/removed after
        // the seed was cached, so the seed must not keep it alive
        // in public — drop it and show Title not found.
        const adultHidden = r.data?.title?.adult === true;
        setState((s) => (s.title && r.status !== 404 && !adultHidden
          ? { ...s, partial: false }
          : { loaded: true, title: null,
              status: adultHidden ? 404 : r.status, partial: false }));
      }
    })();
    return () => { live = false; };
  }, [id, loadTick]);

  const play = useCallback(async (episode = null) => {
    const t = state.title;
    if (!t || playBusyRef.current) return; // double click = one load
    if (t.status === 'broken') {
      // Broken is not Coming Soon (owner finding v1.0.10).
      toast('This title is temporarily unavailable. Please try again later.'); return;
    }
    if (t.status === 'upcoming' || t.unreleased) {
      toast(`Upcoming${t.release ? ` — releases ${t.release}` : ''}. Not playable yet.`); return;
    }
    if (t.hasSource === false) {
      toast('Coming soon — no playable source yet for this title. Please check back later.');
      return;
    }
    if (t.status !== 'ready') { toast('Coming soon — still processing, ready soon.'); return; }
    /* Series Play (no episode picked) plays the FIRST playable
       episode — sending episode_id:null used to answer
       "no playable source" while episodes sat Ready. The API
       does the same fallback for poster/?play=1 entry. */
    const target = episode
      || (t.isSeries ? firstPlayableEpisode(t) : null);
    playBusyRef.current = true;
    setPlayBusy(target?.id || 'title');
    warmPlayerChunk();
    try {
      // POST /v1/public/play/:titleId {episode_id} — only endpoint with source URLs.
      const r = await apiSend(`/public/play/${encodeURIComponent(id)}`, 'POST', {
        episode_id: target?.id ?? null,
      });
      const source = r.ok && r.data ? r.data.source : null;
      if (!source || !(source.url || source.embed_url || source.stream_url)) {
        toast(r.status === 404
          ? 'Coming soon — no playable source yet for this title. Please check back later.'
          : r.error || 'Playback is unavailable right now. Please try again.');
        return;
      }
      /* Browser personal rows: a successful Play is the watch
         signal (embed cannot report progress). */
      recordWatch(t);
      setPlayer({ source,
        episode: target || r.data.episode || null });
    } finally {
      playBusyRef.current = false;
      setPlayBusy(null);
    }
  }, [state.title, id]);

  /* Detail page open = page title is the title's name; leaving
     (unmount) restores whatever the previous page had (owner
     v1.0.18). The previous title is captured once per mount. */
  const prevDocTitleRef = useRef(null);
  useEffect(() => {
    if (prevDocTitleRef.current === null) {
      prevDocTitleRef.current = document.title;
    }
    const name = state.title?.title;
    if (name) {
      document.title = `${name}${state.title.year ? ` (${state.title.year})` : ''} · STREAMX`;
    }
  }, [state.title]);
  useEffect(() => () => {
    if (prevDocTitleRef.current !== null) {
      document.title = prevDocTitleRef.current;
    }
  }, []);

  useEffect(() => {
    if (state.title?.playable) {
      const idle = window.requestIdleCallback
        ? window.requestIdleCallback(warmPlayerChunk, { timeout: 1500 })
        : window.setTimeout(warmPlayerChunk, 600);
      return () => {
        if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
        else window.clearTimeout(idle);
      };
    }
    return undefined;
  }, [state.title?.playable]);

  useEffect(() => {
    const t = state.title;
    if (t && t.canonicalPath && window.location.pathname !== t.canonicalPath) {
      window.history.replaceState(null, '',
        `${t.canonicalPath}${window.location.search}${window.location.hash}`);
    }
  }, [state.title]);

  useEffect(() => {
    /* Poster Play must really play: a seed (partial) title may
       not know has_source yet — firing then toasted Coming
       Soon and never retried when the full payload landed.
       Wait for the full title, then play exactly once. */
    if (state.title && !state.partial
      && new URLSearchParams(window.location.search).get('play') === '1'
      && !autoPlayed.current) {
      autoPlayed.current = true;
      play(null);
    }
  }, [state.title, state.partial, play]);

  if (!state.loaded) return <DetailSkeleton />;
  const t = state.title;
  if (!t) {
    return (
      <div className="page">
        <EmptyState
          title={state.status === 404 ? 'Title not found' : 'This title is unavailable'}
          body={state.status === 404
            ? 'The link may be wrong, or the title was removed from STREAMX.'
            : 'We could not load this title right now. Please try again in a moment.'}>
          {state.status !== 404 && (
            <button type="button" className="btn btn-brand"
              onClick={() => {
                setState({ loaded: false, title: null, status: 0, partial: false });
                setLoadTick((n) => n + 1);
              }}>
              Try Again
            </button>
          )}
          <Link className="btn btn-brand" href="/">Back to Home</Link>
          <Link className="btn btn-ghost" href="/search">Search Titles</Link>
        </EmptyState>
      </div>
    );
  }

  const upcoming = t.status === 'upcoming' || t.unreleased;
  const broken = t.status === 'broken';
  const noSource = t.status === 'ready' && t.hasSource === false;
  const ready = t.playable;
  const seasons = [...new Set(t.episodes.map((e) => Number(e.season) || 1))]
    .sort((a, b) => a - b);
  const directors = t.cast
    .filter((c) => /director/i.test(String(c.role || '')))
    .map((c) => c.name);
  const readyEpisodes = t.episodes.filter((e) => episodeReady(e, t)).length;
  const shareUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${t.canonicalPath}`
    : `https://mystreamx.site${t.canonicalPath}`;

  function remind() {
    toast('Reminders are not available yet — check back when this title lands.');
  }
  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
      toast('Share link copied — poster and details travel with it.');
    } catch {
      toast('Copy did not work here — copy this link: ' + shareUrl);
    }
  }
  /* Share button acts directly (no share popup): the device
     share sheet when Web Share exists, otherwise copy the
     canonical link and show Copied feedback on the button. */
  async function shareTitle() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${t.title}${t.year ? ` (${t.year})` : ''} · STREAMX`,
          text: `${t.title} — Watch on STREAMX`, url: shareUrl,
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // user cancelled
      }
    }
    copyShare();
  }
  /* Owner v1.0.35: Play stays the one big button; Trailer and
     Share are small circle icon buttons with NO text label
     (aria-label + title tooltip carry the name), so the row
     fits one line on mobile and aligns cleanly on PC. Share
     still creates/copies the canonical link (device share
     sheet first); copied feedback is the circle lighting up
     + toast, no text swap widening the row. A future Download
     icon can join as another circle in this row. */
  const shareBtn = (
    <button type="button"
      className={`detail-circle-btn detail-share${copied ? ' copied' : ''}`}
      aria-label={copied ? 'Share link copied' : 'Share'}
      title={copied ? 'Link copied' : 'Share'} onClick={shareTitle}>
      <Icon name="share" size={19} />
    </button>
  );
  const trailerBtn = t.trailer ? (
    <button type="button" className="detail-circle-btn detail-trailer"
      aria-label="Watch trailer" title="Trailer"
      onClick={() => setPopup('trailer')}>
      <Icon name="film" size={20} />
    </button>
  ) : null;

  /* Leaderboard ad slots bracketing Screenshots: shown only
     when ads-config sends a real, enabled placement creative.
     No account/premium gate and no house Subscribe creative —
     no creative, no slot, no reserved space. */
  const adSlot = (slug) => {
    if (!adPlacements) return null;
    const cfg = adPlacements.find((a) => a && a.slug === slug);
    if (!cfg || cfg.enabled === false) return null;
    const title = cfg.title || cfg.headline || null;
    const body = cfg.body || cfg.text || null;
    if (!title && !body) return null;
    const ctaUrl = safeCtaUrl(cfg.cta_url);
    return (
      <div className="leaderboard-ad" role="complementary" aria-label="Advertisement">
        <div>
          <span className="ad-label">Ad</span>
          {title && <b>{title}</b>}
          {body && <span>{body}</span>}
        </div>
        <span className="sp" />
        {ctaUrl && (
          <a className="btn btn-ghost ann-btn" href={ctaUrl}
            {...(/^https?:/.test(ctaUrl) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {cfg.cta_label || 'Learn More'}
          </a>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Full detail page (owner v1.0.36): backdrop CLEAN — image
          + shade + Back only, no title/buttons on it (Back never
          collides with the title). Title/meta/Play/Trailer/Share
          live inside the one border group, attached beside the
          poster with overview/details/cast/screenshots. */}
      <article className="detail detail-page" aria-label={t.title}>
        <div className="detail-hero" style={artStyle(t.id || t.title)}>
          {t.backdrop || t.poster
            ? <img className="bg" src={t.backdrop || t.poster} alt=""
                srcSet={tmdbSrcSet(t.backdrop || t.poster, [780, 1280])}
                sizes="100vw"
                width={1280} height={720} referrerPolicy="no-referrer"
                loading="eager" decoding="async" fetchPriority="high"
                onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            : <div style={{ position: 'absolute', inset: 0, ...artStyle(t.id || t.title) }} />}
          <div className="shade" />
          <button type="button" className="detail-back" onClick={goBack}
            aria-label="Back to previous page">
            <Icon name="back" /><span className="detail-back-label">Back</span>
          </button>
        </div>

        <div className="detail-body">
          {/* Professional grid (owner v1.0.30): banner in place at
              the top; below it a two-column grid — LEFT the poster
              (real 2:3, correct size) with a small Streaming panel
              under it (OTT logo / quality / audio / subtitles),
              RIGHT the movie info (story + every Add Content field
              in the Details info grid). A cell renders only when
              its data really exists — no empty boxes, no invented
              values. No poster = branded art placeholder, same
              box, no jump. */}
          {/* One group, one border (owner v1.0.33): overview,
              details, episodes, cast and screenshots live inside
              a single panel — no separate bordered groups. */}
          <div className="detail-group">
          <div className="detail-main">
            <div className="detail-poster-col">
              {/* Permanent 2:3 poster box: a failed poster image
                  leaves the branded art box in place, so the
                  Streaming panel can never jump up over the
                  Play/Share buttons (owner v1.0.30 audit). */}
              <div className="detail-poster-box"
                style={artStyle(t.id || t.title)}>
                {t.poster && (
                  <img className="poster-thumb" src={t.poster}
                    srcSet={tmdbSrcSet(t.poster, [185, 342, 500])}
                    sizes="(max-width: 820px) 118px, 220px"
                    width={342} height={513} loading="eager" decoding="async"
                    referrerPolicy="no-referrer"
                    alt={`${t.title} poster`}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                )}
              </div>
              {(t.ottPlatforms.length > 0 || t.qualities?.length
                || t.quality || t.audio.length > 0
                || t.subtitles.length > 0) && (
                <div className="detail-streaming">
                  <h2>Streaming</h2>
                  {t.ottPlatforms.length > 0 && (
                    <div className="stream-row"><b>Platform</b>
                      <span className="ott-logos">
                        {t.ottPlatforms.map((name) => {
                          const style = ottStyle(name);
                          return (
                            <Link key={name} href="/ott" className="ott-chip"
                              aria-label={`${name} titles on STREAMX`}
                              style={style ? { background: style[2], color: style[1] } : undefined}>
                              {style ? style[0] : name}
                            </Link>
                          );
                        })}
                      </span>
                    </div>
                  )}
                  {(t.qualities?.length || t.quality) && (
                    <div className="stream-row"><b>Quality</b>
                      <span className="fact-chips">
                        {(t.qualities?.length ? t.qualities : [t.quality])
                          .map((q, qi) => <span key={`${q}-${qi}`} className="chip hd">{q}</span>)}
                      </span>
                    </div>)}
                  {t.audio.length > 0 && (
                    <div className="stream-row"><b>Audio</b>
                      <span>{t.audio.join(', ')}</span></div>)}
                  {t.subtitles.length > 0 && (
                    <div className="stream-row"><b>Subtitles</b>
                      <span>{t.subtitles.join(', ')}</span></div>)}
                </div>
              )}
            </div>
          <div className="detail-head">
            <div className="hero-actions">
              {ready && (
                <>
                  <button type="button" className="btn btn-play detail-play-btn"
                    disabled={!!playBusy} aria-busy={!!playBusy}
                    onPointerEnter={warmPlayerChunk} onFocus={warmPlayerChunk}
                    onClick={() => play(null)}>
                    <Icon name="play" filled size={24} /> {playBusy ? 'Loading…' : 'Play'}
                  </button>
                  {trailerBtn}
                  {shareBtn}
                </>
              )}
              {upcoming && (
                <>
                  <button type="button" className="btn btn-play" aria-disabled="true"
                    title="Reminders are not available yet" onClick={remind}>
                    <Icon name="bell" /> Remind Me — Coming Soon
                  </button>
                  <span className="chip soon" style={{ fontSize: 13, padding: '8px 13px' }}>
                    Upcoming{t.release ? ` · ${t.release}` : ' · Coming Soon'}
                  </span>
                  {trailerBtn}
                  {shareBtn}
                </>
              )}
              {!ready && !upcoming && (
                <>
                  {/* Not playable (processing / no source / broken):
                      no Play button at all — Coming Soon / honest
                      unavailable state only (owner v1.0.18). */}
                  {broken ? (
                    <span className="chip soon" style={{ fontSize: 13, padding: '8px 13px' }}>
                      Temporarily unavailable
                    </span>
                  ) : (
                    <span className="chip soon" style={{ fontSize: 13, padding: '8px 13px' }}>
                      Coming Soon{noSource ? ' · No source yet' : ' · Processing'}
                    </span>
                  )}
                  {trailerBtn}
                  {!broken && (
                    <button type="button" className="icon-btn" aria-label="Remind Me (not available yet)"
                      aria-disabled="true" title="Reminders are not available yet" onClick={remind}>
                      <Icon name="bell" />
                    </button>
                  )}
                  {shareBtn}
                </>
              )}
            </div>
            <h1>{t.title}</h1>
            <div className="hero-meta detail-hero-meta">
              {upcoming
                ? <span className="chip soon">{t.release ? `Coming ${t.release}` : 'Coming Soon'}</span>
                : noSource
                  ? <span className="chip soon">Coming Soon · No source yet</span>
                  : t.rating != null && t.rating > 0 && <span className="star">★ {t.rating.toFixed(1)}</span>}
              {!upcoming && t.year && <span>{t.year}</span>}
              {t.age && <span className="chip">{t.age}</span>}
              {!upcoming && t.duration && <span>{t.duration}</span>}
              {!upcoming && t.quality && <span className="chip hd">{t.quality}</span>}
              {t.isNew && ready && <span className="chip new">New</span>}
              {t.newEp && <span className="chip" style={{ background: '#fff', color: '#000', borderColor: '#fff' }}>New Episode</span>}
              <span>{typeLabel(t)}</span>
              {t.genres.length > 0 && <span>{t.genres.join(' · ')}</span>}
            </div>
          </div>
            <div className="detail-info">
              {t.synopsis && (
                <>
                  <p className={`syn${synOpen ? ' open' : ''}`}>{t.synopsis}</p>
                  {t.synopsis.length > 220 && (
                    <button type="button" className="syn-more"
                      aria-expanded={synOpen}
                      onClick={() => setSynOpen((v) => !v)}>
                      {synOpen ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </>
              )}
              <section className="detail-details">
                <h2>Details</h2>
                <div className="info-grid">
              {t.genres.length > 0 && (
                <div className="info-cell"><b>Genres</b>
                  <span className="fact-chips">
                    {t.genres.map((g, gi) => <span key={`${g}-${gi}`} className="chip">{g}</span>)}
                  </span>
                </div>
              )}
              {(t.languages?.length || t.language) && (
                <div className="info-cell"><b>Language</b>
                  <span>{(t.languages?.length ? t.languages : [t.language]).join(', ')}
                    {t.dubLanguages?.length
                      ? ` · ${t.dubLanguages.join(', ')} Dub`
                      : t.dub ? ` · ${t.dub} Dub` : ''}</span>
                </div>)}
              <div className="info-cell"><b>Type</b>
                <span>{typeLabel(t)}</span></div>
              {t.release && (
                <div className="info-cell"><b>Release</b>
                  <span>{t.release}</span></div>)}
              {!upcoming && t.duration && (
                <div className="info-cell"><b>Runtime</b>
                  <span>{t.duration}</span></div>)}
              {t.age && (
                <div className="info-cell"><b>Age Rating</b>
                  <span>{t.age}</span></div>)}
              {t.industry && (
                <div className="info-cell"><b>Industry</b>
                  <span>{t.industry}</span></div>)}
              {t.country && (
                <div className="info-cell"><b>Country</b>
                  <span>{t.country}</span></div>)}
              {directors.length > 0 && (
                <div className="info-cell"><b>Director</b>
                  <span>{directors.join(', ')}</span></div>)}
              {t.originalTitle && t.originalTitle !== t.title && (
                <div className="info-cell"><b>Original Title</b>
                  <span>{t.originalTitle}</span></div>)}
              {(t.collections || []).length > 0 && (
                <div className="info-cell"><b>Collection</b>
                  <span>{t.collections.join(', ')}</span></div>)}
              {(t.specialCategories || []).length > 0 && (
                <div className="info-cell"><b>Category</b>
                  <span>{t.specialCategories.join(', ')}</span></div>)}
              {t.tmdbRating != null && (
                <div className="info-cell"><b>TMDB Rating</b>
                  <span className="star">★ {t.tmdbRating.toFixed(1)}</span></div>)}
              {t.imdbRating != null && (
                <div className="info-cell"><b>IMDb Rating</b>
                  <span className="star">★ {t.imdbRating.toFixed(1)}</span></div>)}
              {t.episodes.length > 0 && (
                <div className="info-cell"><b>Episodes</b>
                  <span>{readyEpisodes} of {t.episodes.length} available
                    {seasons.length > 1 ? ` · ${seasons.length} seasons` : ''}</span>
                </div>)}
                {t.sxId && (
                  <div className="info-cell"><b>STREAMX ID</b>
                    <span>{t.sxId}</span></div>)}
                </div>
              </section>
            </div>
          </div>

          {t.episodes.length > 0 && (() => {
            /* Season dropdown (owner v1.0.31): one season at a
               time — pick Season 1 / Season 2 from the box, only
               that season's episodes show (no stacked sections). */
            const selSeason = seasons.includes(seasonSel)
              ? seasonSel : seasons[0];
            const eps = t.episodes
              .filter((e) => (Number(e.season) || 1) === selSeason)
              .slice()
              .sort((a, b) => (Number(a.episode ?? a.number) || 0)
                - (Number(b.episode ?? b.number) || 0));
            const readyCount = eps.filter((e) => episodeReady(e, t)).length;
            return (
            <section className="detail-sec">
              <div className="detail-sec-head">
                <h2>Episodes</h2>
                <div className="season-pick">
                  <label htmlFor="seasonSelect">Season</label>
                  <span className="season-box">
                    <select id="seasonSelect" name="season"
                      value={selSeason}
                      onChange={(e) => setSeasonSel(Number(e.target.value))}>
                      {seasons.map((season) => {
                        const n = t.episodes.filter(
                          (e) => (Number(e.season) || 1) === season).length;
                        return (
                          <option key={season} value={season}>
                            Season {season} ({n})
                          </option>
                        );
                      })}
                    </select>
                    <Icon name="chevD" size={16} />
                  </span>
                </div>
              </div>
              <p className="mut season-count">
                {readyCount} of {eps.length} episodes available
              </p>
              <div className="ep-grid">
                    {eps.map((ep, i) => {
                      const epReady = episodeReady(ep, t);
                      const num = ep.episode ?? ep.number ?? i + 1;
                      const epBusy = playBusy != null
                        && String(playBusy) === String(ep.id);
                      return (
                        <button key={ep.id ?? `${selSeason}-${num}-${i}`} type="button"
                          className={`ep${epReady ? '' : ' upcoming'}`}
                          disabled={epBusy} aria-busy={epBusy}
                          onPointerEnter={epReady ? warmPlayerChunk : undefined}
                          onFocus={epReady ? warmPlayerChunk : undefined}
                          onClick={() => epReady
                            ? play({ ...ep, season: selSeason, number: num })
                            : toast(`Episode ${num} is not ready yet.`)}>
                          <span className="num">{num}</span>
                          <span className="thumb">
                            {(ep.thumbnail_url || ep.still_url || t.backdrop) &&
                              <img src={tmdbSized(ep.thumbnail_url || ep.still_url || t.backdrop, 300)} alt="" width={160} height={90} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                            {epReady && <span className="ring"><Icon name="play" filled size={15} /></span>}
                          </span>
                          <span className="info">
                            <b>{episodeName(ep, num)}</b>
                            <p>{truncateWords(ep.synopsis || ep.overview
                              || (epReady ? '' : 'Upcoming episode — releases soon.'), 120)}</p>
                          </span>
                          <span className="dur">
                            {epBusy
                              ? 'Loading…'
                              : epReady
                                ? (ep.runtime_min ? `${ep.runtime_min}m` : '')
                                : <span className="chip soon">Upcoming</span>}
                          </span>
                        </button>
                      );
                    })}
              </div>
            </section>
            );
          })()}

          {state.partial && t.cast.length === 0 && (
            <section className="detail-sec" aria-hidden="true">
              <h2>Cast</h2>
              <div className="cast-track">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="cast"><div className="face skel" /><b className="skel-line" /></div>
                ))}
              </div>
            </section>
          )}
          {t.cast.length > 0 && (
            <section className="detail-sec">
              <h2>Cast</h2>
              <div className="cast-track">
                {t.cast.filter((c, i, a) => a.findIndex((x) =>
                  String(x.name || '').toLowerCase() === String(c.name || '').toLowerCase()
                  && String(x.role || '') === String(c.role || '')) === i)
                  .map((c, i) => {
                  const name = c.name;
                  const hue = (i * 47) % 360;
                  return (
                    <div key={`${name}-${i}`} className="cast">
                      <div className="face" style={{ background: `linear-gradient(145deg,hsl(${hue} 70% 45%),hsl(${(hue + 60) % 360} 70% 30%))` }}>
                        <span aria-hidden="true">{name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                        {c.photo && <img src={c.photo} alt="" width={72} height={72} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                      </div>
                      <b>{name}</b>
                      {c.role && <span>{c.role}</span>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}


          {t.screenshots.length > 0 ? (
            <>
              {adSlot('detail_above_screenshots')}
              <section className="detail-sec">
                <h2>Screenshots</h2>
                <div className="shot-track">
                  {t.screenshots.map((s, i) => (
                    <div key={i} className="shot"><img src={tmdbSized(s, 780)} alt="" width={780} height={439} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={(e) => { const box = e.currentTarget.closest('.shot'); if (box) box.style.display = 'none'; }} /></div>
                  ))}
                </div>
              </section>
              {adSlot('detail_below_screenshots')}
            </>
          ) : state.partial ? (
            <>
              {adSlot('detail_above_screenshots')}
              <section className="detail-sec" aria-hidden="true">
                <h2>Screenshots</h2>
                <div className="shot-track">
                  {[0, 1].map((i) => <div key={i} className="shot skel" />)}
                </div>
              </section>
              {adSlot('detail_below_screenshots')}
            </>
          ) : adSlot('detail_above_screenshots')}

          </div>

          {related.length > 0 && (
            <section className="detail-sec">
              <h2>More Like This</h2>
              <div className="grid related-grid">
                {related.map((r, ri) => <Card key={`${r.id}-${ri}`} t={r} />)}
              </div>
            </section>
          )}

          {t.screenshots.length === 0 && !state.partial
            && adSlot('detail_below_screenshots')}
        </div>
      </article>

      {player && (
        <Suspense fallback={(
          <div className="overlay-pop" role="status" aria-label="Loading player">
            <div className="modal-card"><p>Loading player…</p></div>
          </div>) }>
          <Player title={t} source={player.source} episode={player.episode}
            onClose={() => setPlayer(null)} />
        </Suspense>
      )}

      {popup === 'trailer' && t.trailer && (
        <Modal label={`${t.title} trailer`} onClose={() => setPopup(null)} wide>
          <h3>Trailer</h3>
          {youtubeId(t.trailer) ? (
            <div className="trailer-frame">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${youtubeId(t.trailer)}?autoplay=1&rel=0`}
                title={`${t.title} trailer`}
                allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation" />
            </div>
          ) : (
            <a className="btn btn-glass" href={safeCtaUrl(t.trailer) || '#'}
              target="_blank" rel="noopener noreferrer">
              <Icon name="play" /> Watch Trailer
            </a>
          )}
          <button type="button" className="btn btn-ghost" style={{ width: '100%', marginTop: 14 }}
            onClick={() => setPopup(null)}>Back to Title</button>
        </Modal>
      )}

    </>
  );
}

/* YouTube video id from watch/shorts/embed/youtu.be URLs, else
   null. Exact-host only: the hostname must BE a YouTube host
   (www/m/music subdomains of youtube.com, youtu.be,
   youtube-nocookie.com) — a look-alike host containing
   "youtube.com" in its path never produces an embed. The
   iframe itself always loads www.youtube-nocookie.com. */
function youtubeId(url) {
  const s = String(url || '').trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s; // bare video key from TMDB
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com',
    'music.youtube.com', 'youtube-nocookie.com',
    'www.youtube-nocookie.com'].includes(host)) {
    id = u.searchParams.get('v')
      || (u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)
        || [])[1] || '';
  }
  return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
}
