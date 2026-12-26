'use client';
import { Badge, toast } from '@/components/ui';

// SX ID canonical + short links. The slug part is LIVE: it builds
// from the title as the owner types (same slugify rule the API uses
// on save), so the canonical link is visible before saving — never
// "Assigned on save". Only the SX#### part arrives on save; until
// then it shows as SX… and Copy stays disabled (a placeholder link
// must never be copied as real).
const slugify = s => String(s || '').toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, 160).replace(/-+$/g, '');

export function StreamxIdCard({ f, type }) {
  const prefix = String(type || f.type || 'movie').toLowerCase().includes('series') ? 'series' : 'movie';
  const slug = slugify(f.title) || String(f.slug || '').toLowerCase() || 'title';
  const sxPart = f.sxId ? String(f.sxId).toLowerCase() : 'sx…';
  const canonical = `https://mystreamx.site/${prefix}/${slug}-${sxPart}`;
  const short = `https://mystreamx.site/s/${f.sxId ? String(f.sxId).toUpperCase() : 'SX…'}`;
  return (
        <div className="card mt">
          <div className="chead"><h3>STREAMX ID</h3>
            <span className="sp">{f.sxId
              ? <><span className="sxid">{f.sxId}</span><Badge tone="green">In Library</Badge></>
              : <Badge tone="blue">Live preview</Badge>}</span></div>
          {[['Canonical link', canonical], ['Short link', short]].map(([label, url]) => (
            <div className="rowline" key={label}><div className="grow"><b>{label}</b>
              <div className="mono muted" style={{ wordBreak: 'break-all' }}>{url}</div></div>
              <button type="button" className="btn sm" disabled={!f.sxId}
                title={f.sxId ? '' : 'SX ID is assigned on save — then Copy works'}
                onClick={async () => {
                  try { await navigator.clipboard.writeText(url); toast('Copied'); } catch { toast('Copy failed', true); }
                }}>Copy</button></div>
          ))}
        </div>
  );
}
