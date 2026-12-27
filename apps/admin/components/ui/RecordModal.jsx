'use client';
import { useMemo, useState } from 'react';
import { Modal } from './Modal';
import { Badge } from './Badge';
import { Empty } from './Empty';
import { dhakaDate, dhakaDayKey } from '@/lib/utils/format';

// Record popup (Requests): everything that left the main list —
// dismissed or fulfilled — stays findable here, searchable by
// date and by the optional name/email a visitor may have left
// (title / text too). Rows come from the API record payload when it sends
// one, plus actions taken in this session (parent merges both).
export function RecordModal({ title, rows, onClose }) {
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [q, setQ] = useState('');
  const norm = r => ({
    id: r.entity_id || r.id,
    // decided_at is when it left the main list (record truth);
    // created_at on a record row is the ORIGINAL request date.
    at: r.decided_at || r.at || r.dismissed_at || r.updated_at
      || r.created_at || r.createdAt || '',
    name: r.name || r.requester_name || r.user_name || r.requester || '',
    email: r.contact || r.email || r.requester_email || r.user_email || '',
    title: r.title || r.title_name || '',
    text: r.text || r.note || r.opinion || r.message || '',
    status: String(r.status || r.action || r.decision || '').toLowerCase(),
  });
  const all = useMemo(() => (rows || []).map(norm)
    .sort((a, b) => String(b.at).localeCompare(String(a.at))), [rows]);
  const list = all.filter(r => {
    if (date && dhakaDayKey(r.at) !== date) return false;
    if (name.trim() && !r.name.toLowerCase().includes(name.trim().toLowerCase())) return false;
    if (email.trim() && !r.email.toLowerCase().includes(email.trim().toLowerCase())) return false;
    if (q.trim()) {
      const n = q.trim().toLowerCase();
      if (!`${r.title} ${r.text} ${r.status}`.toLowerCase().includes(n)) return false;
    }
    return true;
  });
  const tone = st => (['fulfilled', 'published', 'added'].includes(st)
    ? 'green' : ['rejected', 'deleted'].includes(st) ? 'red' : 'grey');
  return (
    <Modal title={title} sub={`${list.length} of ${all.length} records`}
      wide onClose={onClose}
      foot={<button type="button" className="btn ghost" onClick={onClose}>Close</button>}>
      <div className="grid g2" style={{ marginBottom: 12 }}>
        <label className="field"><span>Date</span>
          <input type="date" className="inp" value={date}
            onChange={e => setDate(e.target.value)} /></label>
        <label className="field"><span>Name</span>
          <input className="inp" value={name} placeholder="Search name…"
            onChange={e => setName(e.target.value)} /></label>
        <label className="field"><span>Contact</span>
          <input className="inp" value={email} placeholder="Search contact…"
            onChange={e => setEmail(e.target.value)} /></label>
        <label className="field"><span>Title / text</span>
          <input className="inp" value={q} placeholder="Search…"
            onChange={e => setQ(e.target.value)} /></label>
      </div>
      {list.length === 0
        ? <Empty text={all.length ? 'No records match this search' : 'No records yet'} />
        : list.map((r, i) => (
          <div className="rowline" key={`${r.id ?? i}-${r.at}`}>
            <div className="grow" style={{ minWidth: 0 }}>
              <b style={{ overflowWrap: 'anywhere' }}>
                {r.title || r.text?.slice(0, 80) || 'Record'}</b>
              <div className="small muted" style={{ overflowWrap: 'anywhere', lineHeight: 1.55 }}>
                {[r.name || null, r.email || null,
                  r.at ? dhakaDate(r.at) : null].filter(Boolean).join(' · ')}
              </div>
              {r.title && r.text ? (
                <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{r.text}</div>
              ) : null}
            </div>
            {r.status ? <Badge tone={tone(r.status)}>{r.status}</Badge> : null}
          </div>
        ))}
    </Modal>
  );
}
