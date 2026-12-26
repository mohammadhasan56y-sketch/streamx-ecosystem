'use client';
import { Modal } from '@/components/ui';

// Shown when the picked title is already in the Library.
export function DuplicateModal({ dup, setDup, router }) {
  return (
    <Modal title="Already in Library" onClose={() => setDup(null)} foot={<>
      <button type="button" className="btn ghost" onClick={() => setDup(null)}>Cancel</button>
      <button type="button" className="btn primary" onClick={() => router.push(`/add-content?edit=${encodeURIComponent(dup.libraryId ?? dup.id ?? '')}`)}>Edit existing</button></>}>
      <p className="muted" style={{ margin: 0 }}>“{dup.title}” is already in the Library. Edit the existing title instead of adding a duplicate.</p>
    </Modal>
  );
}
