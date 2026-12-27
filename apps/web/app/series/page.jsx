import Shell from '@/components/shell/Shell';
import SeriesView from '@/features/catalog/SeriesView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Series',
  description: 'Watch series in HD on STREAMX — Bangla natok, Korean, Turkish and Pakistani drama, new episodes as they land.',
  path: '/series',
});

export default function Page() {
  return <Shell><SeriesView /></Shell>;
}
