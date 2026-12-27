'use client';
import { saveTo } from '@/components/ui';

// Skip Intro / Recap marker.
export function SkipMarkerCard({ f, skip, setSkip }) {
  return (
        <div className="card mt">
          <div className="chead"><h3>Skip Intro / Recap marker</h3></div>
          <div className="grid g4">
            {[['introStart', 'Intro start'], ['introEnd', 'Intro end'], ['recapEnd', 'Recap end']].map(([k, label]) => (
              <div className="field" key={k}><span>{label}</span>
                <input className="inp mono" placeholder="00:00" value={skip[k]} onChange={e => setSkip({ ...skip, [k]: e.target.value })} /></div>
            ))}
          </div>
          <button type="button" className="btn primary" disabled={!skip.introStart && !skip.introEnd && !skip.recapEnd}
            onClick={() => saveTo('titles', { action: 'skip-marker', skip, tmdbId: f.tmdbId }, 'Marker saved')}>Save marker</button>
        </div>
  );
}
