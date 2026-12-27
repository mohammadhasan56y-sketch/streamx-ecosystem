import Link from 'next/link';

export const metadata = {
  title: 'Not Found · STREAMX Admin',
  robots: { index: false, follow: false },
};

/* Admin 404 inside the brand screen — never Next's bare default. */
export default function NotFound() {
  return (
    <main className="bscreen" style={{ minHeight: '100dvh' }}>
      <div className="lcard" style={{ textAlign: 'center' }}>
        <div className="brand" style={{ justifyContent: 'center', padding: '0 0 8px' }}>
          <span className="wordmark" style={{ fontSize: 24 }}>STREAM<i>X</i></span>
        </div>
        <h2>Page not found</h2>
        <div className="lsub">This admin page does not exist.</div>
        <Link className="btn primary" href="/dashboard">Back to Dashboard</Link>
      </div>
    </main>
  );
}
