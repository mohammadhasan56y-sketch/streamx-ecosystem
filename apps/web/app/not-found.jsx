import Link from 'next/link';
import Shell from '@/components/shell/Shell';
import { Logo } from '@/components/ui';

export const metadata = {
  title: 'Page Not Found',
  description: 'This page is not on STREAMX. Browse movies, series, Bangla natok and animation in HD.',
  robots: { index: false, follow: false },
};

/* Friendly 404 inside the real shell — header, footer and the
   STREAMX wordmark, never a bare page (owner v1.0.11). */
export default function NotFound() {
  return (
    <Shell>
      <div className="notfound">
        <Logo style={{ fontSize: 30 }} />
        <div className="nf-code" aria-hidden="true">404</div>
        <h1>This page is not on STREAMX</h1>
        <p>
          The link may be wrong, or the page was removed. Your movies,
          series, Bangla natok and animation are still here.
        </p>
        <div className="row-btns">
          <Link className="btn btn-brand" href="/">Back to Home</Link>
          <Link className="btn btn-ghost" href="/search">Search Titles</Link>
          <Link className="btn btn-ghost" href="/movies">Browse Movies</Link>
        </div>
      </div>
    </Shell>
  );
}
