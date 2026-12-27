'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api/client';
import { HELP_FAQS, LEGAL_SWITCH } from './legal-content';

export function HelpView() {
  const [q, setQ] = useState('');
  const [remote, setRemote] = useState('');
  useEffect(() => {
    let live = true;
    apiGet('/public/legal/help').then((d) => {
      if (live && d && typeof d.content === 'string') setRemote(d.content.trim());
    });
    return () => { live = false; };
  }, []);
  const shown = HELP_FAQS.filter(([question, answer]) =>
    `${question} ${answer}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="legal-wrap">
      <h1>Help Center</h1>
      <p className="sub" style={{ color: 'var(--mut)', lineHeight: 1.6 }}>
        Answers about watching, requests and playback.
        Still stuck? Message us on{' '}
        <a href="https://t.me/MyStreamX02" target="_blank" rel="noopener noreferrer"
          style={{ color: '#ff8ba0', fontWeight: 800 }}>Telegram</a>.
      </p>
      <nav className="legal-switch" aria-label="Legal pages">
        {LEGAL_SWITCH.map(([href, label]) => (
          <Link key={href} href={href} className={href === '/help' ? 'on' : ''}>{label}</Link>
        ))}
      </nav>
      <div className="search-box" style={{ margin: '0 0 26px', maxWidth: 'none' }}>
        <label className="sr-only" htmlFor="helpSearchInput">Search help</label>
        <input id="helpSearchInput" name="help-q" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Search help…" aria-label="Search help" />
      </div>
      {remote && (
        <div className="legal-body" style={{ marginBottom: 22 }}>
          {remote.split(/\n{2,}/).filter(Boolean).map((para, i) => <p key={i}>{para}</p>)}
        </div>
      )}
      {shown.length === 0
        ? <p className="mut">No help articles match “{q}”. Try different words, or ask us on Telegram.</p>
        : shown.map(([question, answer]) => (
          <details key={question} className="faq"><summary>{question}</summary><div className="ans"><p>{answer}</p></div></details>
        ))}
    </div>
  );
}
