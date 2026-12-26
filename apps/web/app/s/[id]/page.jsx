import { permanentRedirect, redirect } from 'next/navigation';
import { fetchTitleCanonical } from '@/lib/seo/title-metadata';

// ID-only short link /s/SX1001 -> canonical /movie/<slug>-sx1001
// (or /series/…). Resolved = permanent (308). Unresolved (API
// down / not public yet) = TEMPORARY redirect to the ID route,
// which renders the honest state and canonicalises once the API
// answers — a permanent redirect here would be cached by the
// browser and pin a series short link to the /movie/ route.
export default async function Page({ params, searchParams }) {
  const { id } = await params;
  const canonical = await fetchTitleCanonical(id);
  const sp = await searchParams;
  const qs = new URLSearchParams(
    Object.entries(sp || {}).flatMap(([k, v]) =>
      (Array.isArray(v) ? v : [v]).filter(x => x != null)
        .map(x => [k, String(x)]))).toString();
  const suffix = qs ? `?${qs}` : '';
  if (canonical) permanentRedirect(`${canonical}${suffix}`);
  redirect(`/movie/${encodeURIComponent(id)}${suffix}`);
}
