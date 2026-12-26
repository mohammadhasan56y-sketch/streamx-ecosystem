'use client';
import { useState } from 'react';
import { Badge } from '@/components/ui';
import { MultiSelect } from './MultiSelect';
import { ROWS_BY_TYPE } from './constants';

// Which rows the title lands in: system auto-placement PLUS
// owner manual rows, and a brand-new row can be created right
// here. Future rows the system creates appear in the manual
// list on their own (they arrive in `options`). The removed
// New row never reappears, even from an old saved pick.
const REMOVED_NEW_ROW = /^new( on streamx| animation)?$/i;
export function RowsCard({ type, autoRowsList, manualRows,
  setManualRows, customRows, onCreateRow }) {
  const [newRow, setNewRow] = useState('');
  const base = ROWS_BY_TYPE[type].flatMap(([, r]) => r);
  const options = [...new Set([...base, ...customRows, ...manualRows])]
    .filter(r => !REMOVED_NEW_ROW.test(String(r).trim()));
  const manualOnly = manualRows.filter(r => !autoRowsList.includes(r)
    && !REMOVED_NEW_ROW.test(String(r).trim()));
  const create = async () => {
    const name = newRow.trim();
    if (!name) return;
    setNewRow('');
    await onCreateRow(name);
  };
  return (
    <div className="card">
      <div className="chead"><h3>Which rows</h3>
        <span className="sp"><Badge tone="blue">Auto + Manual</Badge></span></div>
      <p style={{ margin: 0, color: 'var(--faint)', fontSize: 12.5, lineHeight: 1.5 }}>
        Auto from type, genre, language, OTT and date. Add manual rows below.
      </p>
      <div className="sxac-rowtags">
        {autoRowsList.map(r => (
          <span key={`a-${r}`} className="sxac-rowtag">
            {String(r).replaceAll('StreamX', 'STREAMX')}{' '}
            <span className="au">auto</span></span>
        ))}
        {manualOnly.map(r => (
          <span key={`m-${r}`} className="sxac-rowtag manual">
            {String(r).replaceAll('StreamX', 'STREAMX')}{' '}
            <span className="au">manual</span></span>
        ))}
        {autoRowsList.length === 0 && manualOnly.length === 0 ? (
          <span className="small muted">
            Rows appear automatically</span>
        ) : null}
      </div>
      <span className="bn" style={{ fontSize: 12, fontWeight: 700,
        color: 'var(--muted)', display: 'block', margin: '13px 0 6px' }}>
        Add manual row</span>
      <MultiSelect options={options} value={manualRows}
        onChange={setManualRows} ariaLabel="Manual rows"
        placeholder="Select row" />
      <div className="sxac-rows-create">
        <input className="inp bn" value={newRow}
          placeholder="New row name…" aria-label="New row name"
          onChange={e => setNewRow(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') create(); }} />
        <button type="button" className="btn sm bn" disabled={!newRow.trim()}
          onClick={create}>+ Create row</button>
      </div>
    </div>
  );
}
