'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api/client';
import { LegalSkeleton } from '@/components/ui';
import { LEGAL_FALLBACK, LEGAL_SWITCH } from './legal-content';

export function LegalView({ slug }) {
  const [state, setState] = useState({ loaded: false, remote: null });
  useEffect(() => {
    let live = true;
    // GET /v1/public/legal/:page -> {connected, page: slug, content: string}
    apiGet(`/public/legal/${slug}`).then((d) => {
      if (!live) return;
      const content = d && typeof d.content === 'string' ? d.content.trim() : '';
      setState({ loaded: true, remote: content ? { content } : null });
    });
    return () => { live = false; };
  }, [slug]);

  const fb = LEGAL_FALLBACK[slug];
  return (
    <div className="legal-wrap">
      <h1>{fb.title}</h1>
      <nav className="legal-switch" aria-label="Legal pages">
        {LEGAL_SWITCH.map(([href, label]) => (
          <Link key={href} href={href} className={href === `/${slug}` ? 'on' : ''}>{label}</Link>
        ))}
      </nav>
      {!state.loaded ? <LegalSkeleton label="Loading…" />
        : state.remote ? (
          <div className="legal-body">
            {String(state.remote.content || '')
              .split(/\n{2,}/).filter(Boolean)
              .map((para, i) => <p key={i}>{para}</p>)}
          </div>
        ) : (
          <div className="legal-body">
            {fb.sections.map(([h, p]) => (
              <section key={h}><h2>{h}</h2><p>{p}</p></section>
            ))}
          </div>
        )}
    </div>
  );
}
