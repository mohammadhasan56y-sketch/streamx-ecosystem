import { permanentRedirect } from 'next/navigation';
import TitlePage from '@/features/title/TitlePage';
import { fetchTitleCanonical } from '@/lib/seo/title-metadata';

// Legacy /title/<id> links permanently redirect to the canonical
// /movie/<slug>-<sxid> (or /series/…) route once the API resolves the
// slug. If the API cannot resolve it, render the detail view in place
// so the visitor still gets an honest not-found/unavailable state.
export default async function Page({ params, searchParams }) {
  const { id } = await params;
  const canonical = await fetchTitleCanonical(id);
  if (canonical) {
    const sp = await searchParams;
    const qs = new URLSearchParams(
      Object.entries(sp || {}).flatMap(([k, v]) =>
        (Array.isArray(v) ? v : [v]).filter(x => x != null)
          .map(x => [k, String(x)]))).toString();
    permanentRedirect(`${canonical}${qs ? `?${qs}` : ''}`);
  }
  return <TitlePage id={id} />;
}
