'use client';
import { useState } from 'react';

// Settings save button: disabled until edited; honest result via saveTo.
export function SaveBtn({ dirty, onSave, label = 'Save', primary = true }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={`btn${primary ? ' primary' : ''}`} disabled={!dirty || busy}
      onClick={async () => { setBusy(true); await onSave(); setBusy(false); }}>
      {busy ? <span className="spin" /> : null}{label}
    </button>
  );
}
