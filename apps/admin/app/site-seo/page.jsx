'use client';
import { useEffect, useRef, useState } from 'react';
import AdminShell from '@/components/shell/AdminShell';
import { Badge, Modal, useResource, saveTo, SaveBtn, toast } from '@/components/ui';

const DOCS = [['terms', 'Terms & Conditions'], ['privacy', 'Privacy Policy'], ['dmca', 'DMCA'], ['help', 'Help Center']];
const BRAND_DEFAULTS = { faviconUrl: '/brand/streamx-favicon.svg',
  logoUrl: '/brand/streamx-mark.svg', wordmarkUrl: '/brand/streamx-wordmark-dark.svg',
  watermarkUrl: '/brand/streamx-mark.svg' };

export default function Page() {
  const { data } = useResource('site-seo');
  const [site, setSite] = useState({ name: 'STREAMX', tagline: '', telegram: '' });
  const [dirty, setDirty] = useState(false);
  const [brand, setBrand] = useState({ ...BRAND_DEFAULTS });
  const [brandDirty, setBrandDirty] = useState(false);
  const [gaId, setGaId] = useState('');
  const [gaDirty, setGaDirty] = useState(false);
  const gaDirtyRef = useRef(false);
  gaDirtyRef.current = gaDirty;
  const [doc, setDoc] = useState(null);
  const [docText, setDocText] = useState('');
  const [docBusy, setDocBusy] = useState(false);
  useEffect(() => { if (data && data.site) setSite(s => ({ ...s, ...data.site })); }, [data]);
  useEffect(() => {
    if (!data) return;
    if (data.brand) {
      const clean = {};
      for (const k of ['faviconUrl', 'logoUrl', 'wordmarkUrl', 'watermarkUrl']) {
        const v = data.brand[k] ?? data.brand[k.replace('Url', '_url')];
        if (typeof v === 'string' && v.trim()) clean[k] = v.trim();
      }
      if (Object.keys(clean).length) setBrand(b => ({ ...b, ...clean }));
    }
    const ga = data.googleAnalyticsId || data.google_analytics_id
      || data.ga_measurement_id || data.site?.googleAnalyticsId
      || data.analytics?.googleAnalyticsId
      || data.analytics?.measurementId || data.seo?.googleAnalyticsId || '';
    // Same ID as API Keys, both directions: an ID removed there
    // must not keep showing as set here from stale local state.
    setGaId(prev => (gaDirtyRef.current ? prev : ga));
  }, [data]);

  // Small image file -> data URL saved with the brand fields;
  // big files must go to storage and be pasted as a URL instead.
  const pickBrandFile = (key, file) => {
    if (!file) return;
    if (file.size > 200 * 1024) {
      toast('File is over 200 KB — upload it to R2/storage and paste the URL instead', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { setBrand(b => ({ ...b, [key]: String(reader.result) })); setBrandDirty(true); };
    reader.readAsDataURL(file);
  };
  const seo = (data && data.seo) || {};
  const loading = data === undefined;
  // Docs under whichever key the API saved them (terms /
  // terms_conditions / {text|content|body}) — the editor opens
  // FILLED when text exists, and says Empty honestly when not.
  const docTextOf = id => {
    const docs = (data && (data.docs || data.pages)) || {};
    const aliases = { terms: ['terms', 'terms_conditions', 'termsAndConditions', 'tos'],
      privacy: ['privacy', 'privacy_policy', 'privacyPolicy'],
      dmca: ['dmca', 'dmca_policy'],
      help: ['help', 'help_center', 'helpCenter', 'support'] }[id] || [id];
    for (const k of aliases) {
      const v = docs[k];
      if (typeof v === 'string' && v.trim()) return v;
      if (v && typeof v === 'object') {
        const t = v.text || v.content || v.body || v.value || '';
        if (String(t).trim()) return String(t);
      }
    }
    return '';
  };
  const seoLabel = v => {
    const st = String(v || '').toLowerCase();
    if (!st) return ['grey', loading ? 'Checking…' : 'Not reported by API'];
    if (['ready', 'live', 'running', 'connected', 'on'].includes(st))
      return ['green', st === 'running' ? 'Running' : 'Ready'];
    if (['not_connected', 'not-connected', 'disconnected'].includes(st))
      return ['amber', 'Not connected'];
    if (['failed', 'error'].includes(st)) return ['red', 'Failed'];
    if (st === 'unchecked') return ['amber', 'Saved — not checked'];
    return ['grey', v];
  };
  return (
    <AdminShell active="site-seo" title="Site / SEO">
      <div className="grid g2 mb">
        <div className="card">
          <div className="chead"><h3>Site</h3></div>
          {[['name', 'Site name'], ['tagline', 'Tagline'], ['telegram', 'Telegram']].map(([k, label]) => (
            <div className="field" key={k}><span>{label}</span>
              <input className="inp" value={site[k]}
                onChange={e => { setSite({ ...site, [k]: e.target.value }); setDirty(true); }} /></div>
          ))}
          <SaveBtn dirty={dirty} label="Save" onSave={async () => {
            if (await saveTo('site-seo', { action: 'site', site }, 'Saved')) setDirty(false);
          }} />
        </div>
        <div className="card">
          <div className="chead"><h3>SEO</h3></div>
          {[['Structured data', seo.structuredData ?? seo.structured_data],
            ['IndexNow', seo.indexNow ?? seo.index_now],
            // seo.analytics is the GOOGLE Analytics status (same
            // measurement ID as API Keys → Google Analytics) —
            // it was labelled Cloudflare, so GA looked off here
            // while API Keys showed it Ready.
            ['Google Analytics', seo.analytics],
            ['Cloudflare Analytics', seo.cloudflareAnalytics
              ?? seo.cloudflare_analytics]].map(([label, v]) => {
            const [tone, text] = seoLabel(v);
            return (
              <div className="rowline" key={label}>
                <div className="grow"><b>{label}</b></div>
                <Badge tone={tone}>{text}</Badge>
              </div>);
          })}
          <div className="field" style={{ marginTop: 12 }}>
            <span>Google Analytics Measurement ID</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="inp mono" style={{ flex: 1, minWidth: 180 }} placeholder="G-XXXXXXXXXX"
                value={gaId} onChange={e => { setGaId(e.target.value); setGaDirty(true); }}
                aria-label="Google Analytics Measurement ID" />
              <Badge tone={gaId.trim() ? 'green' : 'grey'}>{loading ? 'Checking…' : gaId.trim() ? 'Set — ID saved' : 'Not set — GA off'}</Badge>
            </div>
          </div>
          <SaveBtn dirty={gaDirty} label="Save Analytics" onSave={async () => {
            if (await saveTo('site-seo', { action: 'analytics', googleAnalyticsId: gaId.trim() }, 'Analytics saved')) setGaDirty(false);
          }} />
        </div>
      </div>

      <div className="card mb">
        <div className="chead"><h3>Brand — favicon / logo / watermark</h3>
          <span className="sp"><Badge>STREAMX brand</Badge></span></div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
          <span style={{ textAlign: 'center' }}>
            <img src={brand.faviconUrl || BRAND_DEFAULTS.faviconUrl} alt="Favicon preview" onError={e => { if (!e.currentTarget.src.endsWith(BRAND_DEFAULTS.faviconUrl)) e.currentTarget.src = BRAND_DEFAULTS.faviconUrl; }} style={{ width: 48, height: 48, borderRadius: 11, display: 'block', margin: '0 auto 5px' }} />
            <span className="small faint">Favicon</span></span>
          <span style={{ textAlign: 'center' }}>
            <img src={brand.logoUrl || BRAND_DEFAULTS.logoUrl} alt="Logo preview" onError={e => { if (!e.currentTarget.src.endsWith(BRAND_DEFAULTS.logoUrl)) e.currentTarget.src = BRAND_DEFAULTS.logoUrl; }} style={{ width: 48, height: 48, display: 'block', margin: '0 auto 5px' }} />
            <span className="small faint">Logo mark</span></span>
          <span style={{ textAlign: 'center' }}>
            <img src={brand.wordmarkUrl || BRAND_DEFAULTS.wordmarkUrl} alt="Wordmark preview" onError={e => { if (!e.currentTarget.src.endsWith(BRAND_DEFAULTS.wordmarkUrl)) e.currentTarget.src = BRAND_DEFAULTS.wordmarkUrl; }} style={{ height: 40, display: 'block', margin: '0 auto 5px' }} />
            <span className="small faint">Wordmark</span></span>
          <span style={{ textAlign: 'center', opacity: .55 }}>
            <img src={brand.watermarkUrl || BRAND_DEFAULTS.watermarkUrl} alt="Watermark preview" onError={e => { if (!e.currentTarget.src.endsWith(BRAND_DEFAULTS.watermarkUrl)) e.currentTarget.src = BRAND_DEFAULTS.watermarkUrl; }} style={{ width: 48, height: 48, display: 'block', margin: '0 auto 5px' }} />
            <span className="small faint">Watermark</span></span>
        </div>
        {[['faviconUrl', 'Favicon URL'], ['logoUrl', 'Logo URL'],
          ['wordmarkUrl', 'Wordmark URL'], ['watermarkUrl', 'Watermark URL']].map(([k, label]) => (
          <div className="field" key={k}><span>{label}</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="inp mono" style={{ flex: 1, minWidth: 220 }} value={brand[k]}
                onChange={e => { setBrand({ ...brand, [k]: e.target.value }); setBrandDirty(true); }}
                aria-label={label} />
              <label className="btn">Upload
                <input type="file" accept="image/*,.svg" hidden
                  onChange={e => pickBrandFile(k, e.target.files[0])} /></label>
            </div></div>
        ))}
        <SaveBtn dirty={brandDirty} label="Save brand" onSave={async () => {
          if (await saveTo('site-seo', { action: 'brand', brand }, 'Brand saved')) setBrandDirty(false);
        }} />
      </div>

      <div className="card mb">
        <div className="chead"><h3>Help / Terms / DMCA editor</h3></div>
        {DOCS.map(([id, label]) => {
          const text = docTextOf(id);
          return (
          <div className="rowline" key={id}>
            <div className="grow"><b>{label}</b>
              <div className="small muted">{loading ? 'Checking…'
                : text ? `Filled · ${text.length} characters`
                : 'Empty — nothing saved yet'}</div></div>
            <Badge tone={text ? 'green' : 'amber'}>{loading ? 'Checking…' : text ? 'Filled ✓' : 'Empty'}</Badge>
            <button type="button" className="btn primary sm" onClick={() => {
              setDoc([id, label]); setDocText(text);
            }}>Edit</button>
          </div>);
        })}
      </div>

      {doc ? (
        <Modal title={doc[1]} wide onClose={() => setDoc(null)} foot={<>
          <button type="button" className="btn ghost" onClick={() => setDoc(null)}>Cancel</button>
          <button type="button" className="btn primary" disabled={docBusy} onClick={async () => {
            setDocBusy(true);
            const ok = await saveTo('site-seo', { action: 'doc', id: doc[0], text: docText }, 'Saved');
            setDocBusy(false);
            if (ok) setDoc(null);
          }}>{docBusy ? <span className="spin" /> : null}Save</button></>}>
          <textarea className="inp" style={{ minHeight: 260 }} value={docText}
            onChange={e => setDocText(e.target.value)} aria-label={doc[1]} />
        </Modal>
      ) : null}

    </AdminShell>
  );
}
