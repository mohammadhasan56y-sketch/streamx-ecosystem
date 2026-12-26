import { permanentRedirect } from 'next/navigation';
import TitlePage from '@/features/title/TitlePage';
import {
  fetchTitleCanonical, getTitleJsonLd, getTitleMetadata,
} from '@/lib/seo/title-metadata';

// Canonical detail route for series: /series/<slug>-<sxid>.
export async function generateMetadata({ params }) {
  const { slug } = await params;
  return getTitleMetadata(slug);
}

export default async function Page({ params, searchParams }) {
  const { slug } = await params;
  /* Canonical URL truth: a title reached through the wrong type
     route (or an old slug / bare SX ID) permanently redirects to
     the one canonical URL, so crawlers and shares never split
     across duplicates. API down = render in place with the
     honest state, never a redirect loop. */
  const canonical = await fetchTitleCanonical(slug);
  if (canonical && canonical !== `/series/${slug}`) {
    const sp = await searchParams;
    const qs = new URLSearchParams(
      Object.entries(sp || {}).flatMap(([k, v]) =>
        (Array.isArray(v) ? v : [v]).filter(x => x != null)
          .map(x => [k, String(x)]))).toString();
    permanentRedirect(`${canonical}${qs ? `?${qs}` : ''}`);
  }
  const jsonLd = await getTitleJsonLd(slug);
  return (
    <>
      {jsonLd && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
          }} />
      )}
      <TitlePage id={slug} />
    </>
  );
}
