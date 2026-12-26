'use client';

// Prev / next pager for Security lists (sessions, login activity, audit).
export function Pager({ page, pages, setPage }) {
  return (
    <div className="pager">
      <button type="button" className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
      <span className="small muted">{page} / {pages}</span>
      <button type="button" className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );
}
