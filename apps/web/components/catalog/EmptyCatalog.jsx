import Link from 'next/link';

/* ---------- Empty / loading states (honest, no sample data) ---------- */
export function EmptyCatalog() {
  return (
    <div className="empty">
      <h2>The catalog is being prepared</h2>
      <p>No titles are published yet. New movies, series, Bangla natok and animation will appear here as soon as they are added.</p>
      <div className="row-btns">
        <Link className="btn btn-brand" href="/search">Search Titles</Link>
        <Link className="btn btn-ghost" href="/help">Help Center</Link>
      </div>
    </div>
  );
}
