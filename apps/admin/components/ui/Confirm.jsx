'use client';
import { useState } from 'react';
import { Modal } from './Modal';

// Custom confirmation popup (preview modal style) — the ONLY confirm
// in admin; browser confirm()/prompt()/alert() are never used.
// tone: 'danger' (destructive, default) | 'primary' (consequential
// but not destructive, e.g. Force logout).
export function Confirm({ title, body, confirmLabel = 'Delete', tone = 'danger', onCancel, onConfirm }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onCancel} foot={<>
      <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className={`btn ${tone === 'primary' ? 'primary' : 'danger'}`} disabled={busy}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          try { await onConfirm(); } finally { setBusy(false); }
        }}>
        {busy ? <span className="spin" /> : null}{confirmLabel}
      </button></>}>
      <p style={{ margin: 0 }} className="muted">{body}</p>
    </Modal>
  );
}
