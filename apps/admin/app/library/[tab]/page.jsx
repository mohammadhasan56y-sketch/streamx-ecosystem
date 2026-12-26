// Dedicated Library tab links: /library/all, /library/movies,
// /library/series, /library/animation, /library/draft,
// /library/processing, /library/failed, /library/broken,
// /library/missing, /library/upcoming, /library/trash — plus
// /library/ready, the
// Published / Ready count strip's list. Refresh / back /
// forward stay on the same tab because the tab IS the URL.
// The list itself is the one Library component in ../page.jsx
// (which also serves plain /library and the old ?tab= form);
// an unknown segment is an honest 404, never a silent All.
import { notFound } from 'next/navigation';
import LibraryPage from '../page';
import { normalizeTabId } from '@/features/content/library/library-tabs';

export default async function Page({ params }) {
  const { tab } = await params;
  if (!normalizeTabId(tab)) notFound();
  return <LibraryPage routeTab={tab} />;
}
